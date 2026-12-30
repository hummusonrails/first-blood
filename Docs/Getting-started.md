# Getting started

[Open First Blood](https://hummusonrails.github.io/first-blood/) and choose **Run pulse**. Your browser simulates a Fast Feed receipt and a standard RPC log with preset arrival times. Blood runs as WebAssembly and matches the same event in both messages. Press **Pause** and drag the timeline between the peaks. History row **#005** illustrates an RPC win.

Open **How fast is Blood?** below the chart to time the Blood and TypeScript matchers on the same inputs. For a real measurement use a [browser wallet](#run-with-a-browser-wallet) or the [CLI signer](#measure-a-live-pulse).

## Run with a browser wallet

Use a desktop browser with an Ethereum wallet extension, [Node.js 24+](https://nodejs.org/) and a test-only account on **Arbitrum Sepolia (421614)**. ETH on this chain covers gas. The [Tickets contract](https://sepolia.arbiscan.io/address/0x6f940179448e0a1C7BD8cfCB787555eb85cFC879) accepts [TEST](https://sepolia.arbiscan.io/address/0xca202b90454Db321256Cd84531Dd4929561d1e00) for Fast Feed access. [Arbitrum's ticket guide](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/use-fast-feed) explains how to get TEST.

### Connect and check the price

[Open Run live](https://hummusonrails.github.io/first-blood/#live), select your wallet if prompted and choose **Connect wallet**. Switch to Arbitrum Sepolia if requested. The app uses viem to check your balances, deposited TEST and ticket price at one block. This step is read-only. Never paste a recovery phrase or signing key into First Blood.

### Start the collector

The [Fast Feed handshake](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed) needs an authorization header. The [browser WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/WebSocket) only accepts a URL and optional protocols. A Node process on your computer supplies the header and timestamps both feeds on one clock. Your browser wallet handles all signing.

Download [first-blood.cjs](https://hummusonrails.github.io/first-blood/first-blood.cjs) and [first-blood.cjs.sha256](https://hummusonrails.github.io/first-blood/first-blood.cjs.sha256) into the same folder. The file includes the app, Blood matcher and collector. In that folder, verify the download on macOS with `shasum -a 256 -c first-blood.cjs.sha256` or on Linux with `sha256sum --check first-blood.cjs.sha256`. Continue only if the check passes.

```sh
node first-blood.cjs
```

Keep the terminal open. Enter the **pairing code** it prints in **Run live** and click **Pair**. Your browser may request permission to access the local network. You can also open [the local app](http://127.0.0.1:4174/) on the same computer and connect your wallet there. The local app pairs automatically. Each restart generates a new pairing code.

The collector creates a private feed key in `~/.first-blood/sepolia-key` and reuses it across restarts. Keep this file private. If you already have a ticket, start the process with its raw `FAST_FEED_KEY` set in your shell. Wallet mode ignores the CLI’s `.env` file. The standard subscription defaults to `wss://arbitrum-sepolia-rpc.publicnode.com`. You can override the collector’s standard WebSocket and HTTPS providers with `SEPOLIA_WSS_URL` and `SEPOLIA_RPC_URL`. The browser uses Arbitrum’s public Sepolia RPC for reads and simulation.

### Choose the contract and ticket

1. Choose **Deploy PulseEmitter** and confirm once, or enter an existing [PulseEmitter](../contracts/src/Pulse.sol) address and choose **Use emitter**. The app and collector verify the [bytecode](../shared/emitter.ts). The browser remembers the public address for next time.
2. The collector checks both feeds. You can choose **Open live monitor** right away. **Open setup** brings you back here while you wait. One ticket allows one connection, so close other clients using that ticket.
3. If you need a ticket, compare the **full key hash** on the page with your terminal before checking the box. This public hash identifies the feed key that will receive access. Keep the raw key private.
4. Review each wallet request. The app uses deposited TEST first. It asks for approval only if the allowance is too small, then deposits the shortfall. **Buy 1 ticket** spends the quoted price from that balance. Each action is separate. A successful approval or deposit persists if you decline the next step.
5. Check that step 4 says **Ticket matches this collector**. A ticket bought in round N grants access for the **next 10-minute round**. Times are local. Keep the collector running and the computer awake. The collector retries automatically. The app never renews on its own.

The app checks the chain, account, price and round before a ticket request. It skips the last 20 seconds of the buying round. It simulates every transaction and stops if its prepared gas limit times the maximum fee per gas exceeds 0.0001 ETH. Review the actual fee in your wallet before confirming. Use **Refresh** to check changed balances, allowance or eligibility.

### Send and share

Choose **Open live monitor** in step 4 on the computer running the collector. The page checks the collector about every two seconds. **Send pulse** becomes available automatically when the standard RPC subscription and Fast Feed connection are both live. Each click asks your wallet to send one zero-value call to the emitter. The collector checks both notifications against the L2 receipt. For wallet pulses, 0 ms marks the first matching notification, so time spent confirming in the wallet stays out of the comparison.

Use **Share pulse** for one result or **Export JSON** for the full session before stopping with Ctrl+C. The collector holds up to 100 submissions per session in memory. Transaction hashes can identify the account. See [privacy](Privacy.md) before sharing. If a request times out, check your wallet and [Arbiscan](https://sepolia.arbiscan.io/) before retrying.

## Build the demo

Use [Node.js 24+](https://nodejs.org/), [pnpm 10.33.2](https://pnpm.io/installation), Bash, curl, tar and a WebAssembly linker. Install LLVM's `wasm-ld` or a current [Rust toolchain](https://rustup.rs/) that ships it. Use `BLOOD_WASM_LD` to point to a specific linker if needed.

```sh
git clone https://github.com/hummusonrails/first-blood.git
cd first-blood
pnpm install --frozen-lockfile
pnpm bootstrap
pnpm dev
```

Visit [127.0.0.1 on port 4173](http://127.0.0.1:4173/). This starts in sample mode. After changing source, rerun `pnpm dev` to rebuild. To serve an existing build use `pnpm preview`. To build and start the browser wallet collector from source, run `pnpm wallet` and open [port 4174](http://127.0.0.1:4174/).

`pnpm bootstrap` downloads [Blood 0.0.27](https://github.com/anomalyco/blood/releases/tag/v0.0.27) into `.tools/blood/` and checks the archive digest. Supported hosts are macOS on Apple silicon and Linux on x86-64 or ARM64. On another platform, install that compiler and its standard library yourself and put `blood` on your path in place of the bootstrap step. The wrapper prefers the local toolchain.

## Measure a live pulse

This alternative uses the **CLI signer** and measures elapsed time from broadcast. Stop the preview on port 4173 first. If you’re using a browser wallet, the steps above are sufficient.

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
| Wallet missing or changed | Unlock the extension, check site access and reconnect on Arbitrum Sepolia. |
| Pairing failed | Use the latest code on the same computer, or open [the paired local app](http://127.0.0.1:4174/) directly. Keep the port private. |
| Missing **Open live monitor** | Check the wallet, pairing and emitter on the computer running the collector. Reload the public page and pair again if it was open before the update. The local page comes with the collector download. |
| **Send pulse** is disabled | Read the connection status in the monitor or step 4. The latest collector prints connection changes and the next retry time in the terminal. **Retry connection** brings a scheduled attempt forward without a wallet request. |
| Ticket uses a different key | Use the collector and key from the purchase. Compare public hashes only. If the app could not verify the key, choose **Refresh** to check the ticket events again. |
| Missing `wasm-ld` | Verify `BLOOD_WASM_LD` or the linker shipped with your Rust installation. |
| RPC refused the subscription | Use a standard Sepolia WebSocket endpoint with log subscriptions enabled. |
| Fast Feed returned HTTP 401 | This can happen before the round starts. Check the ticket time and key match. If it persists during a matching round, keep the collector running and note the terminal status. Buying another ticket only covers the next round. |
| Fast Feed returned HTTP 429 | Close the other connection using the ticket. Wait for the next retry or choose **Retry connection**. See the [connection protocol](https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/consume-fast-feed). |
| Pulse is incomplete | Check the last transaction, RPC chain, feed connection and provider delays. Incomplete pairs stay out of latency estimates. |
| Emitter runtime mismatch | Check the address and compiler version. Wallet mode requires the [pinned runtime](../shared/emitter.ts) built with solc 0.8.37. The CLI compares `PULSE_ADDRESS` with your local build. |
| Fee ceiling reached | Review the estimate and available test funds. No submission occurs when the prepared maximum exceeds the configured limit. |

For details see [architecture](Architecture.md), [tests](Testing.md) and [support](../SUPPORT.md).
