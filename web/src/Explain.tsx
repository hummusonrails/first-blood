import { useState } from "react"
import { ArrowUpRight, ChevronDown, CodeXml } from "lucide-react"
import { benchmark, FRAME_COUNTS, type FrameCount, type Benchmark } from "../../shared/benchmark.ts"
import type { Blood } from "../../shared/blood.ts"

export const REPO = "https://github.com/hummusonrails/first-blood"
const protocol =
  "https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed"
export function Explain({ blood }: { blood: Blood | undefined }) {
  const [scores, setScores] = useState<Benchmark>()
  const [size, setSize] = useState<FrameCount>(32)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function run() {
    if (!blood || busy) return
    setBusy(true)
    setError(false)
    try {
      setScores(await benchmark(blood, size))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details id="tech" className="technical">
      <summary>
        <CodeXml />
        How fast is Blood?
        <ChevronDown />
      </summary>
      <div className="technical-body">
        <div>
          <h3>What the chart measures</h3>
          <p>
            Arbitrum’s sequencer can stream a partial receipt on Fast Feed as soon as it executes a
            transaction. An RPC node usually emits the <code>eth_subscribe</code> log after
            processing the block. Provider queues and network jitter can reverse the order. Neither
            arrival proves finality.
          </p>
          <p>
            The collector reads <code>process.hrtime.bigint()</code> at the start of each WebSocket
            callback, before parsing. With a browser wallet, the first matching arrival sets zero.
            With the CLI signer, the clock starts just before broadcast. The gap{" "}
            <code>tRPC − tFast</code> measures the difference in arrival times, including transport
            and event loop scheduling. Samples use preset times.
          </p>
          <h3>How Blood matches both feeds</h3>
          <p>
            The same Blood WebAssembly module matches both feeds. It reads live frames in the Node
            collector and reconstructed frames in browser replays. Blood scans a reusable buffer for
            the transaction hash. While the wallet returns the hash, Blood looks for the pulse ID so
            early arrivals keep their original timestamps. A miss skips JSON decoding. Escaped
            strings take the full parsing path.
          </p>
          <pre>
            <code>
              {
                "if !candidate(raw, hash) { return -1 }\nlet result = try classify(raw, target, lane)"
              }
            </code>
          </pre>
          <p>
            On a hit, <code>std.json.Cursor</code> checks the envelope, hash, emitter, event
            signature and indexed ID without building a JavaScript object graph. Each frame still
            costs a copy into Wasm. Rejecting unrelated frames early can reduce queueing for later
            messages.
          </p>
          <div className="links">
            <a href={REPO + "/blob/main/engine/main.blood"} target="_blank" rel="noreferrer">
              Blood source <ArrowUpRight />
            </a>
            <a href={protocol} target="_blank" rel="noreferrer">
              Wire format <ArrowUpRight />
            </a>
          </div>
        </div>
        <div>
          <h3>Blood vs. TypeScript</h3>
          <p>
            Your browser runs Blood and two TypeScript matchers on identical synthetic frames. Each
            pass has one match per feed. Both TypeScript paths decode UTF-8. The guarded one checks
            for the hash before <code>JSON.parse</code>.
          </p>
          <p>
            Results show median processing time in microseconds per frame over nine warmed batches.
            The benchmark rotates execution order, checks results and includes the Wasm copy. It
            excludes network I/O. Lower is faster.
          </p>
          <div className="bench-controls">
            <label className="select">
              <span>2 of {size} match</span>
              <ChevronDown />
              <select
                aria-label="Benchmark workload"
                disabled={busy}
                value={size}
                onChange={(e) => {
                  setScores(undefined)
                  setError(false)
                  setSize(Number(e.target.value) as FrameCount)
                }}
              >
                {FRAME_COUNTS.map((n) => (
                  <option key={n} value={n}>
                    2 of {n} match
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="outline" disabled={!blood || busy} onClick={run}>
              {busy ? "Measuring…" : scores ? "Run again" : "Run benchmark"}
            </button>
          </div>
          <div aria-live="polite">
            {scores?.map((row) => (
              <div className="bench-row" key={row.name}>
                <span>{row.name}</span>
                <b>{row.micros.toFixed(3)} µs</b>
              </div>
            ))}
            {error && (
              <p role="alert">Benchmark failed its consistency check. Reload and try again.</p>
            )}
          </div>
          <p>
            If every frame matches, the scan adds work. Guarded JavaScript can also win on sparse
            traffic. Your engine, hardware and system load all matter.
          </p>
          <a href={REPO + "/blob/main/shared/benchmark.ts"} target="_blank" rel="noreferrer">
            Benchmark source <ArrowUpRight />
          </a>
        </div>
      </div>
    </details>
  )
}
