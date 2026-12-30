# Getting started

[Open First Blood](https://hummusonrails.github.io/first-blood/) and choose **Run pulse**. Your browser simulates a Fast Feed receipt and a standard RPC log with preset arrival times. Blood runs as WebAssembly and matches the same event in both messages. Press **Pause** and drag the timeline between the peaks. History row **#005** illustrates an RPC win.

Open **How fast is Blood?** below the chart to time the Blood and TypeScript matchers on the same inputs. For live arrival times, [run the collector on Sepolia](#measure-a-live-pulse).

## Build the demo

Use [Node.js 24+](https://nodejs.org/), [pnpm 10.33.2](https://pnpm.io/installation), Bash, curl, tar and a WebAssembly linker. Install LLVM's `wasm-ld` or a current [Rust toolchain](https://rustup.rs/) that ships it. Use `BLOOD_WASM_LD` to point to a specific linker if needed.

```sh
git clone https://github.com/hummusonrails/first-blood.git
cd first-blood
pnpm install --frozen-lockfile
pnpm bootstrap
pnpm dev
```

Visit [127.0.0.1 on port 4173](http://127.0.0.1:4173/). This serves sample data. Stop it with Ctrl+C before starting the live collector on the same port. After changing source, rerun `pnpm dev` to rebuild. To serve an existing build use `pnpm preview`.

`pnpm bootstrap` downloads [Blood 0.0.27](https://github.com/anomalyco/blood/releases/tag/v0.0.27) into `.tools/blood/` and checks the archive digest. Supported hosts are macOS on Apple silicon and Linux on x86-64 or ARM64. On another platform, install that compiler and its standard library yourself and put `blood` on your path in place of the bootstrap step. The wrapper prefers the local toolchain.

## Measure a live pulse

The following steps run on **Arbitrum Sepolia, chain 421614**. You need [Foundry](https://getfoundry.sh/), a standard Arbitrum Sepolia WebSocket RPC supporting `eth_subscribe` logs, some Arbitrum Sepolia ETH for fees and TEST for Fast Feed access. If you already have an active ticket, you can supply its key and skip the purchase. Use a separate account with test funds only.

### 1. Check the network and create an account

```sh
pnpm contracts build
pnpm sepolia status
pnpm sepolia init
```

The status command reads the ticket price and round without a wallet. Initialization prints a disposable address and creates a private, Git-ignored `.env` with a signing key and a fresh feed key. It refuses to replace an existing file. Fund the printed address with testnet ETH and enough TEST to cover the price. Keep the file and its contents private.

Edit `.env` locally. Only `SEPOLIA_WSS_URL` needs a value for a fresh setup.

| Setting | Purpose |
| :--- | :--- |
| `SEPOLIA_WSS_URL` | Standard Arbitrum Sepolia provider URL beginning with `wss://`. The collector checks the chain. |
| `SEPOLIA_RPC_URL` | HTTPS endpoint for reads, simulation, submission and receipts. Defaults to Arbitrum's public Sepolia RPC. |
| `FIRST_BLOOD_PRIVATE_KEY` | Disposable test account for contract deployment, ticket purchase and pulses. |
| `FAST_FEED_KEY` | Raw private key string for the feed, separate from the account key. Preserve it through purchase and use. |
| `PULSE_ADDRESS` | Optional existing deployment. Takes precedence over the address the CLI records locally. |
| `MAX_TX_FEE_ETH` | Maximum gas cost **per transaction** in ETH. Default 0.0001. |
| `MAX_PULSES` | Maximum pulse submissions per collector session. Default 10, allowed range 1–100. Restarting resets the counter. |

Review `pnpm sepolia status` again after funding. It now includes wallet balances, deposited credit and the current round's purchases.

### 2. Deploy the emitter

Preview the gas estimate first.

```sh
pnpm sepolia deploy
```

To deploy the [emitter](../contracts/src/Pulse.sol), explicitly submit the transaction.

```sh
pnpm sepolia deploy --send
```

The CLI checks the receipt and deployed bytecode, then records the address in `.cache/emitter-421614.json`. Keep the same local build. The wrapper uses `solc` from your path when available and otherwise lets Foundry install the version in [foundry.toml](../contracts/foundry.toml). A different compiler can produce a different runtime. An existing deployment works when its runtime matches the local artifact byte for byte.

### 3. Buy a single round of access

[Arbitrum's ticket guide](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/use-fast-feed) lists both networks. Sepolia uses **TEST with six decimals** and ten-minute rounds. A ticket bought during round N activates at the beginning of N+1. The start of a buying round can be reserved for renewals. The CLI prints times in UTC.

```sh
pnpm sepolia ticket
```

Review the price, balance, allowance and required deposit. The example below sets a ceiling of **17 TEST**. Choose your own limit based on the current quote. Running it can submit up to three transactions, each with its own gas fee.

```sh
pnpm sepolia ticket --max-test 17 --send
```

The CLI uses your existing Tickets balance first, approves only the shortfall when needed, deposits that amount and requests one ticket. It checks the round, price and available capacity between steps. A purchase binds the hash of the raw feed key. The collector uses the original key during the authenticated WebSocket upgrade. There is no automatic renewal.

If a later step fails, an earlier approval or deposit can still have succeeded. Check the printed transaction hashes on [Sepolia Arbiscan](https://sepolia.arbiscan.io/) and rerun `pnpm sepolia status` before retrying. The next preview accounts for any unused credit. The CLI declines purchases in the last 20 seconds of the round.

### 4. Run the collector

Wait for the printed activation time. Close any other client using the same ticket. One ticket admits one connection.

```sh
pnpm live
```

Open the [local monitor](http://127.0.0.1:4173/). Wait for **Both feeds connected**. Each click on **Send pulse** authorizes one zero-value Solidity call with a fresh ID and a gas fee. Watch for both logs and the L2 receipt. A timeout can still mean the transaction landed. Check **Last transaction** before sending again.

To share one replay, select a history row and choose **Share pulse**. Check the disclosure before copying the link. The recipient can see the transaction and look up the sending account. The public replay never needs the signer or ticket.

**Export JSON before stopping the collector.** Sessions live in memory. Choose **Open capture…** on the [public page](https://hummusonrails.github.io/first-blood/) to replay the file locally. Check the [privacy notes](Privacy.md) before sharing it. Stop the collector with Ctrl+C when finished.

## Troubleshooting

| Symptom | What to check |
| :--- | :--- |
| Missing `wasm-ld` | Verify `BLOOD_WASM_LD` or the linker shipped with your Rust installation. |
| RPC refused the subscription | Use a standard Sepolia WebSocket endpoint with log subscriptions enabled. |
| Fast Feed rejected access | Check the UTC activation time, raw key, expiry and any other open connection. See the [connection protocol](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed). |
| Pulse is incomplete | Check the last transaction, RPC chain, feed connection and provider delays. Incomplete pairs stay out of latency estimates. |
| Emitter runtime mismatch | Verify `PULSE_ADDRESS`, the saved deployment and compiler version before considering a new deployment. |
| Fee ceiling reached | Review the estimate and available test funds. No submission occurs when the prepared maximum exceeds the configured limit. |

For details see [architecture](Architecture.md), [tests](Testing.md) and [support](../SUPPORT.md).
