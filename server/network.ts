import { randomBytes } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import {
  createPublicClient,
  formatEther,
  getAddress,
  http,
  isAddressEqual,
  isHex,
  keccak256,
  parseAbi,
  parseEther,
  stringToHex,
  type Address,
  type Hex,
} from "viem"
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts"
import { arbitrumSepolia } from "viem/chains"
import { CHAIN_ID } from "../shared/blood.ts"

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

export function initEnv(path = ".env") {
  const privateKey = generatePrivateKey()
  const address = privateKeyToAccount(privateKey).address
  const settings = [
    "# Disposable Arbitrum Sepolia account. Never fund with real assets.",
    "FIRST_BLOOD_PRIVATE_KEY=" + privateKey,
    "FAST_FEED_KEY=" + randomBytes(32).toString("hex"),
    "SEPOLIA_WSS_URL=",
    "SEPOLIA_RPC_URL=" + RPC,
    "PULSE_ADDRESS=",
    "MAX_TX_FEE_ETH=0.0001",
    "MAX_PULSES=10",
    "",
  ]
  requireThat(!existsSync(path), "The environment file already exists. It was left unchanged.")
  writeFileSync(path, settings.join("\n"), { flag: "wx", mode: 0o600 })
  return address
}
export function signer(key = process.env.FIRST_BLOOD_PRIVATE_KEY) {
  requireThat(
    key && /^0x[a-fA-F0-9]{64}$/.test(key),
    "Set FIRST_BLOOD_PRIVATE_KEY for a disposable Sepolia account.",
  )
  try {
    return privateKeyToAccount(key as Hex)
  } catch {
    throw new SetupError("Invalid disposable Sepolia key.")
  }
}

export function apiKey(value = process.env.FAST_FEED_KEY) {
  requireThat(
    value && /^[!-~]{16,256}$/.test(value) && !/^0x/i.test(value),
    "Use a private, printable FAST_FEED_KEY without spaces or a 0x prefix.",
  )
  return value
}
export const keyHash = (key: string) => keccak256(stringToHex(apiKey(key)))

export function feeLimit(value = process.env.MAX_TX_FEE_ETH || "0.0001") {
  requireThat(
    /^(0|[1-9][0-9]*)(\.[0-9]{1,18})?$/.test(value) && parseEther(value) > 0n,
    "MAX_TX_FEE_ETH must be positive, in ETH, with up to 18 decimal places.",
  )
  return parseEther(value)
}

export function endpoint(value: string | undefined, protocol: "wss:" | "https:") {
  const name = protocol === "wss:" ? "SEPOLIA_WSS_URL" : "SEPOLIA_RPC_URL"
  requireThat(
    value && URL.canParse(value) && new URL(value).protocol === protocol,
    `Set ${name} to an Arbitrum Sepolia endpoint using ${protocol}${"//"}.`,
  )
  return value
}

export function clientFor(url: string) {
  return createPublicClient({
    chain: arbitrumSepolia,
    transport: http(url, { retryCount: 0, timeout: 8_000 }),
    pollingInterval: 400,
    cacheTime: 0,
  })
}
export type Client = ReturnType<typeof clientFor>
export const network = () => clientFor(endpoint(process.env.SEPOLIA_RPC_URL || RPC, "https:"))

export async function checkChain(client: Client) {
  requireThat(
    (await client.getChainId()) === CHAIN_ID,
    "HTTP RPC is not Arbitrum Sepolia (421614).",
  )
}

export function artifact() {
  const path = "contracts/out/Pulse.sol/PulseEmitter.json"
  requireThat(existsSync(path), "Build PulseEmitter first with pnpm contracts build.")
  const { bytecode, deployedBytecode } = JSON.parse(readFileSync(path, "utf8"))
  requireThat(
    isHex(bytecode?.object) &&
      bytecode.object.length > 2 &&
      isHex(deployedBytecode?.object) &&
      deployedBytecode.object.length > 2,
    "Pulse build is incomplete.",
  )
  return { data: bytecode.object as Hex, runtime: deployedBytecode.object as Hex }
}

export function emitter() {
  const path = ".cache/emitter-421614.json"
  const address =
    process.env.PULSE_ADDRESS ||
    (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).address : undefined)
  requireThat(address, "Deploy PulseEmitter first or set PULSE_ADDRESS.")
  try {
    return getAddress(address)
  } catch {
    throw new SetupError("Invalid PulseEmitter address.")
  }
}
export async function checkEmitter(client: Client, address: Address) {
  await checkChain(client)
  const code = await client.getCode({ address })
  requireThat(
    code && code.toLowerCase() === artifact().runtime.toLowerCase(),
    "Emitter runtime differs from the local PulseEmitter build. Check the address and compiler.",
  )
}

export type Call = { to?: Address; data: Hex }
export async function prepare(client: Client, account: PrivateKeyAccount, call: Call, cap: bigint) {
  await checkChain(client)
  const unsigned = { account: account.address, ...call, value: 0n }
  // eth_call also simulates creation if there is no destination.
  await client.call(unsigned)
  const [estimate, price, nonce, balance] = await Promise.all([
    client.estimateGas(unsigned),
    client.getGasPrice(),
    client.getTransactionCount({ address: account.address, blockTag: "pending" }),
    client.getBalance({ address: account.address }),
  ])
  const gas = (estimate * 12n + 9n) / 10n
  const maxFeePerGas = (price * 13n + 9n) / 10n
  const maxCost = gas * maxFeePerGas
  requireThat(
    maxCost > 0n && maxCost <= cap,
    `Transaction capped cost of ${formatEther(maxCost)} ETH exceeds the fee limit.`,
  )
  requireThat(balance >= maxCost, "Fund the disposable address with Sepolia ETH for gas.")
  const tx = {
    ...call,
    value: 0n,
    chainId: CHAIN_ID,
    nonce,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas: 0n,
    type: "eip1559" as const,
  }
  return { estimate, price, tx, maxCost }
}

export async function signed(client: Client, account: PrivateKeyAccount, call: Call, cap: bigint) {
  const { tx, maxCost } = await prepare(client, account, call, cap)
  const serializedTransaction = await account.signTransaction(tx)
  return { serializedTransaction, hash: keccak256(serializedTransaction), maxCost }
}
export type Signed = Awaited<ReturnType<typeof signed>>
export async function publish(client: Client, transaction: Signed) {
  const hash = await client.sendRawTransaction({
    serializedTransaction: transaction.serializedTransaction,
  })
  requireThat(
    hash.toLowerCase() === transaction.hash.toLowerCase(),
    "RPC returned an unexpected transaction hash.",
  )
  const receipt = await client.waitForTransactionReceipt({
    hash,
    confirmations: 1,
    timeout: 25_000,
  })
  requireThat(
    receipt.status === "success" && receipt.transactionHash.toLowerCase() === hash.toLowerCase(),
    "Transaction reverted or was replaced. Check the explorer before retrying.",
  )
  return receipt
}

export function verifiedLog(
  receipt: Awaited<ReturnType<typeof publish>>,
  emitter: Address,
  topic: Hex,
  id: Hex,
) {
  return receipt.logs.some(
    (log) =>
      isAddressEqual(log.address, emitter) &&
      log.topics.length === 2 &&
      log.topics[0]?.toLowerCase() === topic &&
      log.topics[1]?.toLowerCase() === id &&
      log.data === "0x" &&
      !log.removed,
  )
}
