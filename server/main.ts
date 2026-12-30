import { existsSync } from "node:fs"
import { liveCollector } from "./collector.ts"
import { createApp } from "./http.ts"
import { requireThat, safeError } from "./network.ts"

async function main() {
  const port = Number(process.env.PORT || 4173)
  requireThat(Number.isInteger(port) && port > 0 && port <= 65535, "Choose a valid PORT.")
  requireThat(existsSync("dist/pulse.wasm"), "Run pnpm build before starting the server.")
  const collector = process.argv.includes("--live") ? await liveCollector() : undefined
  const app = createApp(collector)
  app.once("error", () => {
    collector?.close()
    console.error("Could not listen on 127.0.0.1. Check the port or set PORT.")
    process.exitCode = 1
  })
  app.listen(port, "127.0.0.1", () =>
    console.log(
      "First Blood ·",
      collector ? "Sepolia" : "sample data",
      "· http://127.0.0.1:" + port,
    ),
  )
  function stop() {
    collector?.close()
    app.close()
    app.closeAllConnections()
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
}
main().catch((err) => {
  console.error(
    safeError(err, "Unable to start the Sepolia collector. Check the RPC and deployment."),
  )
  process.exitCode = 1
})
