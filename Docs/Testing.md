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
| `pnpm build` | Compiles Blood to Wasm and bundles the static site. |
| `pnpm typecheck` | TypeScript, including shared protocol types and tests. |
| `pnpm blood lint` and `pnpm blood test` | Native checks for both protocols, rejection and elapsed time. |
| `pnpm contracts test` | Fuzzes event signature, topics, data and emitter. Checks rejection of ETH. |
| `pnpm test` | Wasm ABI, frame matching, captures, percentile math, ticket logic and local integration. Build both the site and the contract first. |
| `pnpm test:local` | Starts a temporary Anvil, uses real signed local calls and a real log subscription, and sends deterministic messages through a simulated Fast Feed socket. |
| `pnpm test:ui` | Loads the build at a project subpath in Chromium, checks browser controls, replay links, clipboard fallback, benchmark, export/import, errors, themes, loading, reduced motion, long values, mock live mode and responsive geometry. |
| `pnpm bench` | Runs all three warmed parser workloads in Node. |

The integration test uses a temporary account funded only inside Anvil. Its synthetic Fast Feed also tests a message arriving before the HTTP submission response. It cannot demonstrate live Fast Feed authentication or a real-world latency gap.

## Optional public RPC check

After building, run the following to add a **read-only** test to the Node suite.

```sh
pnpm test test/sepolia.smoke.ts
```

It checks the public Sepolia chain, ticket and token reads at a block, then uses `eth_call` to simulate creating the emitter and compares the returned runtime. It ignores `.env`, uses the zero address, signs nothing and does not purchase a ticket. The public endpoint may rate-limit requests. This check stays out of the default suite.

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

For a new fork, select **Deploy from a branch** in GitHub Pages settings, using `gh-pages` and `/ (root)`. After deployment, open the project URL, run a pulse and check the benchmark. No feed, wallet or provider credentials belong in a Pages deployment.
