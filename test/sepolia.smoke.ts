// Explicit opt-in. The public RPC only sees reads and a simulated deployment.
// This test neither loads .env nor creates an account.
import assert from "node:assert/strict"
import { test } from "node:test"
import { formatUnits, zeroAddress } from "viem"
import { artifact, clientFor, RPC } from "../server/network.ts"
import { dateOf, readRound } from "../server/tickets.ts"

test("the public Arbitrum Sepolia RPC reports the ticket asset and simulates PulseEmitter", async () => {
  const client = clientFor(RPC)
  const state = await readRound(client, zeroAddress)
  assert.ok(state.end > state.now && state.round > 0n)
  assert.ok(state.capacity >= state.sold && state.price > 0n)
  console.log(
    "Round",
    state.round.toString(),
    "ends",
    dateOf(state.end),
    "·",
    formatUnits(state.price, 6),
    "TEST",
  )
  const { data, runtime } = artifact()
  const result = await client.call({ account: zeroAddress, data, value: 0n })
  assert.equal(result.data?.toLowerCase(), runtime.toLowerCase())
})
