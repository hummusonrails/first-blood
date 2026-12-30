import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer, type Server } from "node:net"
import type { TestContext } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { createTestClient, http, parseEther } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { arbitrumSepolia } from "viem/chains"
import { CHAIN_ID } from "../shared/blood.ts"
import { clientFor } from "../shared/sepolia.ts"

export const host = "127.0.0.1"
export async function listen(server: Server) {
  server.listen(0, host)
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address !== "string")
  return address.port
}
export async function waitUntil(ready: () => boolean | Promise<boolean>, message: string) {
  for (let n = 0; n < 100; n++) {
    if (await ready()) return
    await delay(50)
  }
  assert.fail(message)
}

export async function isolatedChain(t: TestContext) {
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
      "--base-fee",
      "10000000",
      // Anvil otherwise adds a 1 gwei tip to eth_gasPrice even at a low
      // base fee. The wallet's Sepolia fee guard should stay in force here.
      "--disable-min-priority-fee",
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
    async () => anvil.exitCode === null && (await client.getChainId().catch(() => 0)) === CHAIN_ID,
    "Anvil did not start",
  )
  const local = createTestClient({
    mode: "anvil",
    chain: arbitrumSepolia,
    transport: http(httpUrl),
  })
  const account = privateKeyToAccount(generatePrivateKey())
  await local.setBalance({ address: account.address, value: parseEther("1") })
  return { client, local, account, port, httpUrl }
}
