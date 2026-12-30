# Data and privacy

## Public page

GitHub Pages serves static assets and the optional collector download. Sample replays, imports and the benchmark run in your browser without requesting wallet access or calling an RPC. The app has no analytics, hosted collector or file upload. Reloading clears an imported file. A replay link restores its pulse on reload. External sites have their own privacy practices.

## Browser wallet

**Run live** discovers installed browser wallets. **Connect wallet** requests access to the selected account. The app uses the public Arbitrum Sepolia RPC for account balances, ticket state, contract verification, simulation, gas estimates and receipts. Your wallet handles signing and submission through its own provider. Disconnecting clears the selection in the app. To revoke permissions, use your wallet’s site settings.

The browser stores your theme and the last verified public emitter address in local storage when available. The pairing code stays in memory for the tab. The observer on `127.0.0.1:4174` receives the emitter, pulse ID, transaction hash and sender address to verify the measurement. It returns the public feed key hash, connection status and session results. It has no signing endpoint.

Use the automatically paired local page or enter the terminal’s code on the [project site](https://hummusonrails.github.io/first-blood/#live). The observer checks the host, origin and a random code per process. Only the wallet API accepts cross-origin requests from `https://hummusonrails.github.io` and the development preview at `http://127.0.0.1:4173`. Origin checks cover the entire host, so check the page path and never share the code. Restarting the collector invalidates the old code.

The observer saves a random feed key at `~/.first-blood/sepolia-key` by default. On Unix the directory and file must be private to the owner. An explicit `FAST_FEED_KEY` in the process environment overrides the file. Keep the key for as long as you want to use a ticket registered to its hash.

## CLI signer

The separate CLI collector listens on `127.0.0.1:4173` by default. It serves the frontend and accepts a same-origin request for one pulse at a time. It checks the host, origin and a per-process token. Only an empty JSON object is accepted. The browser cannot specify a recipient, value, contract call or arbitrary transaction. Signing and feed keys stay in the ignored `.env` file and local process. The CLI submits signed transactions to its configured HTTPS provider.

## Both collectors

The feed service receives the raw feed key in its WebSocket authorization header. The ticket contract records the key's hash. Standard RPC providers see the subscriptions and chain queries. Onchain amounts, account activity and event IDs are public. Use a trusted machine and keep both ports on loopback.

Avoid reusing credentials, exposing the local port or sharing terminal history containing secrets. Stop the process when finished. Protect the account key until you are done with the account and any remaining test funds.

## Sharing one pulse

**Share pulse** builds a URL in your browser. A built-in sample uses its sequence number. A live or imported pulse uses a single allowlisted record in the URL fragment after the hash sign. That record is encoded and readable by anyone with the link. It can appear in clipboard history, browser history or a messaging service you paste it into. The fragment stays out of the HTTP request to Pages. The link preview image always shows the same built-in example.

## Export

An export includes public identifiers and relative times for completed pairs. It omits raw transactions, socket frames, provider addresses, subscription IDs and credentials. A transaction hash can identify a public account, so review a capture before sharing it. Imported times are unverified. See the [file format](Architecture.md#what-a-capture-contains) and [security policy](../SECURITY.md).
