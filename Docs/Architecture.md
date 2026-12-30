# How First Blood measures a pulse

Arbitrum Fast Feed and standard RPC deliver the event. The same [Blood WebAssembly module](../engine/main.blood) matches it on both paths. The chart compares arrival times in milliseconds. A separate benchmark compares Blood and TypeScript processing times in microseconds per frame.

A [Solidity call](../contracts/src/Pulse.sol) emits `Pulse(bytes32 indexed id)`. The contract has no storage, privileged methods or token transfers. Each call uses a fresh random ID. The local collector starts watching for that ID before submission.

## Wallet and CLI

The [browser app](../web/src/transactions.ts) uses viem with an injected wallet. A public client reads the chain, token, round and balances, simulates calls and estimates gas. The wallet confirms and submits each transaction. The [Node observer](../server/wallet.ts) authenticates the Fast Feed socket, subscribes to standard RPC and checks receipts. The portable [collector](../server/wallet-main.ts) includes a local copy of the frontend and can also pair with the public site.

The [CLI](../scripts/sepolia.ts) uses a separate disposable signer. Both paths use the same [ticket logic](../shared/tickets.ts) and [network checks](../shared/sepolia.ts). They verify Arbitrum Sepolia, allow for existing TEST deposits and allowances, recheck the quote and verify the purchase event against the buyer, round, price, one ticket and the feed key hash.

After a reload the browser checks recent `TicketsPurchased` events for the connected account and compares the public key hashes locally. It looks back up to 8,192 blocks from the quote. Missing or incomplete history can leave the key unverified. Only the collector can confirm that both sockets are live. Opening the monitor or retrying a connection never signs a transaction.

## Where the clock starts

The standard WebSocket verifies the chain and subscribes to logs by emitter and event signature. Fast Feed streams transactions over an authenticated WebSocket. Both [callbacks](../server/feeds.ts) sample the same monotonic clock, `process.hrtime.bigint()`, at entry, before application parsing. Socket buffering, TLS, framing, dispatch and event loop contention can all affect the times.

- **Browser wallet.** The wallet controls broadcast and can return the hash after both arrivals. The [observer](../server/measurement.ts) arms with the random ID first. It holds up to eight candidate frames with their original timestamps until the wallet reports the hash. Blood then checks the full transaction and event. The earliest valid arrival sets `t0`. The collector abandons a pending wallet request after three minutes.
- **CLI signer.** The [collector](../server/collector.ts) knows the signed transaction hash before submitting it. It arms the matcher with the hash and ID, then takes `t0` immediately before broadcast.

Blood computes `floor((arrivalNs − t0) / 1000)` in microseconds for each path. A complete pair requires a successful receipt with the same transaction hash, emitter, signature and indexed ID. The RPC log's block hash must equal the receipt's block hash. Waiting for a receipt delays display without moving either arrival. A disconnect, removed log or 20-second measurement timeout invalidates the observation. A matching later removal on the active subscription also drops a displayed pair. There is no historical backfill.

A partial [Fast Feed receipt](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed) can arrive as soon as the sequencer executes the transaction. Standard log delivery depends on the RPC node's block processing and provider queues. Either path can win. A matching L2 receipt still leaves reorg risk. This measures observed notification latency at one collector, with no claim of finality.

## Read the chart

The x axis measures milliseconds from the first arrival for wallet pulses and from broadcast for CLI pulses and samples. Compare the **gap** between peaks across modes. Wallet timings cannot tell you how long the first arrival took after broadcast. The pulse shape and height carry no timing information. Slowing playback stretches the animation while preserving the numbers.

For [sample pulses](../shared/race.ts), the browser builds a simulated Fast Feed receipt and RPC notification and passes both through Blood with preset arrival times. For imported captures, it reconstructs the messages using the supplied event fields and times. Neither replay opens a live feed.

The [statistics](../shared/race.ts) use the signed difference `rpcUs − fastUs`. A positive value favors Fast Feed. A negative value favors RPC. A zero is a tie. Sort the signed gaps and take the element at one-based rank `ceil(p × n)` for both the median and p95. With eight observations, p95 selects the largest gap. Report the sample count, number of missed pairs, provider, collector location and measurement window when sharing results. The live session holds up to 100 pairs and reports incomplete sends separately. Excluding incomplete pairs can bias the distribution.

## What Blood does

The [Blood engine](../engine/main.blood) exports `may_contain` for early ID checks and `observe` for full matching from one `wasm32-unknown-unknown` module. It has no host imports. The [host adapter](../shared/blood.ts) allocates a reusable 2 MiB frame buffer and a smaller target area. It copies each frame into linear memory, caches the most recent target and refreshes its typed array after memory growth.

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

Each JSON capture contains `chainId` 421614 and 1–100 complete races in increasing sequence order. Input files are limited to 1,000,000 bytes.

- `first-blood/v1` uses a `source` of `sample` or `sepolia`. The clock starts at broadcast.
- `first-blood/v2` uses `source: "sepolia"` and `origin: "first"` on each wallet race. At least one arrival in every pair must be zero.

| Fields | Meaning |
| :--- | :--- |
| `seq`, `version` | Session sequence number and Fast Feed wire version |
| `fast`, `rpc` | Integer microseconds from the common time origin, in the range 0–20,000,000 |
| `tx`, `contract`, `id`, `block` | Public transaction hash, emitter, indexed ID and L2 block number. Samples use synthetic identifiers and block zero. |

The importer checks format, bounds, hex widths, uniqueness and ordering. It rebuilds minimal wire messages and runs them through the same Blood matcher. Anyone can edit a file. Replaying it cannot authenticate its timestamps or prove a transaction occurred. See [privacy](Privacy.md) before sharing.
