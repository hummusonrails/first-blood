import { randomBytes } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import { loadBlood } from "../shared/blood.ts"
import { WALLET_URL } from "../shared/session.ts"
import { Feeds } from "./feeds.ts"
import { createApp } from "./http.ts"
import { apiKey, endpoint, FAST, keyHash, network, requireThat, safeError } from "./network.ts"
import { walletObserver } from "./wallet.ts"

// Replaced at build time with a local copy of the reviewed static app.
declare const EMBEDDED_APP: string

function feedKey() {
  if (process.env.FAST_FEED_KEY) return apiKey()
  const dir = join(homedir(), ".first-blood")
  const path = join(dir, "sepolia-key")
  mkdirSync(dir, { mode: 0o700, recursive: true })
  const info = lstatSync(dir)
  requireThat(
    info.isDirectory() && (process.platform === "win32" || !(info.mode & 0o077)),
    "Protect ~/.first-blood with mode 700.",
  )
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" })
  const key = lstatSync(path)
  requireThat(
    key.isFile() && (process.platform === "win32" || !(key.mode & 0o077)),
    "Protect ~/.first-blood/sepolia-key with mode 600.",
  )
  return apiKey(readFileSync(path, "utf8"))
}

async function main() {
  const assets = JSON.parse(gunzipSync(Buffer.from(EMBEDDED_APP, "base64")).toString())
  const blood = await loadBlood(Buffer.from(assets["pulse.wasm"], "base64"))
  const rpc = endpoint(
    process.env.SEPOLIA_WSS_URL || "wss://arbitrum-sepolia-rpc.publicnode.com",
    "wss:",
  )
  const key = feedKey()
  const digest = keyHash(key)
  const observer = walletObserver({
    client: network(),
    blood,
    digest,
    subscribe: (contract) =>
      new Feeds({
        rpc,
        fast: FAST,
        contract,
        key,
        report: (message) => console.log(new Date().toLocaleTimeString(), message),
      }),
  })
  const pairing = randomBytes(12).toString("hex")
  const app = createApp(undefined, { observer, pairing, assets })
  app.once("error", () => {
    observer.close()
    console.error("Could not listen on 127.0.0.1:4174. Check for another collector.")
    process.exitCode = 1
  })
  app.listen(Number(new URL(WALLET_URL).port), "127.0.0.1", () => {
    console.log("First Blood · Arbitrum Sepolia · wallet mode")
    console.log("Open the local app at", WALLET_URL)
    console.log("Or pair the GitHub Pages demo with this private code:", pairing)
    console.log("Check the public feed key hash before buying a ticket:", digest)
    console.log("Keep this process running. Press Ctrl+C to stop.")
  })
  function stop() {
    observer.close()
    app.close()
    app.closeAllConnections()
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
}
main().catch((err) => {
  console.error(
    safeError(err, "Unable to start the collector. Check your Node version and home directory."),
  )
  process.exitCode = 1
})
