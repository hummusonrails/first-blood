import { CHAIN_ID, TOPIC, type Blood, type Lane, type Target } from "./blood.ts"

export const MAX_RACES = 100
export const MAX_SEQUENCE = 999_999
export const TIMEOUT_MS = 20_000
export const CAPTURE_LIMIT = 1_000_000
export const FORMAT = "first-blood/v1"
export const WALLET_FORMAT = "first-blood/v2"

export type Race = {
  seq: number
  origin?: "first"
  fast: number
  rpc: number
  tx: string
  id: string
  contract: string
  block: number
  version: 1 | 2
}

export const lead = (race: Race) => race.rpc - race.fast
export function stats(races: Race[]) {
  const gaps = races.map(lead).sort((a, b) => a - b)
  const percentile = (p: number) => gaps[Math.ceil(p * gaps.length) - 1] ?? null
  return {
    fastWins: gaps.filter((x) => x > 0).length,
    rpcWins: gaps.filter((x) => x < 0).length,
    ties: gaps.filter((x) => x === 0).length,
    median: percentile(0.5),
    p95: percentile(0.95),
  }
}

// Store only public event fields and relative times. Reconstruct both minimal
// wire envelopes for Blood on replay. Never export raw_tx or provider IDs.
export function envelopes(race: Race) {
  const target: Target = {
    tx: race.tx,
    contract: race.contract,
    topic: TOPIC,
    id: race.id,
    subscription: "replay",
  }
  const log = { address: race.contract, topics: [TOPIC, race.id], data: "0x" }
  const fast = {
    version: race.version,
    ...(race.version === 2 && { kind: "Transaction" }),
    transaction: { tx_hash: race.tx, receipt: { status: 1, logs: [log] } },
  }
  const rpc = {
    jsonrpc: "2.0",
    method: "eth_subscription",
    params: {
      subscription: target.subscription,
      result: { ...log, transactionHash: race.tx, removed: false },
    },
  }
  return { target, fast, rpc }
}

export function replay(blood: Blood, race: Race): Race {
  const { target, ...packets } = envelopes(race)
  const inspect = blood(target)
  const run = (lane: Lane) => {
    const bytes = new TextEncoder().encode(JSON.stringify(packets[lane]))
    const elapsed = inspect(bytes, lane, 0n, BigInt(race[lane]) * 1000n)
    if (elapsed < 0) throw new Error("Blood could not match both pulse logs.")
    return elapsed
  }
  return { ...race, fast: run("fast"), rpc: run("rpc") }
}

// Handwritten illustrations in microseconds, including standard RPC wins.
// Keep the sequence repeatable so the same pulse replays at different speeds.
const samples = [
  [61_400, 227_600],
  [85_200, 211_800],
  [52_500, 108_600],
  [70_800, 252_100],
  [92_700, 81_400],
  [48_300, 204_900],
  [66_200, 187_500],
  [62_400, 241_800],
  [57_800, 272_900],
  [69_200, 132_500],
  [83_700, 73_100],
  [59_600, 223_000],
  [76_300, 224_600],
  [82_200, 139_900],
  [62_600, 321_200],
  [63_400, 238_700],
]
export function example(blood: Blood, seq: number) {
  const [fast, rpc] = samples[(seq - 1) % samples.length]
  const hex = (i: number, size: number) => "0x" + i.toString(16).padStart(size, "0")
  return replay(blood, {
    seq,
    fast,
    rpc,
    tx: hex(seq + 4096, 64),
    id: hex(seq, 64),
    contract: hex(291, 40),
    block: 0,
    version: seq % 2 === 0 ? 2 : 1,
  })
}

export function exportRaces(races: Race[], source: "sample" | "sepolia") {
  return JSON.stringify(
    {
      format: races.some((r) => r.origin === "first") ? WALLET_FORMAT : FORMAT,
      chainId: CHAIN_ID,
      source,
      races: races.map(({ seq, origin, fast, rpc, tx, id, contract, block, version }) => ({
        seq,
        ...(origin === "first" && { origin }),
        fast,
        rpc,
        tx,
        id,
        contract,
        block,
        version,
      })),
    },
    null,
    2,
  )
}

export function readCapture(blood: Blood, json: string) {
  const invalid = () => new Error("Choose a First Blood JSON capture with 1–100 complete pulses.")
  if (json.length > CAPTURE_LIMIT) throw invalid()
  let input
  try {
    input = JSON.parse(json)
  } catch {
    throw invalid()
  }
  if (
    (input?.format !== FORMAT && input?.format !== WALLET_FORMAT) ||
    input.chainId !== CHAIN_ID ||
    !["sepolia", "sample"].includes(input.source) ||
    !Array.isArray(input.races) ||
    !input.races.length ||
    input.races.length > MAX_RACES
  )
    throw invalid()
  const integer = (x: unknown, min: number, max = Number.MAX_SAFE_INTEGER) =>
    typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max
  const word = (x: unknown) => typeof x === "string" && /^0x[a-f0-9]{64}$/i.test(x)
  const seen = new Set<string>()
  let prev = 0
  const races: Race[] = input.races.map((item: Race) => {
    if (!item || typeof item !== "object") throw invalid()
    const { seq, fast, rpc, tx, id, contract, block, version } = item
    const first = input.format === WALLET_FORMAT
    if (
      !integer(seq, prev + 1, MAX_SEQUENCE) ||
      !integer(fast, 0, TIMEOUT_MS * 1000) ||
      !integer(rpc, 0, TIMEOUT_MS * 1000) ||
      (first
        ? item.origin !== "first" || input.source !== "sepolia" || Math.min(fast, rpc) !== 0
        : item.origin !== undefined) ||
      !word(tx) ||
      !word(id) ||
      typeof contract !== "string" ||
      !/^0x[a-f0-9]{40}$/i.test(contract) ||
      !integer(block, input.source === "sepolia" ? 1 : 0) ||
      (version !== 1 && version !== 2) ||
      seen.has(tx.toLowerCase())
    )
      throw invalid()
    seen.add(tx.toLowerCase())
    prev = seq
    return replay(blood, {
      seq,
      ...(first && { origin: "first" as const }),
      fast,
      rpc,
      tx,
      id,
      contract,
      block,
      version,
    })
  })
  return { source: input.source as "sample" | "sepolia", races }
}
