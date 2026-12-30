import { ArrowUpRight, Download, Play } from "lucide-react"
import { lead, stats, type Race } from "../../shared/race.ts"
import { numberOf, time, winner } from "./Monitor.tsx"
import { Share } from "./Share.tsx"

function signed(n: number | null, unit = " ms") {
  if (n === null) return "—"
  return (n < 0 ? "−" : n > 0 ? "+" : "") + time(Math.abs(n)) + unit
}
type Props = {
  empty?: string
  races: Race[]
  selected?: Race
  onSelect: (r: Race) => void
  onExport: () => void
  enabled: boolean
  onchain: boolean
  builtin: boolean
}

export function History({
  empty,
  races,
  selected,
  onSelect,
  onExport,
  enabled,
  onchain,
  builtin,
}: Props) {
  const result = stats(races)
  return (
    <section className="history" aria-labelledby="history-title">
      <div className="history-head">
        <h2 id="history-title">Pulse history</h2>
        <div className="history-actions">
          <Share
            race={enabled ? selected : undefined}
            source={builtin ? "builtin" : onchain ? "sepolia" : "sample"}
          />
          <button
            aria-label="Export JSON"
            className="text-button"
            type="button"
            onClick={onExport}
            disabled={races.length === 0}
          >
            <Download />
            <span>
              Export<span className="wide-label"> JSON</span>
            </span>
          </button>
        </div>
      </div>
      <dl className="stats">
        <div>
          <dt>Fast Feed first</dt>
          <dd>{races.length ? result.fastWins + " / " + races.length : "—"}</dd>
        </div>
        <div>
          <dt>RPC first</dt>
          <dd>{races.length ? result.rpcWins + " / " + races.length : "—"}</dd>
        </div>
        <div>
          <dt>Median gap</dt>
          <dd>{signed(result.median)}</dd>
        </div>
        <div>
          <dt>p95 gap</dt>
          <dd>{signed(result.p95)}</dd>
        </div>
      </dl>
      {races.length ? (
        <>
          <p className="hint">
            {builtin && "Sample arrival times. "}Gap = RPC − Fast Feed in milliseconds. Positive
            values favor Fast Feed.
            {result.ties > 0 ? ` ${result.ties} tied.` : ""}
          </p>
          <div className={onchain ? "table onchain" : "table"}>
            <div className="records">
              <div className="row headings" aria-hidden="true">
                <span>Pulse</span>
                <span>Fast Feed</span>
                <span>RPC</span>
                <span>Gap</span>
                <span>First</span>
              </div>
              {races
                .slice()
                .reverse()
                .map((r) => (
                  <div key={r.seq} className="line">
                    <button
                      type="button"
                      className="row"
                      aria-current={r.seq === selected?.seq ? "true" : undefined}
                      disabled={!enabled}
                      onClick={() => onSelect(r)}
                      aria-label={`Replay pulse ${r.seq}, Fast Feed ${time(r.fast)} milliseconds, RPC ${time(r.rpc)} milliseconds, ${winner(lead(r))}${lead(r) === 0 ? "" : " first"}`}
                    >
                      <span>
                        <Play />
                        {numberOf(r.seq)}
                      </span>
                      <span>
                        {time(r.fast)}
                        <em> ms</em>
                      </span>
                      <span>
                        {time(r.rpc)}
                        <em> ms</em>
                      </span>
                      <span>
                        {signed(lead(r), "")}
                        <em> ms</em>
                      </span>
                      <span className={lead(r) > 0 ? "fast" : ""}>{winner(lead(r))}</span>
                    </button>
                    {onchain && (
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={"https://sepolia.arbiscan.io/tx/" + r.tx}
                        aria-label={"View transaction for pulse " + r.seq + " on Arbiscan"}
                      >
                        <ArrowUpRight />
                      </a>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </>
      ) : (
        <p className="hint">
          {empty ?? "Completed pairs appear here once both feeds and the receipt agree."}
        </p>
      )}
    </section>
  )
}
