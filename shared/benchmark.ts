import { TOPIC, type Blood, type Lane, type Observe, type Target } from "./blood.ts"
import { envelopes, type Race } from "./race.ts"

type WireLog = { address: string; topics: string[]; data: string }
export function reference(target: Target, guard = false): Observe {
  const decoder = new TextDecoder("utf-8", { fatal: true })
  const pattern = new RegExp(target.tx, "i") // Fixed-width hex from the fixture.
  const isLog = (item: WireLog) =>
    item.address.toLowerCase() === target.contract.toLowerCase() &&
    item.topics.length === 2 &&
    item.topics[0].toLowerCase() === TOPIC &&
    item.topics[1].toLowerCase() === target.id.toLowerCase() &&
    item.data === "0x"
  return (frame, lane, start, seen) => {
    if (seen < start) return -1
    try {
      const text = decoder.decode(frame)
      if (guard && !text.includes("\\") && !pattern.test(text)) return -1
      const msg = JSON.parse(text)
      if (lane === "fast") {
        if (msg.version !== 1 && !(msg.version === 2 && msg.kind === "Transaction")) return -1
        const tx = msg.transaction
        if (
          tx.tx_hash.toLowerCase() !== target.tx.toLowerCase() ||
          tx.receipt.status !== 1 ||
          !tx.receipt.logs.some(isLog)
        )
          return -1
      } else {
        if (msg.method !== "eth_subscription" || msg.params.subscription !== target.subscription)
          return -1
        const log = msg.params.result
        if (log.transactionHash.toLowerCase() !== target.tx.toLowerCase() || !isLog(log)) return -1
        if (log.removed === true) return -2
      }
      return Number((seen - start) / 1000n)
    } catch {
      return -1
    }
  }
}

export const FRAME_COUNTS = [2, 32, 512] as const
export type FrameCount = (typeof FRAME_COUNTS)[number]
export function corpus(size: FrameCount = 32) {
  const base: Race = {
    seq: 1,
    fast: 50000,
    rpc: 100000,
    version: 2,
    block: 1,
    tx: "0x" + "ab34".repeat(16),
    contract: "0x" + "5b".repeat(20),
    id: "0x" + "c8".repeat(32),
  }
  const { target, fast, rpc } = envelopes(base)
  const frames: Array<[Uint8Array, Lane]> = []
  const add = (msg: unknown, lane: Lane) =>
    frames.push([new TextEncoder().encode(JSON.stringify(msg)), lane])
  for (let i = 0; i < size - 2; i++) {
    add(
      {
        ...fast,
        timestamp_ms: 1800000000000 + i,
        transaction: {
          ...fast.transaction,
          tx_hash: "0x" + i.toString(16).padStart(64, "d"),
          raw_tx: "0x" + "fd32a10b".repeat(40),
          block_number: 1234,
          tx_index: i,
          receipt: {
            status: 1,
            gas_used: 21000,
            logs: [
              {
                address: "0x" + "18".repeat(20),
                topics: ["0x" + "1f".repeat(32)],
                data: "0x" + "09".repeat(32),
              },
            ],
          },
        },
      },
      "fast",
    )
  }
  add(fast, "fast")
  add(rpc, "rpc")
  return { target, frames }
}

export type Benchmark = { name: string; micros: number }[]
// Time a warmed byte-to-result path, including the JS -> Wasm copy and
// the JS baseline's UTF-8 decoding. Alternate order and verify every checksum.
export async function benchmark(blood: Blood, size: FrameCount = 32): Promise<Benchmark> {
  const { frames, target } = corpus(size)
  const variants = [
    { name: "Blood · Wasm", inspect: blood(target) },
    { name: "TypeScript · JSON.parse", inspect: reference(target) },
    { name: "TypeScript · guard + parse", inspect: reference(target, true) },
  ]
  const timings: number[][] = variants.map(() => [])
  const run = (inspect: Observe, loops: number) => {
    const begin = performance.now()
    let total = 0
    for (let n = 0; n < loops; n++)
      for (const [frame, lane] of frames) {
        total += inspect(frame, lane, 1000n, 11000n)
      }
    const duration = performance.now() - begin
    if (total !== loops * (2 * 10 - (size - 2)))
      throw new Error("The matchers disagreed on the benchmark corpus.")
    return duration
  }
  const warmup = Math.ceil(2048 / size)
  for (const { inspect } of variants) {
    for (const [i, [frame, lane]] of frames.entries()) {
      const expected = i < size - 2 ? -1 : 10
      if (inspect(frame, lane, 1000n, 11000n) !== expected)
        throw new Error("Benchmark fixture mismatch.")
    }
    run(inspect, warmup)
  }
  // Choose one iteration count for all three paths. Short batches avoid
  // blocking the browser while keeping timer quantization small.
  const slowest = Math.max(...variants.map((v) => run(v.inspect, warmup)))
  const loops = Math.max(2, Math.min(10 * warmup, Math.ceil((7 * warmup) / Math.max(0.1, slowest))))
  for (let pass = 0; pass < 9; pass++) {
    for (let j = 0; j < variants.length; j++) {
      const i = (pass + j) % variants.length
      const duration = run(variants[i].inspect, loops)
      timings[i].push((duration * 1000) / (loops * frames.length))
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  return variants.map(({ name }, i) => ({ name, micros: timings[i].sort((a, b) => a - b)[4] }))
}
