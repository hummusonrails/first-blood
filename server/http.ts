import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import type { Collector } from "./collector.ts"
import type { WalletObserver } from "./wallet.ts"
import { SITE } from "../shared/links.ts"
import { WALLET_URL } from "../shared/session.ts"
import { safeError } from "../shared/sepolia.ts"

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
  ".sha256": "text/plain",
  ".cjs": "application/octet-stream",
}

type WalletApp = {
  observer: WalletObserver
  pairing: string
  assets: Record<string, string>
}

export function createApp(collector?: Collector, wallet?: WalletApp) {
  if (collector && wallet) throw new Error("Signing and observing require separate servers.")
  const token = randomBytes(32).toString("hex")
  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort
    const path = req.url?.split("?")[0]
    const observerOrigin = !collector && !wallet ? " " + new URL(WALLET_URL).origin : ""
    res.setHeader("Cache-Control", "no-store")
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'self'; connect-src 'self' https://sepolia-rollup.arbitrum.io${observerOrigin}; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    )
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Content-Type-Options", "nosniff")
    const reply = (code: number, body: string | Buffer = "", type = "text/plain") => {
      res.writeHead(code, { "Content-Type": type })
      res.end(body)
    }
    if (req.headers.host !== host) {
      reply(403)
      return
    }
    const local = "http://" + host
    const origin = req.headers.origin
    if (wallet && path === "/api/wallet") {
      // The only cross-origin endpoint is a separately launched, read-only
      // observer. Never grant Pages access to the CLI signer or local HTML.
      if (origin === new URL(SITE).origin || origin === "http://127.0.0.1:4173") {
        res.setHeader("Access-Control-Allow-Origin", origin)
        res.setHeader("Access-Control-Allow-Methods", "POST")
        res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-First-Blood")
        res.setHeader("Access-Control-Allow-Private-Network", "true")
        res.setHeader("Vary", "Origin")
        if (req.method === "OPTIONS") return reply(204)
      } else if (origin !== local) return reply(403)
      if (
        req.method !== "POST" ||
        req.headers["x-first-blood"] !== wallet.pairing ||
        req.headers["content-type"] !== "application/json"
      )
        return reply(403)
      const size = Number(req.headers["content-length"])
      if (!Number.isInteger(size) || size < 2 || size > 512 || req.headers["transfer-encoding"])
        return reply(400)
      try {
        let body = ""
        for await (const chunk of req) body += chunk
        const state = await wallet.observer.command(JSON.parse(body))
        reply(200, JSON.stringify(state), "application/json")
      } catch (err) {
        reply(
          400,
          JSON.stringify({
            error: safeError(err, "Collector request failed. Check the RPC and try again."),
          }),
          "application/json",
        )
      }
      return
    }
    if (origin && origin !== local) {
      reply(403)
      return
    }
    if (path === "/api/session" && collector && req.method === "GET") {
      reply(200, JSON.stringify(collector.state()), "application/json")
      return
    }
    if (path === "/api/pulse" && collector && req.method === "POST") {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["x-first-blood"] !== token ||
        req.headers["content-type"] !== "application/json"
      ) {
        reply(403)
        return
      }
      if (req.headers["content-length"] !== "2" || req.headers["transfer-encoding"]) {
        reply(400)
        return
      }
      try {
        let body = ""
        for await (const chunk of req) body += chunk
        if (body !== "{}") {
          reply(400)
          return
        }
        if (!collector.state().ready) {
          reply(409)
          return
        }
        reply(200, JSON.stringify(await collector.send()), "application/json")
      } catch {
        reply(500)
      }
      return
    }
    if (
      !path ||
      req.method !== "GET" ||
      !/^\/(?:fonts\/)?[a-zA-Z0-9.-]*$/.test(path) ||
      path.includes("..")
    ) {
      reply(404)
      return
    }
    const file = path === "/" ? "/index.html" : path
    const type = types[extname(file)]
    if (!type) {
      reply(404)
      return
    }
    try {
      const key = file.slice(1)
      if (wallet && !Object.hasOwn(wallet.assets, key)) return reply(404)
      const data = wallet
        ? Buffer.from(wallet.assets[key], "base64")
        : await readFile("dist" + file)
      if (wallet && file === "/index.html") {
        reply(
          200,
          data.toString().replace("<body>", `<body data-wallet="${wallet.pairing}">`),
          type,
        )
      } else if (collector && file === "/index.html") {
        reply(200, data.toString().replace("<body>", `<body data-session="${token}">`), type)
      } else reply(200, data, type)
    } catch {
      reply(404)
    }
  })
}
