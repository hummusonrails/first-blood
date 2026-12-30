import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { createServer, type Server } from "node:net"
import { test } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import {
  createTestClient,
  decodeFunctionData,
  encodeFunctionData,
  http,
  parseEther,
  parseTransaction,
  type Hex,
} from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { arbitrumSepolia } from "viem/chains"
import { WebSocketServer, type WebSocket } from "ws"
import { loadBlood, CHAIN_ID, TOPIC } from "../shared/blood.ts"
import { makeCollector } from "../server/collector.ts"
import { Feeds } from "../server/feeds.ts"
import { createApp } from "../server/http.ts"
import { artifact, checkEmitter, clientFor, publish, PULSE_ABI, signed } from "../server/network.ts"

const host = "127.0.0.1"
async function listen(server: Server) {
  server.listen(0, host)
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  return address.port
}
async function waitUntil(ready: () => boolean | Promise<boolean>, message: string) {
  for (let n = 0; n < 100; n++) {
    if (await ready()) return
    await delay(50)
  }
  assert.fail(message)
}

test("the public app serves static files without a signing endpoint", async (t) => {
  const app = createApp()
  const base = "http://" + host + ":" + (await listen(app))
  t.after(() => {
    app.closeAllConnections()
    app.close()
  })
  const home = await fetch(base)
  assert.equal(home.status, 200)
  assert.doesNotMatch(await home.text(), /data-session/)
  assert.equal((await fetch(base + "/pulse.wasm")).headers.get("content-type"), "application/wasm")
  for (const path of ["/api/session", "/.env", "/server/network.ts", "/%2e%2e%2f.env"]) {
    assert.equal((await fetch(base + path)).status, 404)
  }
  assert.equal((await fetch(base + "/api/pulse", { method: "POST" })).status, 404)
})

