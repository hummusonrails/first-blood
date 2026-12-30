import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { toEventSelector, type Hex, type TransactionReceipt } from "viem"
import { CHAIN_ID, FRAME_LIMIT, TOPIC, loadBlood } from "../shared/blood.ts"
import { pulseLink, readLink, SITE } from "../shared/links.ts"
import { corpus, reference, FRAME_COUNTS } from "../shared/benchmark.ts"
import {
  example,
  envelopes,
  exportRaces,
  readCapture,
  replay,
  stats,
  type Race,
} from "../shared/race.ts"
import { observePair, watchWallet, type Identity } from "../server/measurement.ts"

const bytes = await readFile(".cache/pulse.wasm")
const blood = await loadBlood(bytes)
const sample = example(blood, 8)
const { target, fast, rpc } = envelopes(sample)
const key = target as Identity
const encode = (value: unknown) => Buffer.from(JSON.stringify(value))
const blockHash: Hex = ("0x" + "ef".repeat(32)) as Hex
const log = { ...rpc.params.result, blockHash }
const notification = (changes = {}) =>
  encode({ ...rpc, params: { ...rpc.params, result: { ...log, ...changes } } })
const receipt = {
  status: "success",
  transactionHash: key.tx,
  blockHash,
  blockNumber: 17n,
  logs: [log],
} as unknown as TransactionReceipt

test("Blood Wasm has no host imports and uses the deployed event selector", () => {
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), [])
  assert.equal(TOPIC, toEventSelector("Pulse(bytes32)"))
})

test("both feed versions, subscription, case and microsecond precision", () => {
  const inspect = blood(key)
  const start = 123456789012345678n
  const seen = start + 34567n
  const tx = { ...fast.transaction, tx_hash: target.tx.toUpperCase() }
  for (const version of [1, 2]) {
    assert.equal(inspect(encode({ ...fast, version, transaction: tx }), "fast", start, seen), 34)
  }
  assert.equal(inspect(notification(), "rpc", start, seen), 34)
  assert.equal(inspect(notification({ removed: true }), "rpc", start, seen), -2)
  assert.equal(inspect(notification(), "rpc", seen, start), -1)
  assert.equal(inspect(notification(), "rpc", start, start), 0)
  assert.equal(inspect(encode(fast), "rpc", start, seen), -1)
  assert.equal(inspect(notification(), "fast", start, seen), -1)
  assert.equal(
    inspect(encode({ ...rpc, params: { ...rpc.params, subscription: "old" } }), "rpc", start, seen),
    -1,
  )
  assert.equal(
    inspect(
      Buffer.from(JSON.stringify(fast).replace(target.tx, "\\u0030" + target.tx.slice(1))),
      "fast",
      start,
      seen,
    ),
    34,
  )
})

test("a hash elsewhere in the frame cannot admit an unrelated event", () => {
  const inspect = blood(key)
  for (const update of [
    { data: "0x01" },
    { address: "0xdead" },
    { topics: [TOPIC] },
    { topics: [TOPIC, key.id, key.id] },
    { topics: [key.id, TOPIC] },
    { transactionHash: "0x00", other: key.tx },
    { topics: [TOPIC, "0x00"] },
  ])
    assert.equal(inspect(notification(update), "rpc", 0n, 0n), -1)
  for (const value of [
    { ...fast, kind: "PGARoundEnd" },
    { ...fast, version: 3 },
    { ...fast, other: key.tx, transaction: { ...fast.transaction, tx_hash: "0xdead" } },
    {
      ...fast,
      transaction: { ...fast.transaction, receipt: { ...fast.transaction.receipt, status: 0 } },
    },
    { ...fast, transaction: { ...fast.transaction, receipt: { status: 1, logs: [] } } },
  ])
    assert.equal(inspect(encode(value), "fast", 0n, 0n), -1)
  for (const frame of [
    Buffer.alloc(0),
    Buffer.alloc(FRAME_LIMIT + 1),
    Buffer.from(JSON.stringify(fast) + "{}"),
    encode(fast).subarray(0, -1),
  ]) {
    assert.equal(inspect(frame, "fast", 0n, 0n), -1)
  }
  assert.equal(inspect(encode(fast), "fast", 1n, 2001n), 2)
})

