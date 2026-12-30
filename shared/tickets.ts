import {
  encodeFunctionData,
  getAbiItem,
  isAddressEqual,
  parseAbi,
  parseEventLogs,
  parseUnits,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem"
import { checkChain, requireThat, TEST, TICKETS, type Client, type Call } from "./sepolia.ts"

const testAbi = parseAbi([
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
])
const ticketAbi = parseAbi([
  "function token() view returns (address)",
  "function roundNumber() view returns (uint256)",
  "function currentPrice() view returns (uint256)",
  "function roundEnd() view returns (uint256)",
  "function ticketsSoldThisRound() view returns (uint256)",
  "function maxTicketsPerRound() view returns (uint256)",
  "function grandfatherPeriodEnd() view returns (uint256)",
  "function grandfatherCount(address buyer) view returns (uint256)",
  "function thisRoundTicketCount(address buyer) view returns (uint256)",
  "function tokenBalance(address buyer) view returns (uint256)",
  "function depositToken(uint256 amount)",
  "function purchaseTickets(uint256 expectedRound,uint256 expectedPrice,uint256 count,bytes32 apiKeyHash)",
  "event TicketsPurchased(address indexed buyer,uint256 indexed round,bytes32 indexed apiKeyHash,uint256 price,uint256 numTickets,uint256 numTicketsDesired)",
])

export async function readRound(client: Client, owner: Address) {
  await checkChain(client)
  const block = await client.getBlock()
  const token = { abi: testAbi, address: TEST, blockNumber: block.number } as const
  const tickets = { abi: ticketAbi, address: TICKETS, blockNumber: block.number } as const
  const [tokenCode, ticketCode, asset, decimals, symbol] = await Promise.all([
    client.getCode({ address: TEST }),
    client.getCode({ address: TICKETS }),
    client.readContract({ ...tickets, functionName: "token" }),
    client.readContract({ ...token, functionName: "decimals" }),
    client.readContract({ ...token, functionName: "symbol" }),
  ])
  requireThat(
    tokenCode && ticketCode && isAddressEqual(asset, TEST) && decimals === 6 && symbol === "TEST",
    "Unexpected Sepolia ticket deployment or payment token.",
  )
  const [
    round,
    price,
    end,
    sold,
    capacity,
    reservedUntil,
    quota,
    alreadyBought,
    credit,
    wallet,
    allowance,
    eth,
  ] = await Promise.all([
    client.readContract({ ...tickets, functionName: "roundNumber" }),
    client.readContract({ ...tickets, functionName: "currentPrice" }),
    client.readContract({ ...tickets, functionName: "roundEnd" }),
    client.readContract({ ...tickets, functionName: "ticketsSoldThisRound" }),
    client.readContract({ ...tickets, functionName: "maxTicketsPerRound" }),
    client.readContract({ ...tickets, functionName: "grandfatherPeriodEnd" }),
    client.readContract({ ...tickets, functionName: "grandfatherCount", args: [owner] }),
    client.readContract({ ...tickets, functionName: "thisRoundTicketCount", args: [owner] }),
    client.readContract({ ...tickets, functionName: "tokenBalance", args: [owner] }),
    client.readContract({ ...token, functionName: "balanceOf", args: [owner] }),
    client.readContract({ ...token, functionName: "allowance", args: [owner, TICKETS] }),
    client.getBalance({ address: owner, blockNumber: block.number }),
  ])
  return {
    blockNumber: block.number,
    round,
    price,
    end,
    sold,
    capacity,
    reservedUntil,
    quota,
    alreadyBought,
    credit,
    wallet,
    allowance,
    eth,
    now: block.timestamp,
  }
}

export type Round = Awaited<ReturnType<typeof readRound>>
export type Purchase = { round: bigint; apiKeyHash: Hex; numTickets: bigint }

// Account counts alone can't tell whether the paired collector holds the key.
// Read only this buyer's public events and compare hashes in the browser.
export async function readWalletRound(client: Client, owner: Address) {
  const state = await readRound(client, owner)
  const { blockNumber, round, quota, alreadyBought } = state
  const purchases: Purchase[] = []
  if (quota || alreadyBought) {
    try {
      const logs = await client.getLogs({
        address: TICKETS,
        event: getAbiItem({ abi: ticketAbi, name: "TicketsPurchased" }),
        args: { buyer: owner, round: round ? [round - 1n, round] : [round] },
        fromBlock: blockNumber > 8191n ? blockNumber - 8191n : 0n,
        toBlock: blockNumber,
        strict: true,
      })
      for (const log of logs)
        if (
          !log.removed &&
          isAddressEqual(log.address, TICKETS) &&
          isAddressEqual(log.args.buyer, owner)
        )
          purchases.push(log.args)
    } catch {
      // Some RPCs restrict log queries. Keep the quote and show an unverified key.
    }
  }
  return { ...state, purchases }
}
export type WalletRound = Awaited<ReturnType<typeof readWalletRound>>

export function ticketKey(purchases: Purchase[], round: bigint, count: bigint, digest: Hex) {
  const bought = purchases.filter((p) => p.round === round && p.numTickets > 0n)
  if (bought.some((p) => p.apiKeyHash === digest)) return "match"
  if (!count) return "none"
  // Never infer a mismatch from an incomplete set of logs.
  return bought.reduce((n, p) => n + p.numTickets, 0n) === count ? "different" : "unknown"
}

export const dateOf = (timestamp: bigint) => new Date(Number(timestamp) * 1000).toISOString()
export function testLimit(value: string | undefined) {
  requireThat(
    value && /^(0|[1-9][0-9]*)(\.[0-9]{1,6})?$/.test(value) && parseUnits(value, 6) > 0n,
    "Set --max-test to a positive TEST amount with at most 6 decimal places.",
  )
  return parseUnits(value, 6)
}
export function plan(state: Round, max: bigint, original: Round = state) {
  requireThat(
    state.round === original.round && state.price === original.price,
    "Round or price changed. Review the balance and preview again.",
  )
  requireThat(state.price > 0n && state.price <= max, "Price exceeds --max-test.")
  requireThat(
    state.end - state.now > 20n,
    "Too close to the round boundary. Preview again next round.",
  )
  requireThat(state.sold < state.capacity, "All tickets in this round have sold.")
  requireThat(state.alreadyBought === 0n, "This address already bought access in this round.")
  requireThat(
    state.now >= state.reservedUntil || state.quota > 0n,
    "Renewals only until " + dateOf(state.reservedUntil) + ".",
  )
  const deposit = state.price > state.credit ? state.price - state.credit : 0n
  requireThat(state.wallet >= deposit, "Insufficient TEST for the deposit.")
  return { deposit, approve: state.allowance < deposit ? deposit : 0n }
}

export type TicketStep = "approve" | "deposit" | "purchase"

export function ticketCall(step: TicketStep, state: Round, amount: bigint, digest: Hex): Call {
  if (step === "approve")
    return {
      to: TEST,
      data: encodeFunctionData({ abi: testAbi, functionName: "approve", args: [TICKETS, amount] }),
    }
  if (step === "deposit")
    return {
      to: TICKETS,
      data: encodeFunctionData({ abi: ticketAbi, functionName: "depositToken", args: [amount] }),
    }
  return { to: TICKETS, data: purchaseData(state, digest) }
}

export function verifyTicket(
  receipt: TransactionReceipt,
  buyer: Address,
  initial: Round,
  digest: Hex,
) {
  const events = parseEventLogs({
    abi: ticketAbi,
    logs: receipt.logs,
    eventName: "TicketsPurchased",
    strict: true,
  })
  requireThat(
    events.some(
      ({ args, address }) =>
        isAddressEqual(address, TICKETS) &&
        isAddressEqual(args.buyer, buyer) &&
        args.apiKeyHash === digest &&
        args.round === initial.round &&
        args.price === initial.price &&
        args.numTickets === 1n &&
        args.numTicketsDesired === 1n,
    ),
    "Could not verify one ticket in the receipt. Check the transaction before retrying.",
  )
  return receipt.transactionHash
}

function purchaseData(round: Round, digest: Hex) {
  return encodeFunctionData({
    abi: ticketAbi,
    functionName: "purchaseTickets",
    args: [round.round, round.price, 1n, digest],
  })
}
