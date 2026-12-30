import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react"
import { ArrowUpRight, Check, Download, RefreshCw, Wallet as WalletIcon } from "lucide-react"
import {
  formatEther,
  formatUnits,
  getAddress,
  isAddress,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem"
import { CHAIN_ID } from "../../shared/blood.ts"
import { verifyEmitter } from "../../shared/emitter.ts"
import { requireThat, safeError, TICKETS } from "../../shared/sepolia.ts"
import { WALLET_URL, type Session, type WalletSession } from "../../shared/session.ts"
import { readWalletRound, ticketKey, type Round, type WalletRound } from "../../shared/tickets.ts"
import {
  client,
  collector,
  connect,
  localPairing,
  message,
  nextStep,
  sendPulse,
  setup,
  switchNetwork,
  type Account,
} from "./transactions.ts"
import { REPO } from "./Explain.tsx"

const storageKey = "first-blood-emitter-421614"
const addressLink = "https://sepolia.arbiscan.io/address/"
const test = (amount: bigint) => formatUnits(amount, 6) + " TEST"
function gasBalance(amount: bigint) {
  const micros = amount / 10n ** 12n
  return (amount && !micros ? "<0.000001" : formatUnits(micros, 6)) + " ETH"
}
const when = (value: bigint) => new Date(Number(value) * 1000).toLocaleTimeString()
const short = (address: string) => address.slice(0, 6) + "…" + address.slice(-4)
function savedEmitter() {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && isAddress(saved)) return saved
  } catch {
    /* Storage may be disabled. */
  }
  return ""
}

type Choice = { name: string; provider: EIP1193Provider }
type Connection = Account & { provider: EIP1193Provider; chain: number }
export type WalletControl = { send: () => Promise<WalletSession> }
type Props = {
  ref: Ref<WalletControl>
  onSession: (state: Session | undefined) => void
  onLive: () => void
}

function ticketAction(quote: Round) {
  try {
    const { step, amount } = nextStep(quote)
    const label =
      step === "approve"
        ? "Approve " + test(amount)
        : step === "deposit"
          ? "Deposit " + test(amount)
          : "Buy 1 ticket for " + test(amount)
    return { ticket: { step, amount, quote }, label }
  } catch (err) {
    return { reason: safeError(err, "Refresh the quote before buying.") }
  }
}

type Receipt = { owner: Address; digest: Hex; round: bigint }
function ticketStatus(quote: WalletRound, digest: Hex, receipt?: Receipt) {
  const check = (round: bigint, count: bigint) =>
    receipt?.round === round && receipt.digest === digest
      ? "match"
      : ticketKey(quote.purchases, round, count, digest)
  const current = check(quote.round - 1n, quote.quota)
  const next = check(quote.round, quote.alreadyBought)
  const upcoming = current === "none" || (current !== "match" && next === "match")
  const key = upcoming ? next : current
  const time = when(quote.end)
  if (key === "none") {
    if (receipt?.digest === digest && receipt.round + 1n < quote.round)
      return { held: false, text: "Your previous ticket expired." }
    return { held: false, text: "" }
  }
  const timing = upcoming ? "Access starts at " : "This round ends at "
  const detail =
    key === "different"
      ? "This ticket uses a different key. Use the original collector."
      : key === "unknown"
        ? "This wallet has a ticket. Choose Refresh to verify the key."
        : "Ticket matches this collector."
  return {
    held: true,
    matchedNow: current === "match",
    waiting: upcoming && key === "match",
    text: detail + " " + timing + time + ".",
  }
}

