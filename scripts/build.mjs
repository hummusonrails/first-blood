import { build } from "esbuild"
import { createHash } from "node:crypto"
import { copyFile, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { gzipSync } from "node:zlib"

process.env.GOMAXPROCS = "2"
await rm("dist", { recursive: true, force: true })
await mkdir("dist", { recursive: true })
await cp("web/public", "dist", { recursive: true })
await copyFile(".cache/pulse.wasm", "dist/pulse.wasm")
await copyFile("LICENSE", "dist/LICENSE.txt")
await writeFile("dist/.nojekyll", "")
const site = await build({
  entryPoints: { app: "web/src/main.tsx" },
  outdir: "dist",
  format: "esm",
  splitting: true,
  chunkNames: "chunk-[hash]",
  platform: "browser",
  target: "es2022",
  bundle: true,
  external: ["./fonts/*"],
  minify: true,
  legalComments: "eof",
  metafile: true,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
})

// Bundle the same site, matcher and observer into a portable Node file.
// Include only the reviewed browser assets, never the checkout or environment.
const files = Object.keys(site.metafile.outputs).map((path) => path.slice("dist/".length))
const assets = {}
for (const file of [
  ...files,
  "index.html",
  "pulse.wasm",
  "arbitrum.svg",
  "blood.svg",
  "social.png",
  "LICENSE.txt",
  "fonts/OpenMono-OFL.txt",
  "fonts/anton-OFL.txt",
  "fonts/anton.woff2",
  "fonts/openmono-brand-700.woff2",
  "fonts/openmono-kinky-400.woff2",
]) {
  assets[file] = (await readFile("dist/" + file)).toString("base64")
}
const observer = await build({
  entryPoints: ["server/wallet-main.ts"],
  format: "cjs",
  platform: "node",
  target: "node24",
  bundle: true,
  minify: true,
  legalComments: "eof",
  metafile: true,
  write: false,
  define: {
    EMBEDDED_APP: "bundledAssets",
    "process.env.WS_NO_BUFFER_UTIL": "true",
    "process.env.WS_NO_UTF_8_VALIDATE": "true",
  },
})
// Include licenses for the actual transitive dependencies bundled by esbuild.
const packages = new Set()
for (const build of [site, observer])
  for (const file of Object.values(build.metafile.outputs)) {
    for (const path of Object.keys(file.inputs)) {
      const match = path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)
      if (match && file.inputs[path].bytesInOutput) packages.add(match[1])
    }
  }
let notices = await readFile("THIRD_PARTY_NOTICES.md", "utf8")
for (const pkg of [...packages].sort()) {
  const name = pkg.split("node_modules/").at(-1)
  if (["react", "react-dom", "scheduler", "lucide-react"].includes(name)) continue
  const license = (await readdir(pkg)).find((file) => /^licen[cs]e(?:\.md|\.txt)?$/i.test(file))
  if (!license) throw new Error("Missing license for " + name)
  notices += "\n## " + name + "\n\n" + (await readFile(pkg + "/" + license, "utf8")).trim() + "\n"
}
await writeFile("dist/THIRD_PARTY_NOTICES.txt", notices)
assets["THIRD_PARTY_NOTICES.txt"] = Buffer.from(notices).toString("base64")
const zip = gzipSync(JSON.stringify(assets)).toString("base64")
const portable = [
  "// First Blood | https://github.com/hummusonrails/first-blood | MIT",
  "// Run with Node 24+. See /LICENSE.txt and /THIRD_PARTY_NOTICES.txt in the local app.",
  'const bundledAssets = "' + zip + '";',
  observer.outputFiles[0].text,
].join("\n")
await writeFile("dist/first-blood.cjs", portable)
await writeFile(
  "dist/first-blood.cjs.sha256",
  createHash("sha256").update(portable).digest("hex") + "  first-blood.cjs\n",
)