test(
  "Anvil contract, real subscription, simulated Fast Feed and loopback UI",
  { timeout: 35_000 },
  async (t) => {
    // Always use an isolated loopback chain and a fresh key. Do not read .env.
    const placeholder = createServer()
    const port = await listen(placeholder)
    placeholder.close()
    await once(placeholder, "close")
    const anvil = spawn(
      "anvil",
      [
        "--quiet",
        "--accounts",
        "0",
        "--threads",
        "2",
        "--host",
        host,
        "--port",
        String(port),
        "--chain-id",
        String(CHAIN_ID),
      ],
      { stdio: "ignore" },
    )
    const closed = once(anvil, "exit").catch(() => undefined)
    t.after(async () => {
      anvil.kill()
      await closed
    })
    const httpUrl = "http://" + host + ":" + port
    const client = clientFor(httpUrl)
    await waitUntil(
      async () =>
        anvil.exitCode === null && (await client.getChainId().catch(() => 0)) === CHAIN_ID,
      "Anvil did not start",
    )
    const local = createTestClient({
      mode: "anvil",
      chain: arbitrumSepolia,
      transport: http(httpUrl),
    })
    const account = privateKeyToAccount(generatePrivateKey())
    await local.setBalance({ address: account.address, value: parseEther("1") })
    const cap = parseEther("0.01")
    const creation = { data: artifact().data }
    await assert.rejects(signed(client, account, creation, 1n), /fee limit/)
    const deployment = await publish(client, await signed(client, account, creation, cap))
    const contract = deployment.contractAddress
    assert.ok(contract)
    await checkEmitter(client, contract)
    await assert.rejects(checkEmitter(client, account.address), /runtime differs/)

    const mock = new WebSocketServer({ host, port: 0 })
    await once(mock, "listening")
    t.after(() => {
      for (const s of mock.clients) s.terminate()
      mock.close()
    })
    const address = mock.address()
    assert.ok(address && typeof address !== "string")
    const key = "test-only-loopback"
    let socket: WebSocket | undefined
    mock.on("connection", (ws, req) => {
      if (req.headers.authorization !== "Bearer " + key) {
        ws.close()
        return
      }
      socket = ws
    })
    const feeds = new Feeds({
      rpc: "ws://" + host + ":" + port,
      fast: "ws://" + host + ":" + address.port,
      contract,
      key,
    })
    const blood = await loadBlood(await readFile("dist/pulse.wasm"))
    const release = Promise.withResolvers<void>()
    let finalId: Hex | undefined
    const collector = makeCollector({
      feeds,
      blood,
      contract,
      cap,
      sends: 1,
      prepare: (id) =>
        signed(
          client,
          account,
          {
            to: contract,
            data: encodeFunctionData({
              abi: PULSE_ABI,
              functionName: "pulse",
              args: [id],
            }),
          },
          cap,
        ),
      async broadcast(transaction) {
        const { data } = parseTransaction(transaction.serializedTransaction)
        assert.ok(data && socket)
        const {
          args: [id],
        } = decodeFunctionData({ abi: PULSE_ABI, data })
        finalId = id
        // Reproduce a notification arriving before eth_sendRawTransaction returns.
        socket.send(JSON.stringify({ version: 2, kind: "PGARoundEnd", pga_round: 42 }))
        socket.send(
          JSON.stringify({
            version: 2,
            kind: "Transaction",
            transaction: {
              tx_hash: transaction.hash,
              raw_tx: transaction.serializedTransaction,
              receipt: {
                status: 1,
                logs: [{ address: contract, topics: [TOPIC, id], data: "0x" }],
              },
            },
          }),
        )
        await release.promise
        return publish(client, transaction)
      },
    })
    t.after(() => collector.close())
    feeds.connect()
    await waitUntil(() => !!socket && !!collector.state().ready, "Sockets failed to subscribe")
    const app = createApp(collector)
    const base = "http://" + host + ":" + (await listen(app))
    t.after(() => {
      app.closeAllConnections()
      app.close()
    })
    const html = await (await fetch(base)).text()
    const token = html.match(/data-session="([0-9a-f]{64})"/)?.[1]
    assert.ok(token)
    assert.ok(!html.includes(key))
    const send = (headers: Record<string, string> = {}, body = "{}") =>
      fetch(base + "/api/pulse", {
        method: "POST",
        headers: {
          origin: base,
          "content-type": "application/json",
          "x-first-blood": token,
          ...headers,
        },
        body,
      })
    assert.equal((await send({ origin: "https://example.org" })).status, 403)
    assert.equal((await send({ "x-first-blood": "wrong" })).status, 403)
    assert.equal((await send({ "content-type": "text/plain" })).status, 403)
    assert.equal((await send({}, "[]")).status, 400)
    assert.equal((await send({}, '{"to":"external"}')).status, 400)
    let received = false
    const observe = feeds.listener!.frame
    feeds.listener!.frame = (lane, bytes, arrival) => {
      observe(lane, bytes, arrival)
      if (lane === "fast" && finalId && Buffer.from(bytes).toString().includes(finalId))
        received = true
    }
    const action = send()
    try {
      await waitUntil(() => received, "Fast Feed mock did not deliver a pulse")
      assert.equal(collector.state().busy, true)
      assert.equal((await send()).status, 409)
    } finally {
      release.resolve()
    }
    const response = await action
    assert.equal(response.status, 200)
    const session = await response.json()
    assert.equal(session.races.length, 1, session.status)
    const [race] = session.races
    assert.equal(race.id, finalId)
    assert.equal(race.tx, session.latestTx)
    assert.equal(race.version, 2)
    assert.equal(race.block, 2)
    assert.ok(race.fast >= 0 && race.fast < race.rpc)
    assert.equal(session.missed, 0)
    assert.equal(session.remaining, 0)
    assert.equal((await send()).status, 409)
    assert.deepEqual(await (await fetch(base + "/api/session")).json(), session)
    assert.ok(!JSON.stringify(session).includes(key))

    feeds.listener?.frame(
      "rpc",
      Buffer.from(
        JSON.stringify({
          method: "eth_subscription",
          params: {
            subscription: feeds.subscription,
            result: {
              address: contract,
              transactionHash: race.tx,
              removed: true,
              topics: [TOPIC, race.id],
              data: "0x",
            },
          },
        }),
      ),
      process.hrtime.bigint(),
    )
    assert.equal(collector.state().races.length, 0)
    assert.equal(collector.state().missed, 1)
  },
)
