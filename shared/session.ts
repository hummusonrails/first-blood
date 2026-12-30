import type { Race } from "./race.ts"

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
