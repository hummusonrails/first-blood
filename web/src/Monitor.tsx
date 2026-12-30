import { useLayoutEffect, useRef, useState } from "react"
import { ChevronDown, Pause, Play, RotateCcw } from "lucide-react"
import { lead, type Race } from "../../shared/race.ts"

export function time(us: number) {
  return (us / 1000).toFixed(us > 0 && us < 100 ? 3 : 1)
}
export const numberOf = (n: number) => "#" + String(n).padStart(3, "0")
export const winner = (gap: number) => (gap > 0 ? "Fast Feed" : gap < 0 ? "Standard RPC" : "Tie")

function niceCap(max: number) {
  const raw = Math.max(max * 1.14, 10000) / 6
  const base = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * base >= raw)! * base
  return step * 6
}

// A single ECG glyph marks each observation. The R peak is exactly at x.
// The surrounding line has no quantitative y axis.
function signal(x: number, y: number, w: number) {
  const s = Math.max(0, Math.min(1, x / 88, (w - x) / 86))
  const p = (dx: number, dy: number) => `${(x + dx * s).toFixed(2)} ${y + dy}`
  return `M0 ${y} H${x - 82 * s}
    C${p(-73, 0)} ${p(-72, -8)} ${p(-66, -8)}
    S${p(-57, 0)} ${p(-51, 0)}
    L${p(-27, 0)} ${p(-20, -3)} ${p(-14, 11)} ${p(-9, 3)}
    L${p(0, -40)} ${p(11, 22)} ${p(19, -3)} ${p(26, 0)}
    C${p(36, 0)} ${p(40, -14)} ${p(52, -14)}
    S${p(68, 0)} ${p(80, 0)} H${w}`
}

