import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Moon,
  Sun,
  Wallet as WalletIcon,
  X,
} from "lucide-react"
import { loadBlood, type Blood } from "../../shared/blood.ts"
import {
  CAPTURE_LIMIT,
  MAX_RACES,
  MAX_SEQUENCE,
  example,
  exportRaces,
  readCapture,
  type Race,
} from "../../shared/race.ts"
import { readLink } from "../../shared/links.ts"
import type { Session } from "../../shared/session.ts"
import { Mark, Wordmark } from "./Mark.tsx"
import { Monitor } from "./Monitor.tsx"
import { Explain, REPO } from "./Explain.tsx"
import { History } from "./History.tsx"
import type { WalletControl } from "./Wallet.tsx"
import "./style.css"

const Wallet = lazy(() =>
  import("./Wallet.tsx").catch(() => ({
    default: () => (
      <p role="alert">Couldn’t load the wallet module. Reload the page to try again.</p>
    ),
  })),
)
const token = document.body.dataset.session
const signerMode = location.hostname === "127.0.0.1" && !!token
const standalone = location.hostname === "127.0.0.1" && !!document.body.dataset.wallet
type Source = "sample" | "capture" | "live"

async function requestSession(send = false): Promise<Session> {
  if (!signerMode) throw new Error("The local collector is unavailable.")
  const response = await fetch(
    send ? "./api/pulse" : "./api/session",
    send
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-First-Blood": token! },
          body: "{}",
          signal: AbortSignal.timeout(55_000),
        }
      : { cache: "no-store", signal: AbortSignal.timeout(5000) },
  )
  if (!response.ok)
    throw new Error(
      send
        ? "Pulse request failed. Check the collector before retrying."
        : "Collector unavailable.",
    )
  return response.json()
}

