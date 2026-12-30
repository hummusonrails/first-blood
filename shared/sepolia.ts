import {
  createPublicClient,
  formatEther,
  getAddress,
  http,
  parseAbi,
  type Address,
  type Hex,
} from "viem"
import { arbitrumSepolia } from "viem/chains"
import { CHAIN_ID } from "./blood.ts"

export const RPC = "https://sepolia-rollup.arbitrum.io/rpc"
export const FAST = "wss://sepolia-rollup-txfeed.arbitrum.io"
export const TEST = getAddress("0xca202b90454Db321256Cd84531Dd4929561d1e00")
export const TICKETS = getAddress("0x6f940179448e0a1C7BD8cfCB787555eb85cFC879")
export const PULSE_ABI = parseAbi(["function pulse(bytes32 id)", "event Pulse(bytes32 indexed id)"])

// Only these messages can reach a browser or terminal. RPC exceptions may
// contain authenticated URLs, request bodies or signed raw transactions.
export class SetupError extends Error {}
export function safeError(err: unknown, fallback: string) {
  return err instanceof SetupError ? err.message : fallback
}
export function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new SetupError(message)
}

export function clientFor(url: string, batch = false) {
  return createPublicClient({
    chain: arbitrumSepolia,
    transport: http(url, {
      retryCount: 0,
      timeout: 8_000,
      batch: batch && { batchSize: 16, wait: 5 },
    }),
    pollingInterval: 400,
    cacheTime: 0,
  })
}
export type Client = ReturnType<typeof clientFor>
export async function checkChain(client: Client) {
  requireThat(
    (await client.getChainId()) === CHAIN_ID,
    "HTTP RPC is not Arbitrum Sepolia (421614).",
  )
}

export type Call = { to?: Address; data: Hex }
export async function estimateCall(client: Client, address: Address, call: Call, cap: bigint) {
  await checkChain(client)
  const unsigned = { account: address, ...call, value: 0n }
  // eth_call also simulates creation if there is no destination.
  await client.call(unsigned)
  const [estimate, price, balance] = await Promise.all([
    client.estimateGas(unsigned),
    client.getGasPrice(),
    client.getBalance({ address }),
  ])
  const gas = (estimate * 12n + 9n) / 10n
  const maxFeePerGas = (price * 13n + 9n) / 10n
  const maxCost = gas * maxFeePerGas
  requireThat(
    maxCost > 0n && maxCost <= cap,
    `Transaction capped cost of ${formatEther(maxCost)} ETH exceeds the fee limit.`,
  )
  requireThat(balance >= maxCost, "Fund the wallet with Sepolia ETH for gas.")
  const tx = {
    ...call,
    value: 0n,
    chainId: CHAIN_ID,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas: 0n,
    type: "eip1559" as const,
  }
  return { estimate, price, tx, maxCost }
}
