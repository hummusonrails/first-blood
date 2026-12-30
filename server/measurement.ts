import type { Address, Hex, TransactionReceipt } from "viem"
import { TOPIC, type Blood, type Lane, type Target } from "../shared/blood.ts"
import { TIMEOUT_MS, type Race } from "../shared/race.ts"
import { SetupError, verifiedLog } from "./network.ts"

export type Identity = Target & { contract: Address; tx: Hex; id: Hex }

export function observePair(
  blood: Blood,
  target: Identity,
  seq: number,
  startNs?: bigint | "first",
  timeoutMs = TIMEOUT_MS,
) {
  const inspect = blood(target)
  let fast: number | undefined
  let rpc: number | undefined
  let version: 1 | 2 = 2
  let rpcBlock = ""
  let receipt: TransactionReceipt | undefined
  let done = false
  const { promise, resolve, reject } = Promise.withResolvers<Race>()
  const timer = setTimeout(
    () => fail("Timed out waiting for both logs and a successful receipt."),
    timeoutMs,
  )
  function fail(reason: string) {
    if (done) return
    done = true
    clearTimeout(timer)
    reject(new SetupError(reason))
  }
  function complete() {
    if (done || fast === undefined || rpc === undefined || !receipt) return
    if (rpcBlock !== receipt.blockHash.toLowerCase()) {
      fail("RPC log and receipt refer to different blocks.")
      return
    }
    done = true
    clearTimeout(timer)
    resolve({
      seq,
      ...(startNs === "first" && { origin: "first" as const }),
      fast,
      rpc,
      version,
      block: Number(receipt.blockNumber),
      tx: target.tx,
      contract: target.contract,
      id: target.id,
    })
  }
  let origin = startNs === "first" ? undefined : (startNs ?? process.hrtime.bigint())
  return {
    promise,
    fail,
    frame(lane: Lane, frame: Uint8Array, arrival: bigint) {
      if (done || (lane === "fast" && fast !== undefined)) return
      if (origin !== undefined && arrival - origin > BigInt(timeoutMs) * 1000000n) {
        fail("The pair exceeded the timing window.")
        return
      }
      try {
        const elapsed = inspect(frame, lane, origin ?? arrival, arrival)
        if (elapsed === -2) {
          fail("RPC removed this pulse.")
          return
        }
        if (elapsed < 0) return
        origin ??= arrival
        // Decode only an accepted frame a second time for metadata.
        if (lane === "fast") {
          fast = elapsed
          version = JSON.parse(new TextDecoder().decode(frame)).version
        } else if (rpc === undefined) {
          const log = JSON.parse(new TextDecoder().decode(frame)).params.result
          if (!/^0x[0-9a-f]{64}$/i.test(log.blockHash)) {
            fail("Missing RPC block hash.")
            return
          }
          rpcBlock = log.blockHash.toLowerCase()
          rpc = elapsed
        }
        complete()
      } catch {
        fail("Could not process a matching frame.")
      }
    },
    confirm(result: TransactionReceipt) {
      if (done) return
      if (
        result.status !== "success" ||
        result.transactionHash.toLowerCase() !== target.tx.toLowerCase() ||
        !verifiedLog(result, target.contract, TOPIC, target.id)
      ) {
        fail("The L2 receipt did not confirm this pulse.")
        return
      }
      receipt = result
      complete()
    },
  }
}

// Invalidate completed observations when RPC reports a reorg. Never time
// a replacement log as if it were the first notification.
export function removedRace(blood: Blood, races: Race[], subscription: string, bytes: Uint8Array) {
  try {
    const msg = JSON.parse(new TextDecoder().decode(bytes))
    const log = msg.params?.result
    if (!log?.removed || msg.params?.subscription !== subscription) return
    const previous = races.find((r) => r.tx.toLowerCase() === log.transactionHash?.toLowerCase())
    if (!previous) return
    const inspect = blood({
      tx: previous.tx,
      contract: previous.contract,
      topic: TOPIC,
      id: previous.id,
      subscription,
    })
    if (inspect(bytes, "rpc", 0n, 0n) === -2) return previous
  } catch {
    // An unrecognized notification cannot remove a recorded pulse.
  }
}

// A wallet may return the hash well after both notifications arrived.
// Keep only ID candidates, bound memory and retain the original clock reads.
// No candidate counts until the full Blood matcher checks it against the hash.
export function watchWallet(blood: Blood, contract: Address, subscription: string, id: Hex) {
  const candidate = blood.candidates(id)
  const early: Array<[Lane, Uint8Array, bigint]> = []
  let pair: ReturnType<typeof observePair> | undefined
  let error = ""
  const fail = (reason: string) => {
    error = reason
    early.length = 0
    pair?.fail(reason)
  }
  return {
    id,
    fail,
    frame(lane: Lane, bytes: Uint8Array, seen: bigint) {
      if (error) return
      if (pair) return pair.frame(lane, bytes, seen)
      if (!candidate(bytes)) return
      // Escaped strings cause a conservative hit. Discard unrelated frames
      // before they can occupy the bounded queue.
      try {
        const msg = JSON.parse(new TextDecoder().decode(bytes))
        const logs = lane === "fast" ? msg.transaction?.receipt?.logs : [msg.params?.result]
        if (!logs?.some((log: { topics?: string[] }) => log?.topics?.[1]?.toLowerCase() === id))
          return
      } catch {
        return
      }
      if (early.length >= 8) return fail("Too many early matches. Check the transaction.")
      early.push([lane, bytes, seen])
    },
    bind(tx: Hex, seq: number) {
      if (error || pair) throw new SetupError(error || "Already tracking a transaction.")
      pair = observePair(blood, { tx, id, contract, topic: TOPIC, subscription }, seq, "first")
      for (const frame of early) pair.frame(...frame)
      early.length = 0
      return pair
    },
  }
}