type Props = {
  race: Race | undefined
  cycle: number
  animate: boolean
  onPlay: () => void
  pending: boolean
  status: string
}
export function Monitor({ race, cycle, animate, onPlay, pending, status }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setWidth] = useState(760)
  const [speed, setSpeed] = useState(10)
  const [pos, setPos] = useState(1)
  const [paused, setPaused] = useState(false)
  const fraction = useRef(1)
  const cap = niceCap(race ? Math.max(race.fast, race.rpc) : 250000)
  const duration = (cap / 1000) * speed
  const gap = race ? lead(race) : 0
  const done = pos === 1
  const ready = !!race && !pending
  // A wallet run starts at the first arrival. Leave space for that peak's
  // leading edge without inventing a pre-broadcast delay on the time axis.
  const inset = race?.origin === "first" ? Math.min(74, w * 0.16) : 0
  const span = w - inset
  const sweep = inset + span * pos
  const ticks =
    span < 226 || (span < 330 && cap >= 1_000_000)
      ? 2
      : span < 480 || (span < 625 && cap >= 1_000_000)
        ? 3
        : 6
  const previousCycle = useRef(0)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(wrap.current!)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const fresh = cycle !== previousCycle.current
    previousCycle.current = cycle
    fraction.current = fresh && cycle && ready && animate ? 0 : 1
    setPos(fraction.current)
    setPaused(false)
  }, [cycle, ready, animate, race?.tx])
  useLayoutEffect(() => {
    if (paused || fraction.current >= 1) return
    let handle = 0
    const start = performance.now() - duration * fraction.current
    const draw = (now: number) => {
      fraction.current = Math.max(0, Math.min(1, (now - start) / duration))
      setPos(fraction.current)
      if (fraction.current < 1) handle = requestAnimationFrame(draw)
    }
    handle = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(handle)
  }, [duration, cycle, paused, ready, race?.tx])
  const rows = [
    { name: "Fast Feed", value: race?.fast ?? 0, css: "fast", y: 60 },
    { name: "Standard RPC", value: race?.rpc ?? 0, css: "rpc", y: 177 },
  ]
  const left = inset + (Math.min(...rows.map((r) => r.value)) * span) / cap
  const deltaX = (Math.abs(gap) * span) / cap
  const right = left + deltaX
  const result = !ready
    ? status
    : !done
      ? paused
        ? "Paused at " + time(Math.round(cap * pos)) + " ms"
        : "Replaying pulse"
      : gap === 0
        ? "Both arrived together"
        : `${winner(gap)} by ${time(Math.abs(gap))}\u00a0ms`
  return (
    <section className="monitor" aria-label="Pulse timings">
      <div className="toolbar">
        <div className="result">
          {ready && <span>{"Pulse " + numberOf(race.seq)}</span>}
          <strong aria-live="polite" className={done && ready && gap > 0 ? "fast" : ""}>
            {result}
          </strong>
        </div>
        <div className="control-pair">
          <button
            type="button"
            className="text-button replay"
            disabled={!ready}
            onClick={done ? onPlay : () => setPaused(!paused)}
          >
            {done ? <RotateCcw /> : paused ? <Play /> : <Pause />}
            {done ? "Replay" : paused ? "Resume" : "Pause"}
          </button>
          <label className="select speed">
            <span>{speed === 1 ? "1×" : "1/" + speed + "×"}</span>
            <ChevronDown />
            <select
              aria-label="Replay speed"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {[1, 4, 10, 20].map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? "Real time" : `1/${v} speed`}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="paper-chart">
        <div className="measures">
          {rows.map((row) => (
            <div key={row.css} className={row.css}>
              <div>{row.name}</div>
              <strong className={row.value >= 1_000_000 ? "long" : undefined}>
                {ready && pos * cap >= row.value ? time(row.value) : "—"} <small>ms</small>
              </strong>
            </div>
          ))}
        </div>
        <div ref={wrap} className="plot">
          <svg aria-hidden="true" width="100%" height="254" overflow="visible">
            <defs>
              <clipPath id="sweep">
                <rect x="-5" width={sweep + 6} height="230" />
              </clipPath>
            </defs>
            {Array.from({ length: 31 }, (_, i) => {
              const x = Math.round(inset + (i * span) / 30) + 0.5
              const major = i % (30 / ticks) === 0
              return (
                <g key={i}>
                  <path
                    d={`M${x} 3V222`}
                    stroke={major ? "var(--rule)" : "var(--grid)"}
                    strokeDasharray={major ? undefined : "1.5 5"}
                  />
                  <path
                    d={`M${x} ${major ? 216 : 220}V226`}
                    stroke="var(--muted)"
                    opacity={major ? 1 : 0.5}
                  />
                  {major && (
                    <text
                      x={Math.min(w, x)}
                      y="248"
                      textAnchor={i === 0 && !inset ? "start" : i === 30 ? "end" : "middle"}
                    >
                      {+(((cap / 1000) * i) / 30).toFixed(2)}
                      {i === 30 ? " ms" : ""}
                    </text>
                  )}
                </g>
              )
            })}
            {rows.map(({ css, y, value }) => {
              const x = inset + (value * span) / cap
              return (
                <g className={css} key={css}>
                  <path stroke="var(--rule)" d={`M0 ${y}H${w}`} />
                  {ready && (
                    <g clipPath="url(#sweep)">
                      <path
                        d={signal(x, y, w)}
                        stroke="currentColor"
                        fill="none"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                      <circle
                        cx={x}
                        cy={y - 40}
                        r="5"
                        stroke="var(--paper)"
                        strokeWidth="2"
                        fill="currentColor"
                      />
                      <path
                        d={`M${x} ${y - 32} V111`}
                        stroke="currentColor"
                        opacity=".65"
                        strokeDasharray="3 4"
                      />
                    </g>
                  )}
                </g>
              )
            })}
            {ready && sweep >= right && deltaX >= 3 && (
              <g className="caliper">
                <path d={`M${left} 106v10m0-5H${right}m0-5v10`} stroke="var(--muted)" />
                {deltaX > (Math.abs(gap) >= 1_000_000 ? 150 : 125) && (
                  <g transform={`translate(${(left + right) / 2} 111)`}>
                    <rect
                      x={Math.abs(gap) >= 1_000_000 ? -68 : -54}
                      y="-11"
                      width={Math.abs(gap) >= 1_000_000 ? 136 : 108}
                      height="22"
                      fill="var(--paper)"
                    />
                    <text textAnchor="middle" y="5">
                      Δ {time(Math.abs(gap))} ms
                    </text>
                  </g>
                )}
              </g>
            )}
            {!done && <path d={`M${sweep} 3V221`} stroke="var(--text)" opacity=".7" />}
          </svg>
        </div>
      </div>
      <div className="scrub" aria-hidden={!ready}>
        {!done && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              fraction.current = 1
              setPos(1)
              setPaused(true)
            }}
          >
            Finish
          </button>
        )}
        <label>
          <span className="sr-only">Scrub replay</span>
          <input
            type="range"
            aria-valuetext={time(Math.round(cap * pos)) + " milliseconds"}
            min="0"
            max="1000"
            step="1"
            value={Math.round(pos * 1000)}
            disabled={!ready}
            onChange={(e) => {
              fraction.current = Number(e.target.value) / 1000
              setPos(fraction.current)
              setPaused(true)
            }}
          />
          <span style={{ width: pos * 100 + "%" }} />
        </label>
      </div>
    </section>
  )
}
