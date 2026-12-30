// A real browser, viem, the production collector and an isolated EVM.
// All wallet requests, RPC calls and both WebSockets stay on this machine.
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { gunzipSync } from "node:zlib"
import { chromium } from "playwright-core"
import {
  createWalletClient,
  decodeFunctionData,
  getAddress,
  http,
  parseAbi,
  parseEther,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem"
import { arbitrumSepolia } from "viem/chains"
import { WebSocketServer, type WebSocket } from "ws"
import { CHAIN_ID, loadBlood, TOPIC } from "../shared/blood.ts"
import { CREATE, RUNTIME } from "../shared/emitter.ts"
import { readLink, SITE } from "../shared/links.ts"
import { PULSE_ABI, RPC, TEST, TICKETS } from "../shared/sepolia.ts"
import { WALLET_FEE, WALLET_URL } from "../shared/session.ts"
import { Feeds } from "../server/feeds.ts"
import { createApp } from "../server/http.ts"
import { keyHash } from "../server/network.ts"
import { walletObserver } from "../server/wallet.ts"
import { host, isolatedChain, listen, waitUntil } from "./local-chain.ts"

const abi = parseAbi([
  "function approve(address,uint256)",
  "function depositToken(uint256)",
  "function purchaseTickets(uint256,uint256,uint256,bytes32)",
])
type Tx = {
  from: Address
  to?: Address
  gas: Hex
  maxFeePerGas: Hex
  maxPriorityFeePerGas: Hex
  value: Hex
  data: Hex
  chainId?: Hex
}

test(
  "browser wallet deploys, funds one ticket and measures a pulse with an early receipt",
  { timeout: 75000 },
  async (t) => {
    const { client, local, account, httpUrl, port } = await isolatedChain(t)
    for (const [address, fixture] of [
      [TEST, "FixtureAsset"],
      [TICKETS, "FixtureTickets"],
    ] as const) {
      const artifact = JSON.parse(
        await readFile("contracts/out/WalletFixtures.sol/" + fixture + ".json", "utf8"),
      )
      await local.setCode({ address, bytecode: artifact.deployedBytecode.object })
    }
    const wallet = createWalletClient({ chain: arbitrumSepolia, account, transport: http(httpUrl) })
    const raw = randomBytes(32).toString("hex")
    const digest = keyHash(raw)
    const pairing = randomBytes(12).toString("hex")
    let admitted = false
    let occupied = true
    const mock = new WebSocketServer({
      host,
      port: 0,
      verifyClient: ({ req }, done) => {
        const accepted = admitted && req.headers.authorization === "Bearer " + raw
        done(accepted, accepted ? 101 : occupied ? 429 : 401)
      },
    })
    await once(mock, "listening")
    t.after(() => {
      for (const ws of mock.clients) ws.terminate()
      mock.close()
    })
    const address = mock.address()
    assert.ok(address && typeof address !== "string")
    let socket: WebSocket | undefined, feeds: Feeds | undefined
    mock.on("connection", (ws) => {
      socket = ws
    })
    const portable = await readFile("dist/first-blood.cjs", "utf8")
    assert.equal(
      await readFile("dist/first-blood.cjs.sha256", "utf8"),
      createHash("sha256").update(portable).digest("hex") + "  first-blood.cjs\n",
    )
    const zip = portable.match(/const bundledAssets = "([A-Za-z0-9+/=]+)"/)?.[1]
    assert.ok(zip)
    const assets = JSON.parse(gunzipSync(Buffer.from(zip, "base64")).toString())
    const blood = await loadBlood(Buffer.from(assets["pulse.wasm"], "base64"))
    const observer = walletObserver({
      client,
      blood,
      digest,
      subscribe: (contract) => {
        feeds = new Feeds({
          rpc: "ws://" + host + ":" + port,
          fast: "ws://" + host + ":" + address.port,
          key: raw,
          contract,
        })
        return feeds
      },
    })
    const app = createApp(undefined, { observer, pairing, assets })
    const base = "http://" + host + ":" + (await listen(app))
    t.after(() => {
      observer.close()
      app.closeAllConnections()
      app.close()
    })
    const origin = new URL(SITE).origin
    const api = base + "/api/wallet"
    const call = (body: object, code = pairing, site = origin) =>
      fetch(api, {
        method: "POST",
        headers: { origin: site, "content-type": "application/json", "x-first-blood": code },
        body: JSON.stringify(body),
      })
    const preflight = await fetch(api, { method: "OPTIONS", headers: { origin } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin)
    const preview = await call({ action: "status" }, pairing, "http://127.0.0.1:4173")
    assert.equal(preview.status, 200)
    assert.equal(preview.headers.get("access-control-allow-origin"), "http://127.0.0.1:4173")
    assert.equal((await call({ action: "status" }, "wrong")).status, 403)
    assert.equal((await call({ action: "status" }, pairing, "https://example.com")).status, 403)
    assert.equal((await call({ action: "status", extra: 1 })).status, 400)
    assert.equal((await call({ action: "sendTransaction", to: TEST })).status, 400)
    assert.equal((await call({ action: "attach", contract: TEST })).status, 400)
    assert.equal((await call({ action: "retry", contract: TEST })).status, 400)
    assert.equal((await call({ action: "arm", contract: TEST, id: digest })).status, 400)
    assert.equal((await fetch(base + "/api/pulse", { method: "POST" })).status, 404)
    assert.equal((await fetch(base + "/api/session")).status, 404)
    assert.equal((await fetch(base + "/", { headers: { origin } })).status, 403)
    assert.equal((await fetch(base + "/.env")).status, 404)

    const browser = await chromium.launch({
      args: [
        "--disable-gpu",
        "--num-raster-threads=1",
        "--renderer-process-limit=1",
        ...(process.platform === "darwin" ? ["--single-process", "--no-zygote"] : []),
      ],
    })
    t.after(() => browser.close())
    const page = await browser.newPage({
      viewport: { width: 1220, height: 960 },
      reducedMotion: "reduce",
    })
    page.setDefaultTimeout(9000)
    const failures: string[] = []
    const writes: string[] = []
    let legacy = false
    let pairedDigest = digest
    let retries = 0
    let reads = 0,
      walletRequests = 0
    page.on("pageerror", (err) => failures.push(err.message))
    await page.route("**/*", async (route) => {
      const req = route.request()
      const url = req.url()
      if (url.startsWith(base + "/")) return route.continue()
      if (url.startsWith(SITE)) {
        const path = url.slice(SITE.length) || "index.html"
        if (/^[a-z0-9./-]+$/i.test(path) && !path.includes(".."))
          return route.fulfill({ path: "dist/" + path })
      }
      if (url === RPC) {
        const data = req.postDataJSON()
        for (const item of Array.isArray(data) ? data : [data])
          assert(!/send|sign|wallet|anvil/i.test(item.method))
        reads++
        const result = await fetch(httpUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: req.postData(),
        })
        return route.fulfill({
          body: await result.text(),
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
        })
      }
      if (url === WALLET_URL + "api/wallet") {
        if (req.postDataJSON().action === "retry") retries++
        const response = await call(
          req.postDataJSON(),
          req.headers()["x-first-blood"],
          req.headers().origin,
        )
        const body = response.ok ? await response.json() : {}
        if (response.ok) {
          body.digest = pairedDigest
          if (legacy) delete body.connection
        }
        return route.fulfill({
          body: JSON.stringify(body),
          status: response.status,
          headers: { "access-control-allow-origin": origin },
          contentType: "application/json",
        })
      }
      failures.push("Unexpected request " + url)
      return route.abort()
    })

    let deployed: Address | undefined
    async function submit(tx: Tx) {
      assert.equal(getAddress(tx.from), account.address)
      if (tx.chainId) assert.equal(Number(tx.chainId), CHAIN_ID)
      assert.equal(BigInt(tx.value), 0n)
      assert.equal(BigInt(tx.maxPriorityFeePerGas), 0n)
      assert(BigInt(tx.gas) * BigInt(tx.maxFeePerGas) <= parseEther(WALLET_FEE))
      const to = tx.to && getAddress(tx.to)
      if (!to) {
        assert.equal(tx.data, CREATE)
        writes.push("deploy")
      } else if (to === TEST || to === TICKETS) {
        const { functionName, args } = decodeFunctionData({ abi, data: tx.data })
        if (functionName === "approve") {
          assert.equal(to, TEST)
          assert.deepEqual(args, [TICKETS, 15_000_000n])
        } else if (functionName === "depositToken") {
          assert.equal(to, TICKETS)
          assert.deepEqual(args, [15_000_000n])
        } else {
          assert.equal(to, TICKETS)
          assert.deepEqual(args, [42n, 17_000_000n, 1n, digest])
        }
        writes.push(functionName)
      } else {
        assert.equal(to, deployed)
        assert.equal(observer.state().busy, true)
        writes.push("pulse")
      }
      const hash = await wallet.sendTransaction({
        to,
        data: tx.data,
        value: 0n,
        gas: BigInt(tx.gas),
        maxFeePerGas: BigInt(tx.maxFeePerGas),
        maxPriorityFeePerGas: 0n,
      })
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 5000 })
      assert.equal(receipt.status, "success")
      if (!to) {
        assert.ok(receipt.contractAddress)
        deployed = getAddress(receipt.contractAddress)
        assert.equal(await client.getCode({ address: deployed }), RUNTIME)
      } else if (to === deployed) {
        assert.ok(socket && feeds)
        const {
          args: [id],
        } = decodeFunctionData({ abi: PULSE_ABI, data: tx.data })
        assert.deepEqual(receipt.logs[0].topics, [TOPIC, id])
        socket.send(
          JSON.stringify({
            version: 2,
            kind: "Transaction",
            transaction: {
              tx_hash: hash,
              receipt: { status: 1, logs: [{ address: to, topics: [TOPIC, id], data: "0x" }] },
            },
          }),
        )
        // Hold the hash until both live callbacks reached the observer.
        await waitUntil(() => seen.size === 2, "Missing early callbacks")
      }
      return hash
    }
    const seen = new Set<string>()
    await page.exposeFunction("testSend", async (tx: Tx) => {
      try {
        return await submit(tx)
      } catch (err) {
        failures.push(String(err))
        throw err
      }
    })
    await page.exposeFunction("testRequest", () => {
      walletRequests++
    })
    await page.addInitScript(
      ({ owner, target }) => {
        const app = window as unknown as Window & {
          testSend: (tx: Tx) => Promise<Hex>
          testRequest: () => Promise<void>
          rejectNext?: boolean
          ethereum?: unknown
        }
        let chain = "0x1",
          added = false
        const listeners = new EventTarget()
        const provider = {
          on: (event: string, cb: EventListener) => listeners.addEventListener(event, cb),
          removeListener: (event: string, cb: EventListener) =>
            listeners.removeEventListener(event, cb),
          async request({ method, params }: { method: string; params: any[] }) {
            await app.testRequest()
            if (method === "eth_chainId") return chain
            if (method === "eth_requestAccounts" || method === "eth_accounts") return [owner]
            if (method === "wallet_addEthereumChain" && params[0].chainId === target) {
              added = true
              return null
            }
            if (method === "wallet_switchEthereumChain" && params[0].chainId === target) {
              if (!added) throw Object.assign(new Error("Unknown chain"), { code: 4902 })
              chain = target
              listeners.dispatchEvent(new Event("chainChanged"))
              return null
            }
            if (method === "eth_sendTransaction" && chain === target) {
              if (app.rejectNext) {
                app.rejectNext = false
                throw Object.assign(new Error("Rejected"), { code: 4001 })
              }
              return app.testSend(params[0])
            }
            throw new Error("Unexpected wallet request " + method)
          },
        }
        app.ethereum = provider
        window.addEventListener("changeTestAccount", () =>
          listeners.dispatchEvent(new Event("accountsChanged")),
        )
        window.addEventListener("eip6963:requestProvider", () =>
          window.dispatchEvent(
            new CustomEvent("eip6963:announceProvider", {
              detail: { provider, info: { name: "Test wallet" } },
            }),
          ),
        )
      },
      { owner: account.address, target: toHex(CHAIN_ID) },
    )
    const button = (name: string) => page.getByRole("button", { name, exact: true })
    const click = async (name: string) => button(name).click()
    const reject = () =>
      page.evaluate(() => {
        ;(window as Window & { rejectNext?: boolean }).rejectNext = true
      })
    const checkWidth = async (width: number) => {
      await page.setViewportSize({ width, height: 940 })
      assert.deepEqual(
        await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "dialog[open],dialog[open] article,.wallet,.wallet form,.wallet section,.step-title",
            ),
          ]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.className || el.tagName),
        ),
        [],
      )
    }
    try {
      await page.clock.install()
      await page.goto(SITE)
      await click("Run live")
      await button("Connect wallet").waitFor()
      assert.equal(walletRequests, 0)
      assert.equal(reads, 0)
      await checkWidth(320)
      await checkWidth(1220)
      await click("Connect wallet")
      await button("Switch to Arbitrum Sepolia").waitFor()
      assert.equal(reads, 0)
      await click("Switch to Arbitrum Sepolia")
      await page.getByText("25 TEST", { exact: true }).waitFor()
      assert.equal(reads, 4)
      assert.equal(await button("Deploy PulseEmitter").count(), 0)
      assert.deepEqual(writes, [])
      await page.getByLabel("Pairing code").fill("0".repeat(24))
      await click("Pair")
      await page.getByText(/Pairing failed/).waitFor()
      await page.getByLabel("Pairing code").fill(pairing)
      await click("Pair")
      await page.getByLabel("PulseEmitter address").fill(zeroAddress)
      await click("Use emitter")
      await page.getByText(/Use a verified PulseEmitter/).waitFor()
      assert.deepEqual(writes, [])
      await click("Deploy PulseEmitter")
      await page.getByText(/This ticket is in use/).waitFor()
      assert.equal(observer.state().access, "occupied")
      assert.equal(await page.getByRole("checkbox").count(), 0)
      assert.ok(feeds)
      assert.match(observer.state().status, /HTTP 429/)
      assert.equal((await call({ action: "retry", contract: TEST })).status, 400)
      assert.equal((await call({ action: "retry", contract: deployed, extra: true })).status, 400)
      await button("Open live monitor").waitFor()
      occupied = false
      await click("Retry connection")
      await button("Approve 15 TEST").waitFor()
      assert.equal(retries, 1)
      assert.deepEqual(writes, ["deploy"])
      assert(await button("Approve 15 TEST").isDisabled())
      assert.equal(await page.locator(".hash").textContent(), digest)
      await checkWidth(320)
      await checkWidth(1220)
      await page.getByRole("checkbox").check()
      // Invalidate the exact quote after it has been presented.
      const bump = async (priceIncrease: number) =>
        local.setStorageAt({
          address: TICKETS,
          index: toHex(1, { size: 32 }),
          value: toHex(priceIncrease, { size: 32 }),
        })
      await bump(1)
      await click("Approve 15 TEST")
      await page.getByText(/Round or price changed/).waitFor()
      assert.deepEqual(writes, ["deploy"])
      await bump(0)
      await click("Refresh")
      await page.getByRole("checkbox").check()
      await click("Approve 15 TEST")
      await click("Deposit 15 TEST")
      await click("Buy 1 ticket for 17 TEST")
      await page
        .locator(".wallet")
        .getByText(/Ticket matches this collector.*Access starts at/)
        .waitFor()
      assert.deepEqual(writes, ["deploy", "approve", "depositToken", "purchaseTickets"])
      assert.equal(await button("Buy 1 ticket for 17 TEST").count(), 0)
      assert.ok(feeds?.listener && deployed)
      await click("Open live monitor")
      const status = page.locator(".live-info [role=status]")
      await status.filter({ hasText: /Access starts at.*HTTP 401.*Retrying at/ }).waitFor()
      assert(await button("Send pulse").isDisabled())
      await click("Open setup")
      await checkWidth(320)
      await checkWidth(1220)
      // Recover the key check from public events without the in-memory receipt.
      const reconnect = async () => {
        await page.goto(SITE + "#live")
        await page.reload()
        await click("Connect wallet")
        await click("Switch to Arbitrum Sepolia")
        await page.getByLabel("Pairing code").fill(pairing)
        await click("Pair")
      }
      legacy = true
      pairedDigest = keyHash(randomBytes(32).toString("hex"))
      await reconnect()
      await page.getByText(/This ticket uses a different key/).waitFor()
      await button("Open live monitor").waitFor()
      assert.equal(await button("Retry connection").count(), 0)
      assert.equal(await page.getByRole("checkbox").count(), 0)
      legacy = false
      pairedDigest = digest
      await reconnect()
      await page.getByText(/Ticket matches this collector.*Access starts at/).waitFor()
      await click("Open live monitor")
      await status.filter({ hasText: /Access starts at/ }).waitFor()
      assert(await button("Send pulse").isDisabled())
      const requestsAtPurchase = walletRequests
      // Leave the monitor open. No Refresh click, forced connection or wallet
      // request should be needed when the activation round starts.
      await local.setStorageAt({
        address: TICKETS,
        index: toHex(2, { size: 32 }),
        value: toHex(1, { size: 32 }),
      })
      await local.increaseTime({ seconds: 310 })
      await local.mine({ blocks: 1 })
      await page.clock.fastForward(315_000)
      await status
        .filter({ hasText: /Ticket matches this collector.*This round ends at.*HTTP 401/ })
        .waitFor()
      await waitUntil(
        () => retries === 2 && !!observer.state().connection?.retryAt,
        "No automatic retry for the active ticket",
      )
      assert(await button("Send pulse").isDisabled())
      const listener = feeds.listener.frame
      feeds.listener.frame = (lane, bytes, arrival) => {
        listener(lane, bytes, arrival)
        seen.add(lane)
      }
      admitted = true
      // Let the real 30-second collector backoff expire after the initial 401.
      await status.filter({ hasText: /Both feeds connected/ }).waitFor({ timeout: 38_000 })
      assert.equal(retries, 2)
      assert.equal(walletRequests, requestsAtPurchase)
      assert.equal(writes.length, 4)
      assert(await button("Send pulse").isEnabled())
      const connectedAttempt = observer.state().connection?.attempt
      assert.equal((await call({ action: "retry", contract: deployed })).status, 200)
      assert.equal(observer.state().connection?.attempt, connectedAttempt)
      assert.ok(observer.state().ready)
      await reject()
      await click("Send pulse")
      await page
        .getByText(/Request declined in your wallet/)
        .first()
        .waitFor()
      assert.equal(observer.state().busy, false)
      assert.equal(observer.state().missed, 0)
      assert.equal(writes.length, 4)
      await click("Send pulse")
      await page.getByText(/0 ms marks the first arrival/).waitFor()
      assert.equal(observer.state().missed, 0)
      const [race] = observer.state().races
      assert.equal(race.origin, "first")
      assert.equal(Math.min(race.fast, race.rpc), 0)
      assert.equal(race.contract, deployed)
      assert.equal(writes.length, 5)
      await click("Share pulse")
      const share = await page.getByLabel("Replay link").inputValue()
      assert.deepEqual(readLink(blood, new URL(share).hash), {
        kind: "capture",
        capture: { races: [race], source: "sepolia" },
      })
      await page.keyboard.press("Escape")
      const download = page.waitForEvent("download")
      await click("Export JSON")
      const saved = await download
      const json = await readFile(await saved.path(), "utf8")
      await saved.delete()
      assert.equal(JSON.parse(json).format, "first-blood/v2")
      assert.deepEqual(JSON.parse(json).races, [race])
      for (const secret of [raw, digest, pairing, account.address]) assert(!json.includes(secret))
      const storage = await page.evaluate(() =>
        JSON.stringify({ ...localStorage, ...sessionStorage }),
      )
      assert(storage.includes(deployed))
      for (const secret of [raw, digest, pairing, account.address])
        assert(!storage.includes(secret))
      await page.evaluate(() => window.dispatchEvent(new Event("changeTestAccount")))
      await page.getByText("Reconnect your wallet in Run live.").waitFor()
      assert(await button("Send pulse").isDisabled())
      await page.goto(share)
      await page.getByText(/0 ms marks the first arrival/).waitFor()
      const previousRequests = walletRequests
      await page.goto(SITE + "#live")
      await button("Connect wallet").waitFor()
      await click("Close")
      await page.waitForURL(SITE)
      assert.equal(previousRequests, walletRequests)
      await page.goto(base)
      await page.getByText("Paired", { exact: true }).waitFor()
      await click("Connect wallet")
      await click("Switch to Arbitrum Sepolia")
      await click("Open live monitor")
      await page.getByText(/0 ms marks the first arrival/).waitFor()
      assert.equal(writes.length, 5)
      assert.deepEqual(failures, [])
    } catch (err) {
      console.error(
        "State",
        await page
          .locator("body")
          .innerText()
          .then((text) => text.slice(-1300)),
        writes,
        failures,
        observer.state().status,
      )
      throw err
    }
  },
)
