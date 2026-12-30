# Data and privacy

## Public page

GitHub Pages serves the site, scripts, fonts, marks and Wasm. The browser retains the theme choice in local storage where available. The app has no analytics, wallet connection, hosted collector or file upload. Selecting a capture reads it in the current tab. Reloading clears a file import. A replay link restores its pulse on reload. External links open the linked sites, which have their own privacy practices.

## Local measurement

The collector listens on `127.0.0.1`. It serves the frontend and accepts a same-origin request for one pulse at a time. It checks the host, origin and a per-process token. Only an empty JSON object is accepted. The browser cannot specify a recipient, value, contract call or arbitrary transaction. Keep the port private and use this only on a trusted machine.

The signer and feed key stay in the ignored `.env` file and local process. The feed service receives the raw feed key in its WebSocket authorization header. The ticket contract records the key's hash. RPC providers see the requested account and chain activity, including signed transactions submitted to the HTTP endpoint. Onchain amounts, account activity and event IDs are public.

Avoid reusing credentials, exposing the local port or sharing terminal history containing secrets. Stop the process when finished. Protect the account key until you are done with the account and any remaining test funds.

## Sharing one pulse

**Share pulse** builds a URL in your browser. A built-in sample uses its sequence number. A live or imported pulse uses a single allowlisted record in the URL fragment after the hash sign. That record is encoded and readable by anyone with the link. It can appear in clipboard history, browser history or a messaging service you paste it into. The fragment stays out of the HTTP request to Pages. The link preview image always shows the same built-in example.

## Export

An export includes public identifiers and relative times for completed pairs. It omits raw transactions, socket frames, provider addresses, subscription IDs and credentials. A transaction hash can identify a public account, so review a capture before sharing it. Imported times are unverified. See the [file format](Architecture.md#what-a-capture-contains) and [security policy](../SECURITY.md).
