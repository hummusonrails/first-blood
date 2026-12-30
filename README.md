<p align="center">
  <a href="https://hummusonrails.github.io/first-blood/"><img src=".github/banner.svg" width="100%" alt="First Blood. Blood matches one event on Arbitrum Sepolia across Fast Feed and standard RPC."></a>
</p>

<h1 align="center">First Blood</h1>

<p align="center"><strong>Arbitrum Fast Feed vs. standard RPC, powered by Blood.</strong><br>Which feed reports the Solidity event first? The same Blood WebAssembly module matches it on both.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-116551?style=flat-square" alt="MIT license"></a>
  <a href="https://blood-lang.org/"><img src="https://img.shields.io/badge/Blood-0.0.27-DC1F3A?style=flat-square" alt="Blood 0.0.27"></a>
  <a href="contracts/src/Pulse.sol"><img src="https://img.shields.io/badge/Solidity-0.8-333333?style=flat-square" alt="Solidity 0.8"></a>
  <a href="Docs/Getting-started.md"><img src="https://img.shields.io/badge/Arbitrum-Sepolia-213147?style=flat-square" alt="Arbitrum Sepolia"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-116551?style=flat-square" alt="Pull requests welcome"></a>
</p>

<p align="center">
  <a href="https://hummusonrails.github.io/first-blood/"><strong>Open the demo</strong></a> ·
  <a href="Docs/Gallery.md">Gallery</a> ·
  <a href="Docs/Getting-started.md">Guide</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="Docs/Architecture.md">Architecture</a> ·
  <a href="https://github.com/hummusonrails/first-blood/issues/new?template=problem.yml">Report a Bug</a>
</p>

<p align="center">
  <a href="Docs/Images/phone.png"><img src="Docs/Images/phone.png" width="19%" alt="Light theme on a phone with the two arrivals marked on a shared timeline"></a>
  <a href="Docs/Images/monitor.png"><img src="Docs/Images/monitor.png" width="78%" alt="Dark theme on desktop with a red Fast Feed trace and an ivory standard RPC trace"></a>
</p>

<p align="center"><sub>In sample mode, your browser runs Blood on simulated messages with preset arrival times. No wallet required.</sub></p>

## What You Can Do

- **Replay a pulse.** Press **Run pulse**, pause between peaks and scrub the timeline. Open [sample #005](https://hummusonrails.github.io/first-blood/#sample=5) to see standard RPC arrive first.
- **Inspect the gap.** The chart shows the difference in arrival times in milliseconds. Positive gaps mean Fast Feed arrived first. See the win counts, median and p95 for completed pairs.
- **Benchmark Blood.** Expand **How fast is Blood?** under the chart. Compare the [Blood matcher](engine/main.blood) with two TypeScript implementations on identical synthetic messages. The benchmark measures processing time in microseconds per frame and excludes network I/O.
- **Bring your own timings.** Run the collector locally and choose **Share pulse** for a one-event replay link. For a full session, export JSON and open it on GitHub Pages. The file stays in your browser.

## Quick Start

[Open First Blood](https://hummusonrails.github.io/first-blood/) for the replay and benchmark. To build them locally, install [Node.js 24 or newer](https://nodejs.org/), [pnpm](https://pnpm.io/installation) and a WebAssembly linker.

```sh
git clone https://github.com/hummusonrails/first-blood.git
cd first-blood
pnpm install --frozen-lockfile
pnpm bootstrap
pnpm dev
```

Open [the local monitor](http://127.0.0.1:4173/). Run `pnpm bench` in a second terminal for the same three workloads in Node.

<details>
<summary>Compiler and platform notes</summary>

The bootstrap script checks the release archive against a pinned SHA-256 digest before unpacking Blood 0.0.27 into `.tools/`. It supports Apple silicon and Linux on x86-64 or ARM64. Install `wasm-ld` from LLVM or use the linker bundled with a [Rust toolchain](https://rustup.rs/). See the [build guide](Docs/Getting-started.md#build-the-demo) for overrides. [Foundry](https://getfoundry.sh/) is required for Solidity, the collector and integration tests.

</details>

## Run on Arbitrum Sepolia

The [Solidity contract](contracts/src/Pulse.sol) emits a `Pulse` event with an indexed ID. Arbitrum’s sequencer can publish a partial receipt through [Fast Feed](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/fast-feed) before the standard RPC provider delivers the corresponding log. Either feed can arrive first.

The [local collector](server/feeds.ts) timestamps both WebSocket callbacks on one monotonic clock before parsing. Blood runs offchain, matches the transaction hash and event on each feed, and computes elapsed time from broadcast. The [browser replay](shared/race.ts) reconstructs both messages and runs the same matcher using the saved times.

Follow the [Sepolia guide](Docs/Getting-started.md#measure-a-live-pulse) to configure a disposable signer, a WebSocket provider and one round of Fast Feed access. TEST buys the ticket. Arbitrum Sepolia ETH pays gas. The public page contains no signing endpoint.

## Contributing

Read the [contribution guide](CONTRIBUTING.md), [testing notes](Docs/Testing.md) and [code of conduct](CODE_OF_CONDUCT.md). For help, see [support](SUPPORT.md). For sensitive findings, use [private reporting](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Ben Greenberg. See [third-party notices](THIRD_PARTY_NOTICES.md) for fonts, artwork and bundled software.
