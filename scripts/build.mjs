import { build } from "esbuild"
import { copyFile, cp, mkdir, rm, writeFile } from "node:fs/promises"

await rm("dist", { recursive: true, force: true })
await mkdir("dist", { recursive: true })
await cp("web/public", "dist", { recursive: true })
await copyFile(".cache/pulse.wasm", "dist/pulse.wasm")
await copyFile("THIRD_PARTY_NOTICES.md", "dist/THIRD_PARTY_NOTICES.txt")
await copyFile("LICENSE", "dist/LICENSE.txt")
await writeFile("dist/.nojekyll", "")
await build({
  entryPoints: ["web/src/main.tsx"],
  outfile: "dist/app.js",
  format: "esm",
  platform: "browser",
  target: "es2022",
  bundle: true,
  external: ["./fonts/*"],
  minify: true,
  legalComments: "linked",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
})