test("interleaved targets share memory safely and the benchmark paths agree per frame", () => {
  for (const size of FRAME_COUNTS) {
    const { target, frames } = corpus(size)
    assert.equal(frames.length, size)
    const inspect = blood(target)
    const baseline = reference(target),
      guarded = reference(target, true)
    const previous = blood(key)
    let matched = 0
    for (const [frame, lane] of frames) {
      assert.equal(previous(encode(fast), "fast", 1n, 2001n), 2)
      const actual = inspect(frame, lane, 1000n, 11000n)
      assert.equal(actual, baseline(frame, lane, 1000n, 11000n))
      assert.equal(actual, guarded(frame, lane, 1000n, 11000n))
      if (actual >= 0) matched++
    }
    assert.equal(matched, 2)
  }
})

test("signed nearest-rank gaps include RPC wins, ties and empty sessions", () => {
  assert.deepEqual(stats([]), { fastWins: 0, rpcWins: 0, ties: 0, median: null, p95: null })
  const pairs = [-700, 0, 150, 350].map((n) => ({ ...sample, fast: 1000, rpc: 1000 + n }))
  assert.deepEqual(stats(pairs), { fastWins: 2, rpcWins: 1, ties: 1, median: 0, p95: 350 })
})

test("capture round trips only allowlisted public fields and rejects implausible values", () => {
  const item = { ...sample, block: 15, private: "discard" }
  const json = exportRaces([item], "sepolia")
  assert.ok(!json.includes("discard"))
  assert.deepEqual(readCapture(blood, json), {
    source: "sepolia",
    races: [{ ...sample, block: 15 }],
  })
  assert.deepEqual(replay(blood, sample), sample)
  assert.equal(readCapture(blood, exportRaces([sample], "sample")).source, "sample")
  const data = JSON.parse(json)
  for (const update of [
    { source: "live" },
    { chainId: 42161 },
    { format: "other" },
    { races: [] },
    { races: [item, { ...item, seq: 9 }] },
    { races: Array(101).fill(item) },
    ...[
      { seq: 0 },
      { rpc: -1 },
      { rpc: null },
      { fast: 20_000_001 },
      { fast: 0.1 },
      { tx: "0x" },
      { id: 1 },
      { version: 3 },
      { contract: "bad" },
      { block: 0 },
    ].map((change) => ({ races: [{ ...item, ...change }] })),
  ])
    assert.throws(() => readCapture(blood, JSON.stringify({ ...data, ...update })), /capture/)
  assert.throws(() => readCapture(blood, "["), /capture/)
  assert.throws(() => readCapture(blood, " ".repeat(1_000_001)), /capture/)
  assert.equal(data.chainId, CHAIN_ID)
})

test("take first matching arrival in each lane, independent of receipt order", async () => {
  for (const order of ["receipt first", "receipt last"]) {
    const pair = observePair(blood, key, 2, 1000n)
    if (order === "receipt first") pair.confirm(receipt)
    pair.frame("rpc", notification({ address: "0x0000" }), 2000n)
    pair.frame("rpc", notification(), 3000n)
    pair.frame("rpc", notification(), 5000n)
    pair.frame("fast", encode(fast), 9000n)
    pair.frame("fast", encode(fast), 10000n)
    if (order === "receipt last") pair.confirm(receipt)
    assert.deepEqual(await pair.promise, {
      ...sample,
      seq: 2,
      fast: 8,
      rpc: 2,
      block: 17,
    } satisfies Race)
  }
})

