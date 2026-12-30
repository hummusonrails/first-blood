import {
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  isAddress,
  isAddressEqual,
  isHash,
  parseEther,
  toHex,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem"
import { arbitrumSepolia } from "viem/chains"
import { CHAIN_ID } from "../../shared/blood.ts"
import { CREATE, verifyEmitter } from "../../shared/emitter.ts"
import {
  clientFor,
  estimateCall,
  PULSE_ABI,
  requireThat,
  RPC,
  safeError,
  SetupError,
  type Call,
} from "../../shared/sepolia.ts"
import {
  WALLET_FEE,
  WALLET_URL,
  type WalletCommand,
  type WalletSession,
} from "../../shared/session.ts"
import {
  plan,
  readRound,
  ticketCall,
  verifyTicket,
  type Round,
  type TicketStep,
} from "../../shared/tickets.ts"

export const client = clientFor(RPC, true)
export const localPairing =
  location.hostname === "127.0.0.1" ? document.body.dataset.wallet : undefined
const endpoint = new URL("api/wallet", localPairing ? location.origin : WALLET_URL)

export function connect(provider: EIP1193Provider) {
  return createWalletClient({
    chain: arbitrumSepolia,
    transport: custom(provider, { retryCount: 0 }),
  })
}
export type Wallet = ReturnType<typeof connect>
export type Account = { wallet: Wallet; owner: Address }

function codeOf(err: unknown, code: number) {
  for (let i = 0; i < 8 && err && typeof err === "object"; i++) {
    if ("code" in err && err.code === code) return true
    err = "cause" in err ? err.cause : undefined
  }
  return false
}

export function message(err: unknown, fallback: string) {
  if (codeOf(err, 4001)) return "Request declined in your wallet."
  if (codeOf(err, -32002)) return "Check your wallet for a pending request."
  return safeError(err, fallback)
}

export async function switchNetwork(wallet: Wallet) {
  try {
    await wallet.switchChain({ id: CHAIN_ID })
  } catch (err) {
    if (!codeOf(err, 4902)) throw err
    await wallet.addChain({ chain: arbitrumSepolia })
    await wallet.switchChain({ id: CHAIN_ID })
  }
}

export async function collector(
  code: string,
  body: WalletCommand,
  digest?: Hex,
): Promise<WalletSession> {
  requireThat(
    /^[a-f0-9]{24}$/.test(code),
    "Enter the 24-character pairing code from your terminal.",
  )
  let response
  try {
    response = await fetch(endpoint, {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-First-Blood": code },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(body.action === "confirm" ? 30_000 : 18_000),
    })
  } catch {
    throw new SetupError(
      "Cannot reach the collector. Check that it’s running or open the local app.",
    )
  }
  requireThat(response.status !== 403, "Pairing failed. Use the code from the running collector.")
  const data = await response.json()
  requireThat(
    response.ok,
    "Collector request failed. Check the emitter, connection and last transaction.",
  )
  requireThat(
    data?.protocol === 1 &&
      typeof data.digest === "string" &&
      isHash(data.digest) &&
      (!digest || data.digest === digest) &&
      (!data.contract || isAddress(data.contract)) &&
      (!data.latestTx || isHash(data.latestTx)) &&
      Array.isArray(data.races),
    "Collector changed. Pair again and check its key hash.",
  )
  return data
}

export function nextStep(state: Round, quote = state) {
  const { approve, deposit } = plan(state, quote.price, quote)
  const step: TicketStep = approve ? "approve" : deposit ? "deposit" : "purchase"
  return { step, amount: approve || deposit || state.price }
}

type Submit = {
  account: Account
  report: (progress: string, hash?: Hex) => void
  valid: () => boolean
}

async function prepare({ account: { owner }, report }: Submit, call: Call) {
  report("Simulating on Arbitrum Sepolia…")
  return (await estimateCall(client, owner, call, parseEther(WALLET_FEE))).tx
}

async function submit(
  { account: { wallet, owner }, report, valid }: Submit,
  tx: Awaited<ReturnType<typeof prepare>>,
) {
  const [chain, [current]] = await Promise.all([wallet.getChainId(), wallet.getAddresses()])
  requireThat(
    valid() && chain === CHAIN_ID && current && isAddressEqual(current, owner),
    "Wallet changed. Reconnect on Arbitrum Sepolia.",
  )
  report("Confirm in your wallet…")
  const hash = await wallet.sendTransaction({ ...tx, account: owner, chain: arbitrumSepolia })
  requireThat(isHash(hash), "Wallet returned an invalid hash. Check your activity before retrying.")
  report("Waiting for the L2 receipt…", hash)
  return hash.toLowerCase() as Hex
}

export async function setup(
  submitter: Submit,
  pairing: string,
  session: WalletSession,
  ticket?: { quote: Round; step: TicketStep; amount: bigint },
) {
  const { owner } = submitter.account
  const { digest } = session
  let call: Call = { data: CREATE }
  if (ticket) {
    const current = await readRound(client, owner)
    const { step, amount } = nextStep(current, ticket.quote)
    requireThat(
      step === ticket.step && amount === ticket.amount,
      "Balance or allowance changed. Refresh the quote.",
    )
    call = ticketCall(step, current, amount, digest)
  }
  const tx = await prepare(submitter, call)
  const live = await collector(pairing, { action: "status" }, digest)
  requireThat(
    !live.busy && live.contract === session.contract,
    "Collector changed. Review the emitter again.",
  )
  if (ticket)
    requireThat(live.contract && live.access === "missing", "Check Fast Feed access before buying.")
  const hash = await submit(submitter, tx)
  const receipt = await client.waitForTransactionReceipt({
    hash,
    timeout: 60_000,
    confirmations: 1,
  })
  requireThat(
    receipt.status === "success" &&
      receipt.transactionHash.toLowerCase() === hash &&
      isAddressEqual(receipt.from, owner) &&
      (call.to ? receipt.to && isAddressEqual(receipt.to, call.to) : !receipt.to),
    "Transaction failed or was replaced. Check the receipt before retrying.",
  )
  if (ticket) {
    if (ticket.step === "purchase") verifyTicket(receipt, owner, ticket.quote, digest)
    return
  }
  requireThat(receipt.contractAddress, "No contract address in the deployment receipt.")
  return getAddress(receipt.contractAddress)
}

export async function sendPulse(submitter: Submit, code: string, session: WalletSession) {
  const { contract, digest } = session
  requireThat(contract && session.ready, "Check both feed connections in Run live.")
  await verifyEmitter(client, contract)
  const id = toHex(crypto.getRandomValues(new Uint8Array(32)))
  const data = encodeFunctionData({ abi: PULSE_ABI, functionName: "pulse", args: [id] })
  const tx = await prepare(submitter, { to: contract, data })
  await collector(code, { action: "arm", id, contract }, digest)
  let hash: Hex
  try {
    hash = await submit(submitter, tx)
  } catch (err) {
    await collector(code, { action: "cancel", id }, digest).catch(() => {})
    throw err
  }
  submitter.report("Matching both feeds against the receipt…", hash)
  return collector(
    code,
    { action: "confirm", id, tx: hash, owner: submitter.account.owner },
    digest,
  )
}
