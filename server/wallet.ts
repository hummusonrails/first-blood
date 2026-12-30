import { getAddress, isAddress, isAddressEqual, type Address, type Hex } from "viem"
import type { Blood } from "../shared/blood.ts"
import { verifyEmitter } from "../shared/emitter.ts"
import { MAX_RACES, type Race } from "../shared/race.ts"
import { requireThat, safeError, type Client } from "../shared/sepolia.ts"
import { WALLET_FEE, type WalletSession } from "../shared/session.ts"
import type { Feeds } from "./feeds.ts"
import { removedRace, watchWallet } from "./measurement.ts"

const word = (v: unknown): v is Hex => typeof v === "string" && /^0x[0-9a-f]{64}$/.test(v)
const address = (v: unknown): v is Address => typeof v === "string" && isAddress(v)

type Options = {
  client: Client
  blood: Blood
  digest: Hex
  subscribe: (contract: Address) => Feeds
}

// This collector observes public events only. No signer, transaction
// payloads, arbitrary provider URLs or raw feed key cross the HTTP boundary.
export function walletObserver({ client, blood, digest, subscribe }: Options) {
  let feeds: Feeds | undefined
  let contract: Address | undefined
  let current: ReturnType<typeof watchWallet> | undefined
  let expiry: NodeJS.Timeout | undefined
  let busy = false
  let last = ""
  let latestTx: Hex | undefined
  let races: Race[] = []
  let submitted = 0
  let missed = 0
  let closed = false
  function state(): WalletSession {
    return {
      protocol: 1,
      digest,
      contract,
      latestTx,
      races,
      missed,
      remaining: MAX_RACES - submitted,
      feeLimit: WALLET_FEE,
      access: feeds?.ready ? "active" : (feeds?.access ?? "checking"),
      connection: feeds?.connection,
      busy: busy || !!current,
      ready: !closed && !busy && !current && !!feeds?.ready && submitted < MAX_RACES,
      status:
        busy || current
          ? last
          : !feeds?.ready
            ? (feeds?.status ?? "Choose a PulseEmitter.")
            : submitted >= MAX_RACES
              ? "Session full. Export your results and restart the collector."
              : last || feeds.status,
    }
  }
  function disarm(reason: string) {
    clearTimeout(expiry)
    current?.fail(reason)
    current = undefined
    last = reason
  }
  async function command(body: unknown) {
    requireThat(
      !closed && !!body && typeof body === "object" && !Array.isArray(body),
      "Invalid request.",
    )
    const { action, id, tx, owner, contract: target } = body as Record<string, unknown>
    const size = Object.keys(body).length
    if (action === "status" && size === 1) return state()
    requireThat(!busy, "Collector busy.")
    if (action === "attach") {
      requireThat(size === 2 && address(target) && !current, "Invalid emitter or pending pulse.")
      if (contract && isAddressEqual(contract, target)) return state()
      busy = true
      try {
        await verifyEmitter(client, target)
        requireThat(!closed, "Collector stopped.")
        feeds?.close()
        contract = getAddress(target)
        const next = subscribe(contract)
        feeds = next
        next.listener = {
          frame(lane, bytes, arrival) {
            current?.frame(lane, bytes, arrival)
            if (lane !== "rpc" || !races.length) return
            const removed = removedRace(blood, races, next.subscription, bytes)
            if (removed) {
              races = races.filter((r) => r !== removed)
              missed++
              last = "RPC removed pulse " + removed.seq + ". Updated session counts."
            }
          },
          dropped() {
            current?.fail("Feed disconnected during this pulse.")
          },
        }
        last = ""
        next.connect()
      } finally {
        busy = false
      }
      return state()
    }
    if (action === "retry") {
      requireThat(
        size === 2 &&
          contract &&
          feeds &&
          !current &&
          address(target) &&
          isAddressEqual(target, contract),
        "Check the emitter and pending pulse.",
      )
      feeds.retryNow()
      return state()
    }
    requireThat(word(id) && contract && feeds, "Invalid pulse or missing emitter.")
    if (action === "arm") {
      requireThat(
        size === 3 && state().ready && address(target) && isAddressEqual(target, contract),
        "Check the emitter and both feed connections.",
      )
      current = watchWallet(blood, contract, feeds.subscription, id)
      last = "Waiting for the wallet…"
      expiry = setTimeout(
        () => disarm("Wallet timed out. Check your wallet before retrying."),
        180_000,
      )
      return state()
    }
    requireThat(
      current?.id === id,
      "Pulse expired or unknown. Check the transaction before retrying.",
    )
    if (action === "cancel" && size === 2) {
      disarm("No hash received. Check your wallet before retrying.")
      return state()
    }
    requireThat(
      action === "confirm" && size === 4 && word(tx) && address(owner),
      "Invalid wallet result.",
    )
    clearTimeout(expiry)
    busy = true
    last = "Checking both arrivals against the L2 receipt…"
    latestTx = tx
    submitted++
    try {
      const pair = current.bind(tx, submitted)
      const emitter = contract
      void client
        .waitForTransactionReceipt({ hash: tx, timeout: 20_000, confirmations: 1 })
        .then((receipt) => {
          if (
            !receipt.to ||
            !isAddressEqual(receipt.from, owner) ||
            !isAddressEqual(receipt.to, emitter)
          )
            pair.fail("Unexpected sender or emitter in the receipt.")
          else pair.confirm(receipt)
        })
        .catch(() => pair.fail("Receipt unavailable. Check the last transaction."))
      const result = await pair.promise
      requireThat(!races.some((r) => r.tx === tx), "Duplicate transaction.")
      races = [...races, result]
      last = "Both logs matched the L2 receipt."
    } catch (err) {
      missed++
      last = safeError(err, "Incomplete pulse. Check the last transaction.")
    } finally {
      current = undefined
      busy = false
    }
    return state()
  }
  return {
    state,
    command,
    close() {
      closed = true
      disarm("Collector stopped.")
      feeds?.close()
    },
  }
}
export type WalletObserver = ReturnType<typeof walletObserver>