function App() {
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem("first-blood-theme") === "light"
    } catch {
      return false
    }
  })
  const [blood, setBlood] = useState<Blood>()
  const [error, setError] = useState("")
  const [loadingError, setLoadingError] = useState(false)
  const [examples, setExamples] = useState<Race[]>([])
  const [capture, setCapture] = useState<{ races: Race[]; source: "sepolia" | "sample" }>()
  const [source, setSource] = useState<Source>(signerMode ? "live" : "sample")
  const [session, setSession] = useState<Session>()
  const [offline, setOffline] = useState(false)
  const [sending, setSending] = useState(false)
  const [selected, setSelected] = useState<number>()
  const [cycle, setCycle] = useState(0)
  const [animate, setAnimate] = useState(false)
  const [showWallet, setShowWallet] = useState(standalone)
  const walletDialog = useRef<HTMLDialogElement>(null)
  const wallet = useRef<WalletControl>(null)
  const alert = useRef<HTMLDivElement>(null)
  const help = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const scope = useRef<HTMLDivElement>(null)
  const live = source === "live"
  const pending = live && (sending || !!session?.busy)
  const races =
    source === "sample" ? examples : live ? (session?.races ?? []) : (capture?.races ?? [])
  const onchain = live || (source === "capture" && capture?.source === "sepolia")
  const displayed = races.find((r) => r.seq === selected) ?? races.at(-1)

  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark"
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", light ? "#faf8f2" : "#0a0a0a")
    try {
      localStorage.setItem("first-blood-theme", light ? "light" : "dark")
    } catch {
      /* Storage may be disabled. */
    }
  }, [light])
  useEffect(() => {
    let active = true
    async function boot() {
      try {
        const res = await fetch("./pulse.wasm")
        if (!res.ok) throw new Error()
        const engine = await loadBlood(await res.arrayBuffer())
        const initial = Array.from({ length: 8 }, (_, i) => example(engine, i + 1))
        if (active) {
          setBlood(() => engine)
          setExamples(initial)
        }
      } catch {
        if (active) setLoadingError(true)
      }
    }
    void boot()
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!blood || signerMode) return
    const engine = blood
    function restore() {
      if (location.hash === "#live") return openWallet()
      try {
        const shared = readLink(engine, location.hash)
        if (!shared) return
        walletDialog.current?.close()
        setError("")
        if (shared.kind === "builtin") {
          const start = Math.max(1, shared.seq - 7)
          setExamples(
            Array.from({ length: shared.seq - start + 1 }, (_, i) => example(engine, start + i)),
          )
          setSource("sample")
          play(shared.seq, false)
        } else {
          setCapture(shared.capture)
          setSource("capture")
          play(undefined, false)
        }
      } catch {
        setError("This replay link is incomplete or invalid.")
      }
    }
    restore()
    window.addEventListener("hashchange", restore)
    return () => window.removeEventListener("hashchange", restore)
  }, [blood])
  useEffect(() => {
    if (!signerMode || !live || sending) return
    let active = true
    let timeout = 0
    async function refresh() {
      try {
        const current = await requestSession()
        if (active) {
          setSession(current)
          setOffline(false)
        }
      } catch {
        if (active) setOffline(true)
      }
      if (active) timeout = window.setTimeout(refresh, 1200)
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [live, sending])

  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "nearest" })
  }, [error])

  useEffect(() => {
    if (standalone && !location.hash) walletDialog.current?.showModal()
  }, [])

  function openWallet() {
    setShowWallet(true)
    walletDialog.current?.showModal()
  }
  function clearLink() {
    if (/^#(pulse|sample)=/.test(location.hash)) {
      history.replaceState(null, "", location.pathname + location.search)
    }
  }
  function choose(next: Source) {
    clearLink()
    setSource(next)
    setSelected(undefined)
    setCycle(0)
    setError("")
  }
  function pick(value: string) {
    if (value === "open") picker.current?.click()
    else if (value === "live" && !signerMode && !session?.ready) openWallet()
    else choose(value as Source)
  }
  async function importFile(file: File | undefined) {
    if (!file || !blood) return
    try {
      if (file.size > CAPTURE_LIMIT) throw new Error("Choose a capture smaller than 1 MB.")
      const input = readCapture(blood, await file.text())
      setCapture(input)
      choose("capture")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that file.")
    }
  }
  function download() {
    const data = exportRaces(races, onchain ? "sepolia" : "sample")
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `first-blood-${onchain ? "sepolia" : "sample"}-${races.at(-1)?.seq}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  function play(seq?: number, manual = true) {
    setAnimate(manual || !matchMedia("(prefers-reduced-motion: reduce)").matches)
    setSelected(seq)
    setCycle((x) => x + 1)
  }
  async function send() {
    if (!blood || pending) return
    setError("")
    if (source === "capture") {
      if (races.length > 1) clearLink()
      const i = races.findIndex((x) => x.seq === displayed?.seq)
      play(races[(i + 1) % races.length]?.seq)
      return
    }
    if (live) {
      if (!session?.ready || offline) return
      setSending(true)
      try {
        const next = signerMode ? await requestSession(true) : await wallet.current!.send()
        setSession(next)
        if (next.races.at(-1)?.tx === next.latestTx && next.latestTx !== session.latestTx)
          play(undefined, false)
      } catch (e) {
        setError((e as Error).message)
        setOffline(signerMode)
      } finally {
        setSending(false)
      }
    } else {
      clearLink()
      const next = (examples.at(-1)?.seq ?? 0) + 1
      setExamples(
        next > MAX_SEQUENCE
          ? [example(blood, 1)]
          : [...examples, example(blood, next)].slice(-MAX_RACES),
      )
      play(undefined, false)
    }
  }
  const status = loadingError
    ? "Matcher unavailable"
    : !blood
      ? "Loading Blood…"
      : pending
        ? "Listening for both feeds…"
        : live
          ? "Awaiting first pulse"
          : "Ready"
  return (
    <main>
      <header>
        <div className="network">
          <Mark cycle={cycle} />
          <span>Arbitrum Sepolia</span>
        </div>
        <nav aria-label="Project">
          {!signerMode && (
            <button
              type="button"
              className="text-button launch"
              title="Run live on Arbitrum Sepolia"
              onClick={openWallet}
            >
              <WalletIcon />
              <span>Run live</span>
            </button>
          )}
          <button type="button" className="text-button" onClick={() => help.current?.showModal()}>
            <CircleHelp />
            <span>How it works</span>
          </button>
          <a href={REPO} target="_blank" rel="noreferrer">
            GitHub
            <ArrowUpRight />
          </a>
          <button
            type="button"
            className="icon"
            aria-label={light ? "Use dark theme" : "Use light theme"}
            onClick={() => setLight(!light)}
          >
            {light ? <Moon /> : <Sun />}
          </button>
        </nav>
      </header>
      <section className="hero" aria-label="Race controls">
        <div>
          <Wordmark />
          <p>Arbitrum Fast Feed vs. standard RPC, powered by Blood.</p>
        </div>
        <div className="actions">
          <label className="select source">
            <span>{source === "capture" ? "Capture" : live ? "Live Sepolia" : "Sample data"}</span>
            <ChevronDown />
            <select
              aria-label="Pulse source"
              disabled={pending || !blood}
              value={source}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="sample">Sample data</option>
              {capture && <option value="capture">Imported capture</option>}
              <option value="open">Open capture…</option>
              <option value="live">{signerMode ? "Live Sepolia" : "Run on Sepolia…"}</option>
            </select>
          </label>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".json,application/json"
            aria-label="Open JSON capture"
            onChange={(e) => {
              void importFile(e.target.files?.[0])
              e.target.value = ""
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={!blood || pending || (live && (!session?.ready || offline))}
            onClick={send}
          >
            <Activity />
            {pending
              ? "Sending…"
              : source === "capture"
                ? races.length === 1
                  ? "Replay pulse"
                  : "Next pulse"
                : live
                  ? "Send pulse"
                  : "Run pulse"}
          </button>
        </div>
      </section>
      {loadingError && (
        <div className="notice" role="alert">
          <span>Couldn’t start Blood. Check WebAssembly support.</span>
          <button className="text-button" onClick={() => location.reload()}>
            Reload page
          </button>
        </div>
      )}
      {error && (
        <div className="notice" ref={alert} role="alert">
          <span>{error}</span>
          <button className="icon" aria-label="Dismiss error" onClick={() => setError("")}>
            <X />
          </button>
        </div>
      )}
      {source === "capture" && (
        <p className="notice">
          Imported {onchain ? "Sepolia" : "sample"} timings. Blood matches the reconstructed logs
          from both feeds. The arrival times are unverified.
        </p>
      )}
      {live && (
        <div className="live-info">
          <span role="status">
            {offline
              ? "Collector disconnected. Reconnecting…"
              : (session?.status ?? "Connecting to the collector…")}
          </span>
          {session && (
            <small>
              {session.remaining} sends left ·{" "}
              {signerMode
                ? session.feeLimit + " ETH max per send"
                : "Wallet confirmation per pulse"}{" "}
              · {session.missed} incomplete
            </small>
          )}
          {!signerMode && !pending && !session?.ready && (
            <button className="text-button" onClick={openWallet}>
              Open setup
            </button>
          )}
          {session?.latestTx && (
            <a
              href={"https://sepolia.arbiscan.io/tx/" + session.latestTx}
              target="_blank"
              rel="noreferrer"
            >
              Last transaction <ArrowUpRight />
            </a>
          )}
        </div>
      )}
      {displayed?.origin === "first" && (
        <p className="notice">Wallet pulse · 0 ms marks the first arrival on either feed.</p>
      )}
      <div ref={scope}>
        <Monitor
          race={displayed}
          cycle={cycle}
          animate={animate}
          pending={pending}
          status={status}
          onPlay={() => play(displayed?.seq)}
        />
      </div>
      <Explain blood={blood} />
      <History
        empty={
          loadingError
            ? "Matcher unavailable."
            : !blood
              ? "Loading pulse history…"
              : live && !session
                ? offline
                  ? "Waiting for collector…"
                  : "Connecting to collector…"
                : undefined
        }
        races={races}
        selected={displayed}
        enabled={!pending}
        onchain={onchain}
        builtin={source === "sample"}
        onSelect={(r) => {
          if (r.seq !== displayed?.seq) clearLink()
          play(r.seq)
          if ((scope.current?.getBoundingClientRect().top ?? 0) < 0)
            scope.current?.scrollIntoView({ block: "start" })
        }}
        onExport={download}
      />
      <footer>
        <span>
          <a href="https://blood-lang.org/" target="_blank" rel="noreferrer">
            Blood
          </a>{" "}
          matches both feeds in WebAssembly
        </span>
        <a href={REPO + "/blob/main/Docs/Getting-started.md"} target="_blank" rel="noreferrer">
          Sepolia setup
          <ArrowUpRight />
        </a>
      </footer>
      <dialog
        ref={help}
        aria-labelledby="guide-title"
        onClick={(e) => {
          if (e.target === help.current) help.current.close()
        }}
      >
        <article>
          <div className="history-head">
            <h2 id="guide-title">How it works</h2>
            <button className="icon" aria-label="Close" onClick={() => help.current?.close()}>
              <X />
            </button>
          </div>
          <p>
            Blood matches the same Solidity event on Fast Feed and standard RPC. Each peak marks
            when a message arrived. The earlier peak wins.
          </p>
          <p>
            In sample mode, your browser runs Blood as WebAssembly on simulated messages with preset
            arrival times. Slow the replay or drag the timeline to inspect the gap.
          </p>
          <p>
            Open <b>How fast is Blood?</b> below the chart to compare the time Blood and TypeScript
            take to process the same messages.
          </p>
          <h3>Real measurements</h3>
          <p>
            {signerMode ? (
              <>Your local CLI signer sends each pulse.</>
            ) : (
              <>
                Choose <b>Run live</b> to connect your browser wallet and a local collector.
              </>
            )}{" "}
            TEST buys Fast Feed access for the next round. Sepolia ETH pays gas. The collector
            timestamps both messages before Blood parses them.
          </p>
          <p>
            Use <b>Share pulse</b> for one replay or export the session as JSON and choose{" "}
            <b>Open capture</b> on this page. The file stays in your browser.
          </p>
          <a href={REPO + "/blob/main/Docs/Getting-started.md"} target="_blank" rel="noreferrer">
            Read the setup guide <ArrowUpRight />
          </a>
        </article>
      </dialog>
      {!signerMode && (
        <dialog
          ref={walletDialog}
          aria-labelledby="wallet-title"
          onClose={() => {
            if (location.hash === "#live")
              history.replaceState(null, "", location.pathname + location.search)
          }}
          onClick={(e) => {
            if (e.target === walletDialog.current) walletDialog.current.close()
          }}
        >
          <article>
            <div className="history-head">
              <h2 id="wallet-title">Run on Sepolia</h2>
              <button
                className="icon"
                aria-label="Close"
                onClick={() => walletDialog.current?.close()}
              >
                <X />
              </button>
            </div>
            {showWallet && (
              <Suspense fallback={<p role="status">Loading wallet…</p>}>
                <Wallet
                  ref={wallet}
                  onSession={setSession}
                  onLive={() => {
                    choose("live")
                    walletDialog.current?.close()
                  }}
                />
              </Suspense>
            )}
          </article>
        </dialog>
      )}
    </main>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
