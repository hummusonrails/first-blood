import type { Address, TransactionReceipt } from "viem"
import { keyHash, requireThat, type Call } from "./network.ts"
import { plan, ticketCall, verifyTicket, type TicketStep, type Round } from "../shared/tickets.ts"
export {
  plan,
  readRound,
  dateOf,
  testLimit,
  type TicketStep,
  type Round,
} from "../shared/tickets.ts"

type Submit = (step: TicketStep, call: Call) => Promise<TransactionReceipt>
export async function buyOne(
  initial: Round,
  buyer: Address,
  max: bigint,
  key: string,
  refresh: () => Promise<Round>,
  submit: Submit,
) {
  const digest = keyHash(key)
  let current = initial
  const { approve, deposit } = plan(current, max)
  if (approve) {
    await submit("approve", ticketCall("approve", initial, approve, digest))
    current = await refresh()
    const next = plan(current, max, initial)
    requireThat(
      next.approve === 0n && next.deposit === deposit,
      "Allowance or deposit changed. Check balances.",
    )
  }
  if (deposit) {
    await submit("deposit", ticketCall("deposit", initial, deposit, digest))
  }
  current = await refresh()
  requireThat(plan(current, max, initial).deposit === 0n, "Deposit not reflected in Tickets yet.")
  const receipt = await submit("purchase", ticketCall("purchase", initial, 1n, digest))
  return verifyTicket(receipt, buyer, initial, digest)
}