export default function Wallet({ ref, onSession, onLive }: Props) {
  const [choices, setChoices] = useState<Choice[]>([])
  const [choice, setChoice] = useState(0)
  const [account, setAccount] = useState<Connection>()
  const [quote, setQuote] = useState<WalletRound>()
  const [code, setCode] = useState(localPairing || "")
  const [input, setInput] = useState("")
  const [observer, setObserver] = useState<WalletSession>()
  const [offline, setOffline] = useState("")
  const [emitter, setEmitter] = useState(savedEmitter)
  const [reviewed, setReviewed] = useState(false)
  const [purchased, setPurchased] = useState<Receipt>()
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")
  const [latest, setLatest] = useState<Hex>()
  const generation = useRef(0)
  const retriedRound = useRef<bigint | undefined>(undefined)
  const locked = useRef(false)
  const connected = account?.chain === CHAIN_ID
  const paired = observer && !offline
  const ready = paired && observer.ready && connected
  const busy = !!progress
  const action = quote && ticketAction(quote)
  const ticket =
    quote &&
    observer &&
    ticketStatus(
      quote,
      observer.digest,
      purchased?.owner === account?.owner ? purchased : undefined,
    )
  const feedStatus =
    observer?.access === "active"
      ? observer.status +
        (ticket?.matchedNow && quote ? " This round ends at " + when(quote.end) + "." : "")
      : [
          ticket?.text,
          ticket?.waiting &&
            observer?.access === "missing" &&
            "This response is normal until then.",
          observer?.status,
        ]
          .filter(Boolean)
          .join(" ")
  const shortfall = quote && quote.price - quote.wallet - quote.credit

  useEffect(() => {
    // Prefer announced wallets. Read the legacy provider only when no
    // wallet answers, and never request accounts just to render this panel.
    function announce(event: Event) {
      const detail = (event as CustomEvent).detail
      if (
        !detail ||
        typeof detail.info?.name !== "string" ||
        typeof detail.provider?.request !== "function"
      )
        return
      const { provider, info } = detail
      setChoices((list) =>
        list.some((item) => item.provider === provider) || list.length >= 16
          ? list
          : [...list, { provider, name: info.name.slice(0, 50) }],
      )
    }
    window.addEventListener("eip6963:announceProvider", announce)
    window.dispatchEvent(new Event("eip6963:requestProvider"))
    const injected = (window as Window & { ethereum?: EIP1193Provider }).ethereum
    if (injected?.request)
      setChoices((list) => (list.length ? list : [{ provider: injected, name: "Browser wallet" }]))
    return () => window.removeEventListener("eip6963:announceProvider", announce)
  }, [])

  function disconnect() {
    generation.current++
    setAccount(undefined)
    setQuote(undefined)
    setReviewed(false)
    setLatest(undefined)
    setError("")
  }

  useEffect(() => {
    if (!account) return
    const { provider } = account
    const changed = () => {
      disconnect()
      setError("Wallet or network changed. Reconnect to continue.")
    }
    provider.on?.("accountsChanged", changed)
    provider.on?.("chainChanged", changed)
    provider.on?.("disconnect", changed)
    return () => {
      provider.removeListener?.("accountsChanged", changed)
      provider.removeListener?.("chainChanged", changed)
      provider.removeListener?.("disconnect", changed)
    }
  }, [account])

  useEffect(() => {
    if (!code || busy) return
    let active = true,
      timer = 0
    async function poll() {
      try {
        const state = await collector(code, { action: "status" }, observer?.digest)
        if (active && !locked.current) {
          setObserver(state)
          setOffline("")
        }
      } catch (err) {
        if (active && !locked.current)
          setOffline(message(err, "Collector unavailable. Restart it and pair again."))
      }
      if (active) timer = window.setTimeout(poll, 2000)
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [code, busy, observer?.digest])

  useEffect(() => {
    onSession(
      observer && {
        ...observer,
        ready: !!ready && !busy,
        status:
          progress || offline || (!connected ? "Reconnect your wallet in Run live." : feedStatus),
      },
    )
  }, [observer, ready, connected, busy, progress, offline, feedStatus, onSession])

  async function run(label: string, job: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setError("")
    setProgress(label)
    try {
      await job()
    } catch (err) {
      setError(message(err, "Request failed. Check your wallet and Sepolia RPC before retrying."))
    } finally {
      locked.current = false
      setProgress("")
    }
  }

  async function retryConnection() {
    requireThat(observer?.contract && paired, "Pair the collector and choose an emitter.")
    setObserver(
      await collector(code, { action: "retry", contract: observer.contract }, observer.digest),
    )
  }

  // Bring the next attempt forward once when this collector's ticket becomes
  // valid. A late poll or another tab may already have connected in the meantime.
  useEffect(() => {
    if (
      !quote ||
      !ticket?.matchedNow ||
      retriedRound.current === quote.round ||
      busy ||
      !connected ||
      !paired ||
      !observer.contract ||
      observer.busy ||
      observer.access !== "missing" ||
      !observer.connection?.canRetry
    )
      return
    retriedRound.current = quote.round
    void run("Reconnecting…", retryConnection)
  }, [quote, ticket?.matchedNow, busy, connected, paired, observer])

  async function refresh(owner: Address) {
    const current = generation.current
    setProgress("Checking TEST, ETH and tickets…")
    try {
      const next = await readWalletRound(client, owner)
      if (current !== generation.current) return
      if (quote && (quote.price !== next.price || quote.round !== next.round)) setReviewed(false)
      setQuote(next)
    } catch (err) {
      if (current === generation.current) setQuote(undefined)
      throw err
    }
  }

  // Recheck eligibility at the end of the renewal window and at rollover.
  // A new click is required for every write.
  useEffect(() => {
    if (!account || !connected || busy) return
    const next = quote && (quote.reservedUntil > quote.now ? quote.reservedUntil : quote.end)
    const ms = next ? Number(next) * 1000 - Date.now() + 2000 : 30_000
    const timer = window.setTimeout(
      () => void run("Refreshing…", () => refresh(account.owner)),
      Math.max(5000, ms),
    )
    return () => clearTimeout(timer)
  }, [quote, account, connected, busy])

  async function start() {
    const provider = choices[choice]?.provider
    requireThat(provider, "Open this page in a browser with an Ethereum wallet, then reload.")
    const wallet = connect(provider)
    if (account) await switchNetwork(wallet)
    const [owner] = account ? await wallet.getAddresses() : await wallet.requestAddresses()
    requireThat(owner, "Select an account in your wallet.")
    const chain = await wallet.getChainId()
    setAccount({ provider, wallet, owner, chain })
    setError("")
    if (chain === CHAIN_ID) await refresh(owner)
  }

  async function pair() {
    const pairing = input.trim()
    const state = await collector(pairing, { action: "status" })
    retriedRound.current = undefined
    setInput("")
    setCode(pairing)
    setObserver(state)
    setOffline("")
    setReviewed(false)
  }

  async function attach(value: string) {
    requireThat(isAddress(value), "Enter the address of an existing PulseEmitter.")
    const contract = getAddress(value)
    setProgress("Verifying PulseEmitter…")
    await verifyEmitter(client, contract)
    setObserver(await collector(code, { action: "attach", contract }, observer?.digest))
    setEmitter(contract)
    try {
      localStorage.setItem(storageKey, contract)
    } catch {
      /* Storage may be disabled. */
    }
  }

  function submitter() {
    requireThat(account && connected && paired, "Reconnect the collector and your wallet.")
    const current = generation.current
    return {
      account,
      valid: () => generation.current === current,
      report: (label: string, hash?: Hex) => {
        setProgress(label)
        if (hash) setLatest(hash)
      },
    }
  }
  async function write(ticket?: NonNullable<typeof action>["ticket"]) {
    requireThat(
      observer && account && (!ticket || reviewed),
      "Review the collector key hash first.",
    )
    const current = generation.current
    try {
      const contract = await setup(submitter(), code, observer, ticket)
      if (ticket?.step === "purchase")
        setPurchased({ owner: account.owner, digest: observer.digest, round: ticket.quote.round })
      if (contract) {
        setEmitter(contract)
        await attach(contract)
      }
      if (generation.current === current) await refresh(account.owner)
    } catch (err) {
      // An uncertain receipt must not leave a stale buy or deposit button.
      setQuote(undefined)
      setReviewed(false)
      throw err
    }
  }

  useImperativeHandle(ref, () => ({
    async send() {
      if (locked.current || !observer || !ready)
        throw new Error("Check your wallet and both feeds in Run live.")
      locked.current = true
      setError("")
      setProgress("Checking PulseEmitter…")
      try {
        const next = await sendPulse(submitter(), code, observer)
        setObserver(next)
        return next
      } catch (err) {
        const reason = message(
          err,
          "Pulse failed. Check the last transaction in your wallet before retrying.",
        )
        setError(reason)
        throw new Error(reason)
      } finally {
        locked.current = false
        setProgress("")
      }
    },
  }))

  return (
    <div className="wallet">
      {!(paired && connected && observer.contract) && (
        <p>
          On Arbitrum Sepolia, TEST buys Fast Feed access and ETH pays for gas. Confirm each
          transaction in your wallet.
        </p>
      )}
      <section>
        <div className="step-title">
          <h3>1. Wallet</h3>
          {account && (
            <button className="text-button" disabled={busy} onClick={disconnect}>
              Disconnect
            </button>
          )}
        </div>
        {!account && choices.length > 1 && (
          <select
            aria-label="Browser wallet"
            value={choice}
            disabled={busy}
            onChange={(event) => setChoice(Number(event.target.value))}
          >
            {choices.map(({ name }, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
        )}
        {account && (
          <div className="step-title">
            <a
              href={addressLink + account.owner}
              target="_blank"
              rel="noreferrer"
              title={account.owner}
            >
              {short(account.owner)} <ArrowUpRight />
            </a>
            {connected && (
              <button
                className="text-button"
                disabled={busy}
                onClick={() => run("Refreshing…", () => refresh(account.owner))}
              >
                <RefreshCw /> Refresh
              </button>
            )}
          </div>
        )}
        {!connected && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => run("Check your wallet…", start)}
          >
            <WalletIcon />
            {account ? "Switch to Arbitrum Sepolia" : "Connect wallet"}
          </button>
        )}
        {connected && quote && (
          <dl className="balances">
            <div>
              <dt>Wallet</dt>
              <dd>{test(quote.wallet)}</dd>
            </div>
            <div>
              <dt>Gas</dt>
              <dd title={formatEther(quote.eth) + " ETH"}>{gasBalance(quote.eth)}</dd>
            </div>
            <div>
              <dt>Deposited</dt>
              <dd>{test(quote.credit)}</dd>
            </div>
            <div>
              <dt>Ticket price</dt>
              <dd>{test(quote.price)}</dd>
            </div>
          </dl>
        )}
        {quote?.eth === 0n && <p>Fund this address with ETH on Arbitrum Sepolia to pay gas.</p>}
        {shortfall !== undefined &&
          shortfall > 0n &&
          !quote?.alreadyBought &&
          !ticket?.held &&
          observer?.access !== "active" && (
            <p>
              You need {test(shortfall)} more for a new ticket. You can also use an active ticket.
            </p>
          )}
      </section>
      <section>
        <div className="step-title">
          <h3>2. Local collector</h3>
          {paired && (
            <span className="checked">
              <Check /> Paired
            </span>
          )}
        </div>
        {!paired && !localPairing && (
          <>
            <p>
              Run the collector with Node.js 24+ to sign in to Fast Feed and time both feeds on one
              clock. It keeps your feed key on this computer.
            </p>
            <div className="step-title">
              <a href="./first-blood.cjs" download="first-blood.cjs">
                <Download /> Download collector
              </a>
              <a href="./first-blood.cjs.sha256" target="_blank" rel="noreferrer">
                SHA-256 <ArrowUpRight />
              </a>
            </div>
            <pre>
              <code>node first-blood.cjs</code>
            </pre>
            <p>
              Enter the pairing code printed in your terminal or{" "}
              <a href={WALLET_URL} target="_blank" rel="noreferrer">
                open the local app <ArrowUpRight />
              </a>
              .
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void run("Pairing…", pair)
              }}
            >
              <input
                aria-label="Pairing code"
                type="password"
                autoComplete="off"
                placeholder="Pairing code"
                maxLength={24}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <button className="outline" disabled={busy || !input}>
                Pair
              </button>
            </form>
          </>
        )}
        {offline && (
          <p role="alert">
            {offline} {localPairing && "If you restarted the collector, reload this page."}
          </p>
        )}
        {paired && <p>Blood matches both feeds locally. Keep the collector running.</p>}
      </section>
      {paired && connected && (
        <section>
          <h3>3. PulseEmitter</h3>
          {observer.contract ? (
            <a
              href={addressLink + observer.contract}
              target="_blank"
              rel="noreferrer"
              title={observer.contract}
            >
              {short(observer.contract)} <ArrowUpRight />
            </a>
          ) : (
            <>
              <p>
                Deploy the small event contract once, or reuse an existing deployment. We verify its
                bytecode before subscribing.
              </p>
              <button
                className={isAddress(emitter.trim()) ? "outline" : "primary"}
                disabled={busy || !quote?.eth || observer.busy}
                onClick={() => run("Preparing deployment…", () => write())}
              >
                Deploy PulseEmitter
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void run("Checking address…", () => attach(emitter.trim()))
                }}
              >
                <input
                  aria-label="PulseEmitter address"
                  placeholder="0x… emitter address"
                  value={emitter}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setEmitter(e.target.value)}
                />
                <button
                  className={isAddress(emitter.trim()) ? "primary" : "outline"}
                  disabled={busy || !emitter || observer.busy}
                >
                  Use emitter
                </button>
              </form>
            </>
          )}
        </section>
      )}
      {paired && connected && observer.contract && (
        <section>
          <div className="step-title">
            <h3>4. Fast Feed access</h3>
            <button className={ready ? "primary" : "outline"} disabled={busy} onClick={onLive}>
              Open live monitor
            </button>
          </div>
          <p role="status">{feedStatus}</p>
          {observer.access === "active" ? (
            <p>Each pulse sends one zero-value transaction. You pay only for gas in Sepolia ETH.</p>
          ) : (
            <p>Send pulse unlocks automatically when both feeds connect.</p>
          )}
          {observer.connection?.retryAt && (
            <button
              className="text-button"
              disabled={busy || observer.busy || !observer.connection.canRetry}
              onClick={() => run("Reconnecting…", retryConnection)}
            >
              <RefreshCw /> Retry connection
            </button>
          )}
          {observer.access === "missing" && quote && !ticket?.held && (
            <>
              <p>
                One ticket costs <b>{test(quote.price)}</b> for the next 10-minute round starting at{" "}
                <b>{when(quote.end)}</b>. Use your deposit first. Approve and deposit only the
                difference.
              </p>
              <a href={addressLink + TICKETS} target="_blank" rel="noreferrer">
                Tickets contract <ArrowUpRight />
              </a>
              {action?.ticket ? (
                <>
                  <label className="review">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      disabled={busy}
                      onChange={(e) => setReviewed(e.target.checked)}
                    />{" "}
                    This key hash matches my terminal
                  </label>
                  <code className="hash">{observer.digest}</code>
                  <button
                    className="primary"
                    disabled={busy || !quote.eth || !reviewed || observer.busy}
                    onClick={() => run("Checking ticket…", () => write(action.ticket))}
                  >
                    {action.label}
                  </button>
                </>
              ) : (
                <p>{action?.reason}</p>
              )}
            </>
          )}
        </section>
      )}
      {latest && (
        <a href={"https://sepolia.arbiscan.io/tx/" + latest} target="_blank" rel="noreferrer">
          View last transaction <ArrowUpRight />
        </a>
      )}
      {progress && (
        <p role="status" className="wallet-state">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="wallet-state">
          {error} {connected && !quote && "Choose Refresh to check the latest balances."}
        </p>
      )}
      <a href={REPO + "/blob/main/Docs/Getting-started.md"} target="_blank" rel="noreferrer">
        Setup guide <ArrowUpRight />
      </a>
    </div>
  )
}
