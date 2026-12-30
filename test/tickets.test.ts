import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { parseEnv } from "node:util"
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  parseAbi,
  parseAbiParameters,
  parseEther,
  stringToHex,
  keccak256,
  zeroAddress,
  zeroHash,
  type TransactionReceipt,
} from "viem"
import {
  apiKey,
  endpoint,
  feeLimit,
  initEnv,
  keyHash,
  safeError,
  signer,
  TEST,
  TICKETS,
} from "../server/network.ts"
import { buyOne, plan, testLimit, type Round, type TicketStep } from "../server/tickets.ts"
import { ticketKey } from "../shared/tickets.ts"

const example: Round = {
  blockNumber: 200n,
  round: 41n,
  price: 17_000_000n,
  end: 600n,
  sold: 2n,
  capacity: 10n,
  reservedUntil: 100n,
  quota: 0n,
  alreadyBought: 0n,
  credit: 2_000_000n,
  wallet: 20_000_000n,
  allowance: 0n,
  eth: parseEther("0.01"),
  now: 201n,
}
const limit = testLimit("17")
const demoKey = "a".repeat(64)
test("key checks distinguish a different ticket from missing or partial history", () => {
  const digest = keyHash(demoKey)
  const logs = [{ round: 41n, apiKeyHash: digest, numTickets: 1n }]
  assert.equal(ticketKey(logs, 41n, 1n, digest), "match")
  assert.equal(ticketKey(logs, 41n, 1n, zeroHash), "different")
  assert.equal(ticketKey(logs, 41n, 2n, zeroHash), "unknown")
  assert.equal(ticketKey(logs, 42n, 1n, digest), "unknown")
  assert.equal(ticketKey(logs, 42n, 0n, digest), "none")
})
const abi = parseAbi([
  "function approve(address,uint256)",
  "function depositToken(uint256)",
  "function purchaseTickets(uint256,uint256,uint256,bytes32)",
  "event TicketsPurchased(address indexed buyer,uint256 indexed round,bytes32 indexed apiKeyHash,uint256 price,uint256 numTickets,uint256 numTicketsDesired)",
])
function purchased(count = 1n) {
  const topics = encodeEventTopics({
    abi,
    eventName: "TicketsPurchased",
    args: { buyer: zeroAddress, round: example.round, apiKeyHash: keyHash(demoKey) },
  })
  const data = encodeAbiParameters(parseAbiParameters("uint256,uint256,uint256"), [
    example.price,
    count,
    1n,
  ])
  return {
    transactionHash: zeroHash,
    logs: [{ address: TICKETS, topics, data }],
  } as unknown as TransactionReceipt
}

test("init writes fresh secrets with owner-only permissions, never overwrites", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "first-blood-test-"))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const path = join(dir, ".env")
  const address = initEnv(path)
  const values = parseEnv(await readFile(path, "utf8"))
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.equal(signer(values.FIRST_BLOOD_PRIVATE_KEY).address, address)
  assert.equal(apiKey(values.FAST_FEED_KEY).length, 64)
  assert.throws(() => initEnv(path), /already exists/)
  assert.equal(safeError(new Error("private"), "try again"), "try again")
})

test("price and fee ceilings reject missing, fractional base units and exponent inputs", () => {
  assert.equal(testLimit("0.000001"), 1n)
  assert.equal(feeLimit("0.0001"), 100000000000000n)
  for (const v of ["0", "-1", "1e8", "0.0000000000000000001", "unlimited", "1.", ""]) {
    assert.throws(() => testLimit(v))
    assert.throws(() => feeLimit(v))
  }
  assert.throws(() => testLimit(undefined))
  assert.throws(() => testLimit("17.0000001"))
  assert.throws(() => apiKey("0x" + demoKey))
  assert.throws(() => endpoint("ws://example.com", "wss:"))
  assert.equal(keyHash(demoKey), keccak256(stringToHex(demoKey)))
})

test("ticket plan covers only the shortfall and respects the renewal window", () => {
  assert.deepEqual(plan(example, limit), { deposit: 15_000_000n, approve: 15_000_000n })
  assert.deepEqual(plan({ ...example, allowance: 15_000_000n }, limit), {
    deposit: 15_000_000n,
    approve: 0n,
  })
  assert.deepEqual(plan({ ...example, credit: limit + 1n }, limit), { deposit: 0n, approve: 0n })
  assert.doesNotThrow(() => plan({ ...example, now: 90n, quota: 1n }, limit))
  for (const update of [
    { round: 42n },
    { price: limit + 1n },
    { now: 580n },
    { sold: 10n },
    { now: 90n },
    { alreadyBought: 1n },
    { wallet: 1n },
  ])
    assert.throws(() => plan({ ...example, ...update }, limit, example))
  assert.throws(() => plan(example, limit - 1n), /exceeds/)
})

test("one exact approval, deposit and purchase with verified ticket event", async () => {
  const state = { ...example }
  const steps: TicketStep[] = []
  const tx = await buyOne(
    example,
    zeroAddress,
    limit,
    demoKey,
    async () => state,
    async (step, call) => {
      steps.push(step)
      const { functionName, args } = decodeFunctionData({ abi, data: call.data })
      if (step === "approve") {
        assert.equal(call.to, TEST)
        assert.equal(functionName, "approve")
        assert.deepEqual(args, [TICKETS, 15_000_000n])
        state.allowance = 15_000_000n
      } else if (step === "deposit") {
        assert.equal(call.to, TICKETS)
        assert.equal(functionName, "depositToken")
        assert.deepEqual(args, [15_000_000n])
        state.credit = limit
      } else {
        assert.equal(call.to, TICKETS)
        assert.equal(functionName, "purchaseTickets")
        assert.deepEqual(args, [example.round, limit, 1n, keyHash(demoKey)])
      }
      return purchased()
    },
  )
  assert.equal(tx, zeroHash)
  assert.deepEqual(steps, ["approve", "deposit", "purchase"])
})

test("a changed round stops subsequent writes, paid credit skips wallet transfers", async () => {
  const steps: TicketStep[] = []
  await assert.rejects(
    buyOne(
      example,
      zeroAddress,
      limit,
      demoKey,
      async () => ({ ...example, round: 42n }),
      async (step) => {
        steps.push(step)
        return purchased()
      },
    ),
    /changed/,
  )
  assert.deepEqual(steps, ["approve"])
  const funded = { ...example, credit: limit }
  await assert.rejects(
    buyOne(
      funded,
      zeroAddress,
      limit,
      demoKey,
      async () => funded,
      async (step) => {
        assert.equal(step, "purchase")
        return purchased(0n)
      },
    ),
    /verify one ticket/,
  )
})
