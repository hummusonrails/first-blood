import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { encodeFunctionData, formatEther, type Address, type Hex } from "viem"
import { loadBlood, TOPIC, type Blood } from "../shared/blood.ts"
import { MAX_RACES, type Race } from "../shared/race.ts"
import type { Session } from "../shared/session.ts"
import { Feeds } from "./feeds.ts"
import { observePair } from "./measurement.ts"
import {
  apiKey,
  checkEmitter,
  emitter,
  endpoint,
  FAST,
  feeLimit,
  network,
  publish,
  PULSE_ABI,
  requireThat,
  safeError,
  signed,
  signer,
  type Signed,
} from "./network.ts"
import type { TransactionReceipt } from "viem"

type Dependencies = {
  feeds: Feeds
  blood: Blood
  contract: Address
  cap: bigint
  sends: number
  prepare: (id: Hex) => Promise<Signed>
  broadcast: (tx: Signed) => Promise<TransactionReceipt>
}

export function makeCollector({
  feeds,
  blood,
  contract,
  cap,
  sends,
  prepare,
  broadcast,
}: Dependencies) {
  let races: Race[] = []
  let measurement: ReturnType<typeof observePair> | undefined
  let remaining = sends
  let busy = false
  let status = ""
  let missed = 0
  let lastSend = 0
  let latestTx: Hex | undefined
  feeds.listener = {
    frame(lane, bytes, arrival) {
      measurement?.frame(lane, bytes, arrival)
      if (lane !== "rpc" || !races.length) return
      // A later reorg may remove an already displayed log. Remove the
      // entire observation instead of re-timing its replacement.
      try {
        const msg = JSON.parse(new TextDecoder().decode(bytes))
        const log = msg.params?.result
        if (!log?.removed || msg.params?.subscription !== feeds.subscription) return
        const previous = races.find((r) => r.tx === log.transactionHash?.toLowerCase())
        if (!previous) return
        const inspect = blood({
          tx: previous.tx,
          contract,
          topic: TOPIC,
          id: previous.id,
          subscription: feeds.subscription,
        })
        if (inspect(bytes, "rpc", 0n, 0n) !== -2) return
        races = races.filter((r) => r !== previous)
        missed++
        status = "RPC removed pulse " + previous.seq + ". Updated session counts."
      } catch {
        /* An unrecognized notification cannot remove a recorded pulse. */
      }
    },
    dropped() {
      measurement?.fail("Feed disconnected during this pulse.")
    },
  }
  function state(): Session {
    const cooling = Date.now() - lastSend < 1200
    const ready = !busy && remaining > 0 && feeds.ready && !cooling
    return {
      ready,
      busy,
      races,
      remaining,
      missed,
      latestTx,
      feeLimit: formatEther(cap),
      status: !feeds.ready
        ? feeds.status
        : busy
          ? status
          : !remaining
            ? [status, "Session send limit reached. Restart the collector for a new session."]
                .filter(Boolean)
                .join(" ")
            : status || feeds.status,
    }
  }
  async function send() {
    requireThat(state().ready, "Collector is not ready to send.")
    busy = true
    status = "Simulating the pulse…"
    const subscription = feeds.subscription
    let started = false
    try {
      const id: Hex = `0x${randomBytes(32).toString("hex")}`
      const tx = await prepare(id)
      requireThat(
        feeds.ready && feeds.subscription === subscription,
        "Feeds changed during simulation. Retry the pulse.",
      )
      latestTx = tx.hash
      remaining--
      started = true
      lastSend = Date.now()
      status = "Waiting for both logs and the L2 receipt…"
      const pending = observePair(
        blood,
        { tx: tx.hash, id, topic: TOPIC, contract, subscription },
        sends - remaining,
      )
      measurement = pending
      // The hash is known and the listener is armed before the first byte
      // of eth_sendRawTransaction. The feed may beat its HTTP response.
      void broadcast(tx)
        .then(pending.confirm)
        .catch(() =>
          pending.fail("No successful receipt. Check the last transaction before retrying."),
        )
      const pair = await pending.promise
      races = [...races, pair].slice(-MAX_RACES)
      status = "Both logs matched the L2 receipt."
    } catch (err) {
      if (started) missed++
      status = safeError(
        err,
        "Could not prepare the transaction. Check the RPC, account and gas funds.",
      )
    } finally {
      busy = false
      measurement = undefined
    }
    return state()
  }
  return { state, send, close: () => feeds.close() }
}
export type Collector = ReturnType<typeof makeCollector>

export async function liveCollector() {
  const account = signer()
  const client = network()
  const cap = feeLimit()
  const contract = emitter()
  const key = apiKey()
  const rpc = endpoint(process.env.SEPOLIA_WSS_URL, "wss:")
  const sends = Number(process.env.MAX_PULSES || 10)
  requireThat(
    Number.isSafeInteger(sends) && sends >= 1 && sends <= MAX_RACES,
    "MAX_PULSES must be 1–100.",
  )
  await checkEmitter(client, contract)
  const blood = await loadBlood(await readFile("dist/pulse.wasm"))
  const feeds = new Feeds({ rpc, fast: FAST, key, contract })
  const collector = makeCollector({
    blood,
    feeds,
    contract,
    cap,
    sends,
    prepare: async (id) => {
      await checkEmitter(client, contract)
      const data = encodeFunctionData({ abi: PULSE_ABI, functionName: "pulse", args: [id] })
      return signed(client, account, { to: contract, data }, cap)
    },
    broadcast: (tx) => publish(client, tx),
  })
  feeds.connect()
  console.log(
    "Sepolia signer",
    account.address,
    "· maximum",
    sends,
    "pulses at",
    formatEther(cap),
    "ETH each",
  )
  return collector
}