test("wallet races retain early arrivals, ignore lookalikes and round trip through v2", async () => {
  for (const first of ["rpc", "fast"] as const) {
    const watch = watchWallet(blood, key.contract, key.subscription, key.id)
    watch.frame("rpc", notification({ transactionHash: key.id }), 1n)
    watch.frame(
      "fast",
      encode({ ...fast, transaction: { ...fast.transaction, tx_hash: key.id } }),
      2n,
    )
    const late = first === "rpc" ? "fast" : "rpc"
    const packets = { fast: encode(fast), rpc: notification() }
    watch.frame(first, packets[first], 50_000n)
    watch.frame(first, packets[first], 60_000n)
    if (first === "rpc") watch.frame(late, packets[late], 71_989n)
    const pair = watch.bind(key.tx, 1)
    pair.confirm(receipt)
    if (first === "fast") watch.frame(late, packets[late], 71_989n)
    const race = await pair.promise
    assert.equal(race[first], 0)
    assert.equal(race[late], 21)
    assert.equal(race.origin, "first")
    const link = new URL(pulseLink(race, "sepolia"))
    assert.deepEqual(readLink(blood, link.hash), {
      kind: "capture",
      capture: { races: [race], source: "sepolia" },
    })
    const data = JSON.parse(exportRaces([race], "sepolia"))
    assert.equal(data.format, "first-blood/v2")
    for (const update of [
      { source: "sample" },
      { format: "first-blood/v1" },
      { races: [{ ...race, fast: 1, rpc: 1 }] },
      { races: [{ ...race, origin: undefined }] },
    ])
      assert.throws(() => readCapture(blood, JSON.stringify({ ...data, ...update })), /capture/)
  }
})

test("early removals, disconnects and excess candidates fail closed", async () => {
  const open = () => watchWallet(blood, key.contract, key.subscription, key.id)
  const watch = open()
  watch.frame("rpc", notification(), 1n)
  watch.frame("rpc", notification({ removed: true }), 2n)
  await assert.rejects(watch.bind(key.tx, 1).promise, /removed/)
  const lost = open()
  lost.fail("disconnected")
  assert.throws(() => lost.bind(key.tx, 1), /disconnected/)
  const flood = open()
  for (let i = 0; i < 9; i++) flood.frame("fast", encode(fast), BigInt(i))
  assert.throws(() => flood.bind(key.tx, 1), /Too many/)
})

test("removals, failed or unrelated receipts, block conflicts and timeouts invalidate pairs", async () => {
  const pair = observePair(blood, key, 1, 0n)
  pair.frame("rpc", notification(), 1000n)
  pair.frame("rpc", notification({ removed: true }), 2000n)
  await assert.rejects(pair.promise, /removed/)
  for (const update of [
    { status: "reverted" },
    { transactionHash: key.id },
    { logs: [] },
    { blockHash: key.id },
  ]) {
    const pair = observePair(blood, key, 1, 0n)
    pair.frame("fast", encode(fast), 2000n)
    pair.frame("rpc", notification(), 3000n)
    pair.confirm({ ...receipt, ...update } as TransactionReceipt)
    await assert.rejects(pair.promise, /different blocks|did not confirm/)
  }
  const late = observePair(blood, key, 1, 0n, 5)
  late.frame("fast", encode(fast), 5000001n)
  await assert.rejects(late.promise, /timing window/)
  await assert.rejects(observePair(blood, key, 1, 0n, 5).promise, /Timed out/)
})
test("one-pulse URLs strip credentials, bound input and keep sample links short", () => {
  assert.equal(pulseLink(sample, "builtin"), SITE + "#sample=8")
  assert.deepEqual(readLink(blood, "#sample=8"), { kind: "builtin", seq: 8 })
  assert.equal(readLink(blood, "#tech"), undefined)
  for (const source of ["sepolia", "sample"] as const) {
    const race = { ...sample, block: source === "sepolia" ? 1 : 0 }
    const extra = { ...race, secret: "do not copy", url: "wss://example.invalid" }
    const link = new URL(pulseLink(extra, source))
    assert.equal(link.search, "")
    assert.equal(link.origin + link.pathname, SITE)
    assert.ok(link.hash.length <= 1024)
    const data = Buffer.from(link.hash.slice(7), "base64url").toString()
    assert.equal(data, exportRaces([race], source))
    assert.deepEqual(readLink(blood, link.hash), {
      kind: "capture",
      capture: { races: [race], source },
    })
  }
  const batch = exportRaces([example(blood, 1), sample], "sample")
  for (const hash of [
    "#sample=-3",
    "#sample=0",
    "#sample=1e6",
    "#sample=1000000",
    "#pulse=",
    "#pulse=not_a_capture",
    "#pulse=" + "A".repeat(2000),
    "#pulse=" + Buffer.from(batch).toString("base64url"),
  ]) {
    assert.throws(() => readLink(blood, hash))
  }
})
