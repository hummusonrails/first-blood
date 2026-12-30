import type { Race } from "./race.ts"
import type { Address, Hex } from "viem"

export type Session = {
  ready: boolean
  busy: boolean
  status: string
  races: Race[]
  missed: number
  remaining: number
  feeLimit: string
  latestTx?: string
}

export const WALLET_URL = "http://127.0.0.1:4174/"
export const WALLET_FEE = "0.0001"
export type WalletSession = Session & {
  protocol: 1
  digest: Hex
  contract?: Address
  access: "checking" | "missing" | "occupied" | "active"
  // Older protocol 1 collectors retry on their own and omit this field.
  connection?: { attempt: number; retryAt?: number; canRetry: boolean }
}
export type WalletCommand =
  | { action: "status" }
  | { action: "attach"; contract: Address }
  | { action: "retry"; contract: Address }
  | { action: "arm"; contract: Address; id: Hex }
  | { action: "cancel"; id: Hex }
  | { action: "confirm"; id: Hex; tx: Hex; owner: Address }
