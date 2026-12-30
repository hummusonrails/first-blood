import type { Blood } from "./blood.ts"
import { exportRaces, MAX_SEQUENCE, readCapture, type Race } from "./race.ts"

export const SITE = "https://hummusonrails.github.io/first-blood/"
export type LinkSource = "builtin" | "sample" | "sepolia"

// Built-in examples are deterministic. For any imported or live result, reuse
// the public export allowlist. Its hex strings, labels and numbers are ASCII.
export function pulseLink(race: Race, source: LinkSource) {
  if (source === "builtin") return SITE + "#sample=" + race.seq
  const data = btoa(exportRaces([race], source))
  return SITE + "#pulse=" + data.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
}

export function readLink(blood: Blood, hash: string) {
  if (hash.startsWith("#sample=")) {
    const seq = hash.slice(8)
    if (!/^[1-9]\d*$/.test(seq) || Number(seq) > MAX_SEQUENCE) throw new Error("Invalid sample")
    return { kind: "builtin" as const, seq: Number(seq) }
  }
  if (!hash.startsWith("#pulse=")) return
  if (hash.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(hash.slice(7))) throw new Error("Invalid link")
  const encoded = hash.slice(7).replaceAll("-", "+").replaceAll("_", "/")
  const capture = readCapture(blood, atob(encoded))
  if (capture.races.length !== 1) throw new Error("Expected one pulse")
  return { kind: "capture" as const, capture }
}
