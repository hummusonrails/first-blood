# How First Blood measures a pulse

Arbitrum Fast Feed and standard RPC deliver the event. The same [Blood WebAssembly module](../engine/main.blood) matches it on both paths. The chart compares arrival times in milliseconds. A separate benchmark compares Blood and TypeScript processing times in microseconds per frame.

A [Solidity call](../contracts/src/Pulse.sol) emits `Pulse(bytes32 indexed id)`. The contract has no storage, privileged methods or token transfers. The offchain collector knows the signed transaction hash and the random ID before submission. That lets it recognize the same event on two sockets even if a notification beats the HTTP response.

## Where the clock starts

1. The [collector](../server/collector.ts) checks the HTTP chain and deployed runtime, simulates the call, sets a fee ceiling and signs locally. The standard WebSocket has already confirmed the chain and subscribed to logs by address and event signature. The authenticated Fast Feed connection streams all transactions.
2. The [measurement](../server/measurement.ts) arms its matcher and takes `t0` from `process.hrtime.bigint()` just before broadcast. Both [WebSocket callbacks](../server/feeds.ts) sample that same monotonic clock at entry, before application parsing. Socket buffering, TLS, WebSocket framing, dispatch and event loop contention can all affect the times.
3. The first matching frame for each path supplies a relative time. Blood computes `floor((arrivalNs − t0) / 1000)` in microseconds. A later receipt supplies the successful transaction, block and log checks. Waiting for it delays display without moving either arrival.
4. A complete pair requires a successful receipt with the same transaction hash, emitter, signature and indexed ID. The RPC log's block hash must equal the receipt's block hash. A disconnect, removed log or 20-second timeout invalidates the in-flight observation. A matching later removal on the active subscription also drops a displayed pair. There is no historical backfill.

A partial [Fast Feed receipt](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed) can arrive as soon as the sequencer executes the transaction. Standard log delivery depends on the RPC node's block processing and provider queues. Either path can win. A matching L2 receipt still leaves reorg risk. This measures observed notification latency at one collector, with no claim of finality.

## Read the chart

The x axis measures milliseconds from broadcast. Each peak marks one arrival. The pulse shape and height carry no timing information. Slowing playback stretches the animation while preserving the numbers.

For [sample pulses](../shared/race.ts), the browser builds a simulated Fast Feed receipt and RPC notification and passes both through Blood with preset arrival times. For imported captures, it reconstructs the messages using the supplied event fields and times. Neither replay opens a live feed.

The [statistics](../shared/race.ts) use the signed difference `rpcUs − fastUs`. A positive value favors Fast Feed. A negative value favors RPC. A zero is a tie. Sort the signed gaps and take the element at one-based rank `ceil(p × n)` for both the median and p95. With eight observations, p95 selects the largest gap. Report the sample count, number of missed pairs, provider, collector location and measurement window when sharing results. The live session holds up to 100 pairs and reports incomplete sends separately. Excluding incomplete pairs can bias the distribution.

## What Blood does

The [Blood engine](../engine/main.blood) exports `observe` from one `wasm32-unknown-unknown` module. It has no host imports. The [host adapter](../shared/blood.ts) allocates a reusable 2 MiB frame buffer and a smaller target area. It copies each frame into linear memory, caches the most recent target and refreshes its typed array after memory growth.

For each candidate, the parser checks the following fields.

| Path | Required match |
| :--- | :--- |
| Fast Feed | v1 transaction or v2 `kind = Transaction`, `transaction.tx_hash`, successful partial receipt and matching log |
| Standard RPC | `eth_subscription`, active subscription ID, transaction hash and matching log. A removal returns −2. |
| Both | Emitter address, exactly two topics containing the signature and indexed ID, and empty data |

The first pass scans raw bytes for a plausible hash. A miss can return −1 before JSON work. A backslash triggers parsing to handle escaped strings. A hit only admits the frame to `std.json.Cursor`. A hash in another field cannot by itself qualify a message. The host decodes accepted frames again for metadata. That second decode sits outside the parser microbenchmark.

### Separate CPU time from delivery time

In **How fast is Blood?**, choose 2/2, 2/32 or 2/512 matches. The [benchmark](../shared/benchmark.ts) passes the same encoded fixtures to Blood, a TypeScript UTF-8 decode with `JSON.parse`, and a TypeScript decode with a case-insensitive hash guard before parsing. All three see two matches, one per protocol. Extra frames are unrelated synthetic Fast Feed transactions.

Each implementation checks each fixture before timing. Warm-up and calibration choose one iteration count for the three paths. The harness rotates their order over nine batches, verifies the checksum of each run and takes the median microseconds per frame. It includes the Wasm copy and JavaScript decoding. It excludes fixture construction, networking, rendering, receipts and compiler startup.

With a low hit rate, skipping most parses can save CPU. Guarded JavaScript can do that too. With a high hit rate the scan and Wasm crossing can cost more than native `JSON.parse`. Any reduction in callback backlog could affect subsequent arrivals. The chart alone cannot attribute a lead to the language.

## What a capture contains

`first-blood/v1` is JSON with `chainId` 421614, a `source` of `sample` or `sepolia` and 1–100 complete races in increasing sequence order. Input files are limited to 1,000,000 bytes.

| Fields | Meaning |
| :--- | :--- |
| `seq`, `version` | Session sequence number and Fast Feed wire version |
| `fast`, `rpc` | Integer microseconds from the same broadcast origin, in the range 0–20,000,000 |
| `tx`, `contract`, `id`, `block` | Public transaction hash, emitter, indexed ID and L2 block number. Samples use synthetic identifiers and block zero. |

The importer checks format, bounds, hex widths, uniqueness and ordering. It rebuilds minimal wire messages and runs them through the same Blood matcher. Anyone can edit a file. Replaying it cannot authenticate its timestamps or prove a transaction occurred. See [privacy](Privacy.md) before sharing.
