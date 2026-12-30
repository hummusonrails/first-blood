import type { Address, Hex, TransactionReceipt } from "viem"
import { TOPIC, type Blood, type Lane, type Target } from "../shared/blood.ts"
import { TIMEOUT_MS, type Race } from "../shared/race.ts"
import { SetupError, verifiedLog } from "./network.ts"

export type Identity = Target & { contract: Address; tx: Hex; id: Hex }

export function observePair(
  blood: Blood,
  target: Identity,
  seq: number,
  startNs?: bigint,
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
      fast,
      rpc,
      version,
      block: Number(receipt.blockNumber),
      tx: target.tx,
      contract: target.contract,
      id: target.id,
    })
  }
  const origin = startNs ?? process.hrtime.bigint()
  return {
    promise,
    fail,
    frame(lane: Lane, frame: Uint8Array, arrival: bigint) {
      if (done || (lane === "fast" && fast !== undefined)) return
      if (arrival - origin > BigInt(timeoutMs) * 1000000n) {
        fail("The pair exceeded the timing window.")
        return
      }
      try {
        const elapsed = inspect(frame, lane, origin, arrival)
        if (elapsed === -2) {
          fail("RPC removed this pulse.")
          return
        }
        if (elapsed < 0) return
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
