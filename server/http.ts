import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname } from "node:path"
import type { Collector } from "./collector.ts"

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
}

export function createApp(collector?: Collector) {
  const token = randomBytes(32).toString("hex")
  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort
    const path = req.url?.split("?")[0]
    res.setHeader("Cache-Control", "no-store")
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Content-Type-Options", "nosniff")
    const reply = (code: number, body: string | Buffer = "", type = "text/plain") => {
      res.writeHead(code, { "Content-Type": type })
      res.end(body)
    }
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== "http://" + host)
    ) {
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
      const data = await readFile("dist" + file)
      if (collector && file === "/index.html") {
        reply(200, data.toString().replace("<body>", `<body data-session="${token}">`), type)
      } else reply(200, data, type)
    } catch {
      reply(404)
    }
  })
}
