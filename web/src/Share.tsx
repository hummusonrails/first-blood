import { useRef, useState } from "react"
import { Check, Copy, Link2, X } from "lucide-react"
import { pulseLink, type LinkSource } from "../../shared/links.ts"
import type { Race } from "../../shared/race.ts"
import { numberOf } from "./Monitor.tsx"

export function Share({ race, source }: { race?: Race; source: LinkSource }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready")
  const [link, setLink] = useState({ url: "", label: "", source })
  function show() {
    if (!race) return
    setLink({ url: pulseLink(race, source), label: numberOf(race.seq), source })
    setStatus("ready")
    dialog.current?.showModal()
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      setStatus("copied")
    } catch {
      input.current?.focus()
      input.current?.select()
      setStatus("manual")
    }
  }

  return (
    <>
      <button
        type="button"
        className="text-button"
        aria-label="Share pulse"
        disabled={!race}
        aria-haspopup="dialog"
        onClick={show}
      >
        <Link2 />
        <span>
          Share<span className="wide-label"> pulse</span>
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="share-title"
        onClick={(e) => {
          if (e.currentTarget === e.target) dialog.current?.close()
        }}
      >
        <article>
          <div className="history-head">
            <h2 id="share-title">Share {link.label}</h2>
            <button className="icon" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          <p>
            {link.source === "builtin"
              ? "This link opens the selected sample pulse on GitHub Pages. Its timings are illustrative."
              : "The link includes this pulse’s timings, transaction hash, block, emitter and ID. Anyone with the link can read these fields. A real transaction identifies its sender. The times are unverified."}
          </p>
          <input
            ref={input}
            type="text"
            className="share-url"
            readOnly
            spellCheck={false}
            aria-label="Replay link"
            value={link.url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="share-copy">
            <button className="outline" type="button" onClick={copy}>
              {status === "copied" ? <Check /> : <Copy />} Copy link
            </button>
            <span role="status">
              {status === "copied"
                ? "Copied"
                : status === "manual"
                  ? "Copy the selected link manually."
                  : ""}
            </span>
          </div>
        </article>
      </dialog>
    </>
  )
}
