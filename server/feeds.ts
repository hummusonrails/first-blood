import WebSocket, { type RawData } from "ws"
import { CHAIN_ID, FRAME_LIMIT, TOPIC, type Lane } from "../shared/blood.ts"

type Options = {
  rpc: string
  fast: string
  key: string
  contract: string
  report?: (message: string) => void
}
export type Reader = (lane: Lane, bytes: Uint8Array, arrival: bigint) => void
type Listener = { frame: Reader; dropped: () => void }

function bytes(raw: RawData) {
  return Array.isArray(raw)
    ? Buffer.concat(raw)
    : raw instanceof ArrayBuffer
      ? Buffer.from(raw)
      : raw
}

// Treat the two sockets as one generation. If either drops, both are
// replaced, and the in-flight measurement is discarded. No backfilled logs.
export class Feeds {
  subscription = ""
  status = "Connecting to standard RPC…"
  access: "checking" | "missing" | "occupied" = "checking"
  listener?: Listener
  private rpc?: WebSocket
  private fast?: WebSocket
  private retry?: NodeJS.Timeout
  private retryAt?: number
  private attempt = 0
  private manualAfter = 0
  private watchdog?: NodeJS.Timeout
  private heartbeat?: NodeJS.Timeout
  private stopped = false
  private options: Options
  private delay = 1500
  constructor(options: Options) {
    this.options = options
  }
  get ready() {
    return (
      this.rpc?.readyState === WebSocket.OPEN &&
      !!this.subscription &&
      this.fast?.readyState === WebSocket.OPEN
    )
  }

  get connection() {
    return {
      attempt: this.attempt,
      retryAt: this.retryAt,
      canRetry: !!this.retryAt && Date.now() >= this.manualAfter,
    }
  }

  // A delayed request from another tab must never interrupt a live socket.
  retryNow() {
    if (!this.connection.canRetry) return
    this.manualAfter = Date.now() + 5000
    this.connect()
  }

  connect() {
    if (this.stopped || this.rpc) return
    clearTimeout(this.retry)
    this.retryAt = undefined
    this.attempt++
    this.status = "Connecting to standard RPC…"
    let rpc: WebSocket
    try {
      rpc = new WebSocket(this.options.rpc, {
        maxPayload: FRAME_LIMIT,
        handshakeTimeout: 8000,
        perMessageDeflate: false,
      })
    } catch {
      this.reset("Invalid RPC WebSocket endpoint.")
      return
    }
    this.rpc = rpc
    this.watchdog = setTimeout(() => this.reset("RPC subscription timed out."), 12000)
    rpc.on("error", () => {
      if (this.rpc === rpc) this.reset("Standard RPC connection failed.")
    })
    rpc.on("close", () => {
      if (this.rpc === rpc) this.reset("Standard RPC disconnected.")
    })
    rpc.on("open", () => {
      if (this.rpc !== rpc) return
      rpc.send(JSON.stringify({ jsonrpc: "2.0", method: "eth_chainId", params: [], id: 1 }))
    })
    let verified = false
    rpc.on("message", (raw) => {
      const now = process.hrtime.bigint()
      if (this.rpc !== rpc) return
      const packet = bytes(raw)
      if (this.subscription) {
        this.listener?.frame("rpc", packet, now)
        return
      }
      try {
        const response = JSON.parse(packet.toString())
        if (response.error) {
          this.reset("Standard RPC refused the log subscription.")
          return
        }
        if (response.id === 1 && !verified) {
          if (Number(response.result) !== CHAIN_ID) {
            this.reset("Wrong RPC chain. Use Arbitrum Sepolia.")
            return
          }
          verified = true
          rpc.send(
            JSON.stringify({
              jsonrpc: "2.0",
              method: "eth_subscribe",
              params: ["logs", { address: this.options.contract, topics: [TOPIC] }],
              id: 2,
            }),
          )
        } else if (response.id === 2 && verified) {
          if (
            typeof response.result !== "string" ||
            !response.result ||
            response.result.length > 256
          ) {
            this.reset("RPC returned an invalid subscription.")
            return
          }
          this.subscription = response.result
          clearTimeout(this.watchdog)
          this.openFast(rpc)
        }
      } catch {
        this.reset("Invalid RPC handshake.")
      }
    })
  }
  private openFast(rpc: WebSocket) {
    this.status = "Connecting to Fast Feed…"
    const fast = new WebSocket(this.options.fast, {
      headers: { Authorization: "Bearer " + this.options.key },
      maxPayload: FRAME_LIMIT,
      handshakeTimeout: 8000,
      perMessageDeflate: false,
      followRedirects: false,
    })
    this.fast = fast
    fast.on("message", (raw) => {
      const now = process.hrtime.bigint()
      if (this.fast === fast) this.listener?.frame("fast", bytes(raw), now)
    })
    fast.on("unexpected-response", (req, res) => {
      res.resume()
      req.destroy()
      if (this.fast === fast) {
        this.delay = 30_000
        if (res.statusCode === 401)
          this.reset("Fast Feed denied access for this key (HTTP 401).", "missing")
        else if (res.statusCode === 429)
          this.reset(
            "This ticket is in use (HTTP 429). Close the other Fast Feed connection.",
            "occupied",
          )
        else this.reset("Fast Feed returned HTTP " + res.statusCode + ".")
      }
    })
    fast.on("error", () => {
      if (this.fast === fast) this.reset("Fast Feed connection failed.")
    })
    fast.on("close", (code) => {
      if (this.fast !== fast) return
      const detail =
        code === 1008 ? " Check ticket expiry." : code === 1013 ? " Collector fell behind." : ""
      this.reset("Fast Feed disconnected (code " + code + ")." + detail)
    })
    fast.on("open", () => {
      if (this.fast !== fast) return
      this.access = "checking"
      this.delay = 1500
      this.status = "Both feeds connected."
      this.options.report?.(this.status)
      let waitingFast = false
      let waitingRpc = false
      fast.on("pong", () => {
        waitingFast = false
      })
      rpc.on("pong", () => {
        waitingRpc = false
      })
      this.heartbeat = setInterval(() => {
        if (!this.ready || waitingRpc || waitingFast) {
          this.reset("Feed heartbeat missed.")
          return
        }
        waitingFast = waitingRpc = true
        fast.ping()
        rpc.ping()
      }, 15000)
    })
  }
  private reset(reason: string, access: Feeds["access"] = "checking") {
    clearInterval(this.heartbeat)
    clearTimeout(this.watchdog)
    clearTimeout(this.retry)
    const { rpc, fast } = this
    this.rpc = this.fast = undefined
    this.subscription = ""
    this.access = access
    this.retryAt = this.stopped ? undefined : Date.now() + this.delay
    this.status = reason
    if (this.retryAt)
      this.status += " Retrying at " + new Date(this.retryAt).toLocaleTimeString() + "."
    this.options.report?.(this.status)
    this.listener?.dropped()
    rpc?.terminate()
    fast?.terminate()
    if (!this.stopped) {
      this.retry = setTimeout(() => this.connect(), this.delay)
      this.delay = Math.min(30000, this.delay * 2)
    }
  }
  close() {
    this.stopped = true
    this.reset("Collector stopped.")
  }
}
