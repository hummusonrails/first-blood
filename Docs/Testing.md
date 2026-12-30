# Testing First Blood

Follow [the build guide](Getting-started.md#build-the-demo), then install [Foundry](https://getfoundry.sh/) for Forge and Anvil. The default test suite needs no wallet, Fast Feed ticket or hosted RPC.

## Run the checks

```sh
pnpm check
pnpm exec playwright-core install --only-shell chromium
pnpm test:ui
```

On a fresh Linux installation the Playwright command may also need `--with-deps` for system libraries.

| Command | Covers |
| :--- | :--- |
| `pnpm build` | Compiles Blood to Wasm, bundles the site and creates the standalone collector and SHA-256 checksum. |
| `pnpm typecheck` | TypeScript, including shared protocol types and tests. |
| `pnpm blood lint` and `pnpm blood test` | Native checks for both protocols, rejection and elapsed time. |
| `pnpm contracts test` | Fuzzes event signature, topics, data and emitter. Checks rejection of ETH. |
| `pnpm test` | Wasm ABI, frame matching, captures, percentile math, ticket logic and local integration. Build both the site and the contract first. |
| `pnpm test:local` | Starts a temporary Anvil, uses real signed local calls and a real log subscription, and sends deterministic messages through a simulated Fast Feed socket. |
| `pnpm test:ui` | Runs the wallet flow against Anvil, then checks the project subpath, replay links, clipboard fallback, benchmark, export/import, errors, themes, loading, reduced motion, long values, CLI controls and responsive geometry in Chromium. |
| `pnpm bench` | Runs all three warmed parser workloads in Node. |

The [CLI integration test](../test/anvil.test.ts) and [wallet test](../test/wallet.browser.ts) use temporary accounts funded only inside Anvil. The browser test checks the collector checksum, injects a wallet and installs [TEST and Tickets fixtures](../contracts/test/WalletFixtures.sol) on that chain. It exercises switching networks, pairing, deployment, a ticket already in use, changed quotes, partial credit, one purchase and rejected signatures.

The browser opens the monitor before activation, reloads to check the ticket against two different key hashes, then stays open through a simulated round change. Fast Feed initially returns HTTP 401. The test waits through a real 30-second retry and checks that sending becomes available without another wallet request. The synthetic Fast Feed and local RPC deliver both notifications before the wallet returns its hash. The test verifies matching, replay, export and account changes. These tests cannot establish live Fast Feed access or a real-world latency gap.

## Optional public RPC check

After building, run the following to add a **read-only** test to the Node suite.

```sh
pnpm test test/sepolia.smoke.ts
```

It checks the public Sepolia chain, ticket and token reads at a block, then uses `eth_call` to simulate both the local Solidity build and the wallet’s pinned deployment bytecode. It checks each returned runtime, ignores `.env`, uses the zero address, signs nothing and spends no TEST. The public endpoint may rate-limit requests. This check stays out of the default suite.

## Reproduce an observation

Record the build revision, operating system, browser or Node version, provider region, time window and match rate. Use the same machine and payloads for CPU comparisons. Keep each new measurement session separate from the sample dataset. Include the missed count beside any exported statistics. Read the [measurement details](Architecture.md) before interpreting a p95.

To refresh the [gallery](Gallery.md) and static link preview from a local build, run `pnpm test:ui --gallery` and rebuild the site. Use `pnpm test:ui --inspect` for layout measurements and additional screenshots under `.cache/`.

## Publish a checked build

GitHub Pages serves the root of the `gh-pages` branch. A push to `main` by itself leaves the site unchanged. To prepare a release from a clean, committed `main` with the prerequisites above, use your own authenticated GitHub CLI account and matching Git author identity.

```sh
git fetch origin
pnpm install --frozen-lockfile
pnpm pages:prepare
git show --stat gh-pages
git ls-tree -r --name-only gh-pages
```

The [release script](../scripts/pages.sh) builds a separate index with an explicit list of static assets. It creates a local commit on `gh-pages` only when that content changes. Review the author and files, then push both branches without force.

```sh
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin main gh-pages
```

For a new fork, update `SITE` in [shared/links.ts](../shared/links.ts) and the project links to match your deployment before building. Select **Deploy from a branch** in GitHub Pages settings, using `gh-pages` and `/ (root)`.

After deployment, run a sample pulse, check the benchmark and open `#live`. Download both collector files to an empty folder and [verify the checksum](Getting-started.md#start-the-collector). Confirm the local page opens and pairs automatically. Check the terminal hash stays the same and the pairing code changes on restart. No feed, wallet or provider credentials belong in a Pages deployment.
