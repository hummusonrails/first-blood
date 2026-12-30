import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright-core"

const gallery = process.argv.includes("--gallery")
const inspect = process.argv.includes("--inspect")
const root = "https://hummusonrails.github.io/first-blood/"
const loopback = "http://127.0.0.1:4173/"
const browser = await chromium.launch({
  args: [
    "--disable-gpu",
    "--num-raster-threads=1",
    "--renderer-process-limit=1",
    ...(process.platform === "darwin" ? ["--single-process", "--no-zygote"] : []),
  ],
})
const failures = []
const page = await browser.newPage({ viewport: { width: 1360, height: 980 } })
page.setDefaultTimeout(6000)
page.on("pageerror", (error) => failures.push(String(error)))
const file = page.locator("input[type=file]")
const source = page.getByLabel("Pulse source")
const slider = page.getByRole("slider")
const button = (name) => page.getByRole("button", { name, exact: true })
const session = {
  ready: true,
  busy: false,
  status: "Both feeds connected.",
  races: [],
  missed: 0,
  remaining: 10,
  feeLimit: "0.0001",
}
let wasm = "ok",
  send = "error"
const gate = Promise.withResolvers()
const wasmRequest = Promise.withResolvers()
const token = "local-test-token"
const publicRequests = []
let exported

// Exercise the exact Pages subdirectory and a separate local origin. Every
// request is intercepted. No RPC, public site or wallet is contacted here.
await page.route("**/*", async (route) => {
  const req = route.request(),
    url = req.url()
  const local = url.startsWith(loopback)
  if (!local && !url.startsWith(root)) {
    failures.push("unexpected origin " + url)
    return route.abort()
  }
  const path = url.slice((local ? loopback : root).length) || "index.html"
  if (!local) publicRequests.push(path)
  if (local && path === "api/session") return route.fulfill({ json: session })
  if (local && path === "api/pulse") {
    if (
      req.method() !== "POST" ||
      req.headers()["x-first-blood"] !== token ||
      req.postData() !== "{}"
    )
      failures.push("unexpected send parameters")
    if (send === "error") return route.fulfill({ status: 409 })
    session.remaining--
    session.races = [{ ...exported.races[0], seq: 1, block: 25 }]
    session.latestTx = session.races[0].tx
    session.ready = false
    return route.fulfill({ json: session })
  }
  if (!/^[a-z0-9./-]+$/i.test(path) || path.includes("..")) return route.abort()
  if (local && path === "index.html") {
    const body = (await readFile("dist/index.html", "utf8")).replace(
      "<body>",
      `<body data-session="${token}">`,
    )
    return route.fulfill({ contentType: "text/html", body })
  }
  if (path === "pulse.wasm") {
    if (wasm === "error") return route.fulfill({ status: 503 })
    if (wasm === "wait") {
      wasmRequest.resolve()
      await gate.promise
    }
  }
  return route.fulfill({ path: "dist/" + path })
})

async function settle() {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
}
async function resize(width, height = 920) {
  await page.setViewportSize({ width, height })
  await settle()
}
async function shot(name, save = false, fullPage = false) {
  if (!inspect && !(gallery && save)) return
  await settle()
  const dir = save && gallery ? "Docs/Images" : ".cache"
  await page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled", fullPage })
}
async function check(state) {
  await settle()
  const info = await page.evaluate(() => {
    const get = (selector) => document.querySelector(selector)
    const box = (selector) => get(selector).getBoundingClientRect()
    const edges = (selector) => [box(selector).left, box(selector).right]
    const groups = [
      "header",
      ".hero",
      ".toolbar",
      ".paper-chart",
      ".technical",
      ".history",
      "footer",
    ].map(edges)
    const gaps = [".actions", ".control-pair", ".stats"].map((s) => {
      const [first, second] = get(s).children
      return (
        (s === ".actions" ? get(".primary") : second).getBoundingClientRect().left -
        first.getBoundingClientRect().right
      )
    })
    const overflows = [
      ...document.querySelectorAll(
        "main,header,.actions,.toolbar,.measures strong,.row,.row>span,.stats,.history-head,.history-actions,.notice,.live-info,.bench-controls,article,.technical-body p",
      ),
    ]
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.className, el.textContent.slice(0, 28), el.clientWidth, el.scrollWidth])
    const [share, download] = document.querySelectorAll(".history-actions > button")
    gaps.push(download.getBoundingClientRect().left - share.getBoundingClientRect().right)
    const columns = [...document.querySelectorAll(".headings span")].map((el, i) => {
      const row = get(".line .row")
      if (!row) return 0
      return el.getBoundingClientRect().right - row.children[i].getBoundingClientRect().right
    })
    const ticks = [...document.querySelectorAll(".plot svg>g>text")].map((el) =>
      el.getBoundingClientRect(),
    )
    const collisions = ticks.some((tick, i) => i && tick.left < ticks[i - 1].right)
    return {
      width: innerWidth,
      navGap: edges("nav")[0] - edges(".network")[1],
      theme: document.documentElement.dataset.theme,
      groups,
      gaps,
      columns,
      overflows,
      collisions,
      plot: edges(".plot"),
      scrub: edges(".scrub label"),
      scroll: document.documentElement.scrollWidth > innerWidth,
    }
  })
  if (inspect) console.log(state, JSON.stringify(info))
  const { width, theme, groups, gaps, columns, plot, scrub, overflows, collisions, scroll } = info
  const label = state + " " + width + " " + theme
  assert.ok(info.navGap >= 12, label + " header spacing")
  for (const item of groups) assert.deepEqual(item, groups[0], label + " page edges")
  assert.deepEqual(plot, scrub, label + " scrub alignment")
  assert.ok(
    gaps.every((n) => n >= 0),
    label + " button spacing",
  )
  assert.ok(
    columns.every((n) => Math.abs(n) < 1),
    label + " columns " + JSON.stringify(columns),
  )
  assert.deepEqual(overflows, [], label + " overflow")
  assert.equal(collisions, false, label + " time labels")
  assert.equal(scroll, false, label + " document width")
}
async function choose(data) {
  await file.setInputFiles({
    name: "capture.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  })
}
async function ready() {
  await page.locator('.row[aria-current="true"]').waitFor()
  await settle()
}
async function theme(light) {
  if ((await page.locator("html").getAttribute("data-theme")) !== (light ? "light" : "dark")) {
    await button(light ? "Use light theme" : "Use dark theme").click()
  }
}
try {
  wasm = "wait"
  await page.goto(root)
  await wasmRequest.promise
  await page.getByText("Loading Blood…").waitFor()
  assert.ok(await button("Run pulse").isDisabled())
  await shot("loading")
  await check("loading")
  const chartTop = (await page.locator(".paper-chart").boundingBox()).y
  wasm = "ok"
  gate.resolve()
  await ready()
  assert.equal((await page.locator(".paper-chart").boundingBox()).y, chartTop)
  assert.equal(await page.locator(".line .row").count(), 8)
  assert.equal(await source.inputValue(), "sample")
  assert.match(await page.locator(".result").innerText(), /Fast Feed by 179\.4\s+ms/)
  await shot("monitor", true)
  if (gallery) {
    await resize(1280, 672)
    await page.screenshot({ path: "web/public/social.png", animations: "disabled" })
  }
  for (const light of [false, true]) {
    await theme(light)
    for (const w of [1440, 1041, 1000, 801, 768, 661, 601, 600, 441, 414, 390, 375, 360, 320]) {
      await resize(w)
      await check("sample")
      if (w === 390 && light) await shot("phone", true)
    }
    await button("How it works").click()
    await page.getByRole("dialog").waitFor()
    await check("help")
    await shot("guide-" + light)
    await page.keyboard.press("Escape")
  }
  await theme(false)
  await resize(1280, 960)
  await source.selectOption("live")
  await page.getByRole("heading", { name: "Run on Sepolia" }).waitFor()
  await button("Connect wallet").waitFor()
  for (const [name, file] of [
    ["Download collector", "first-blood.cjs"],
    ["SHA-256", "first-blood.cjs.sha256"],
  ]) {
    assert.equal(await page.getByRole("link", { name }).getAttribute("href"), "./" + file)
  }
  await check("wallet")
  await shot("wallet", true)
  await resize(320, 720)
  await check("wallet phone")
  await shot("wallet-phone")
  await button("Connect wallet").click()
  await page.getByText(/browser with an Ethereum wallet/).waitFor()
  await button("Close").click()
  await resize(1280, 960)
  assert.equal(await source.inputValue(), "sample")
  await button("Run pulse").click()
  await button("Pause").click()
  await slider.fill("500")
  assert.match(await page.locator(".result").innerText(), /Paused at/)
  await button("Resume").click()
  await button("Finish").click()
  assert.equal(await slider.inputValue(), "1000")
  assert.equal(await page.locator(".line .row").count(), 9)
  await page.getByLabel("Replay speed").selectOption("1")
  await page.locator(".line .row").filter({ hasText: "#005" }).click()
  await page.getByText("Standard RPC by 11.3 ms", { exact: true }).waitFor()
  await check("RPC win")
  await page.mouse.move(0, 0)
  await page.locator(".history").scrollIntoViewIfNeeded()
  await shot("history", true)
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.copiedForTest = value
        },
      },
    }),
  )
  await button("Share pulse").click()
  const linkField = page.getByLabel("Replay link")
  assert.equal(await linkField.inputValue(), root + "#sample=5")
  await button("Copy link").click()
  await page.getByText("Copied", { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => window.copiedForTest), root + "#sample=5")
  await check("share sample")
  await shot("share-desktop")
  await page.keyboard.press("Escape")
  await page.locator("summary").focus()
  await page.keyboard.press("Enter")
  for (const n of ["2", "512", "32"]) {
    await page.getByLabel("Benchmark workload").selectOption(n)
    await button("Run benchmark").click()
    await button("Run again").waitFor({ timeout: 12000 })
    const stats = await page.locator(".bench-row b").allInnerTexts()
    assert.equal(stats.length, 3)
    assert.ok(stats.every((t) => Number.parseFloat(t) > 0))
    console.log(n, "frames", stats)
  }
  await theme(true)
  await resize(1280, 780)
  await page.locator("summary").evaluate((el) => el.scrollIntoView({ block: "start" }))
  await shot("benchmark", true)
  await check("benchmark")
  await resize(320)
  await check("benchmark")
  await shot("small-bench", false, true)
  await page.locator("summary").click()
  const download = page.waitForEvent("download")
  await button("Export JSON").click()
  const saved = await download
  exported = JSON.parse(await readFile(await saved.path(), "utf8"))
  assert.equal(exported.source, "sample")
  assert.equal(exported.races.length, 9)
  await saved.delete()
  await choose({ bad: true })
  await page.getByRole("alert").waitFor()
  await page.getByRole("alert").scrollIntoViewIfNeeded()
  await shot("invalid")
  await check("invalid")
  await button("Dismiss error").click()
  await choose(exported)
  await page.getByText(/Imported sample timings/).waitFor()
  await button("Next pulse").click()
  await page.getByText("Pulse #001", { exact: true }).waitFor()
  const long = { ...exported.races[0], seq: 999999, block: 111, fast: 20_000_000, rpc: 1 }
  await choose({ ...exported, source: "sepolia", races: [long] })
  await page.getByText(/Imported Sepolia/).waitFor()
  assert.equal(await page.locator(".line").count(), 1)
  assert.equal(
    await page.locator(".line a").getAttribute("href"),
    "https://sepolia.arbiscan.io/tx/" + long.tx,
  )
  for (const light of [false, true]) {
    await theme(light)
    for (const w of [320, 375, 390, 601, 801, 1041, 1440]) {
      await resize(w)
      if (w === 320 || w === 1440) await shot("long-" + w + "-" + light, false, true)
      await check("long")
    }
  }
  await choose({ ...exported, source: "sepolia", races: [{ ...long, fast: 0, rpc: 0 }] })
  await page.getByText("Both arrived together").waitFor()
  await check("tie")
  await source.selectOption("sample")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await button("Run pulse").click()
  await button("Replay").waitFor()
  assert.equal(await slider.inputValue(), "1000")
  await button("Replay").click()
  await button("Pause").waitFor()
  await button("Finish").click()

  wasm = "error"
  await page.reload()
  await page.getByRole("alert").waitFor()
  await shot("wasm-error")
  assert.ok(await button("Run pulse").isDisabled())
  await check("wasm unavailable")
  wasm = "ok"
  await button("Reload page").click()
  await ready()
  await page.goto(root + "#sample=5")
  await page.getByText("Standard RPC by 11.3 ms", { exact: true }).waitFor()
  await button("Run pulse").click()
  assert.equal(page.url(), root)
  await page.getByText("Pulse #006", { exact: true }).waitFor()
  await page.goto(root + "#sample=999999")
  await page.getByText("Pulse #999999", { exact: true }).waitFor()
  await button("Run pulse").click()
  await page.getByText("Pulse #001", { exact: true }).waitFor()
  assert.equal(await page.locator(".line").count(), 1)
  await page.goto(root + "#pulse=oops")
  await page.getByRole("alert").waitFor()
  await button("Dismiss error").click()
  assert.ok(publicRequests.every((path) => !path.startsWith("api/")))
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("disabled")
      },
    }),
  )
  await page.goto(loopback)
  await page.getByText("Both feeds connected.").waitFor()
  await button("Send pulse").waitFor()
  assert.equal(await page.locator(".line").count(), 0)
  assert.ok(await button("Export JSON").isDisabled())
  assert.ok(await button("Share pulse").isDisabled())
  await check("empty session")
  await shot("empty")
  await button("Send pulse").click()
  await page.getByRole("alert").waitFor()
  await check("failed pulse")
  await shot("failed")
  await button("Dismiss error").click()
  send = "success"
  await button("Send pulse").click()
  await ready()
  await check("live pair")
  assert.equal(await page.locator(".line .row").count(), 1)
  await resize(320)
  await check("live phone")
  await shot("local-phone", false, true)
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }))
  await button("Share pulse").click()
  await page.getByText(/identifies its sender/).waitFor()
  const shared = await linkField.inputValue()
  assert.ok(shared.startsWith(root + "#pulse="))
  assert.ok(!shared.includes(token))
  await button("Copy link").click()
  await page.getByText("Copy the selected link manually.").waitFor()
  assert.equal(await linkField.evaluate((el) => el.selectionEnd - el.selectionStart), shared.length)
  await check("share on phone")
  await shot("share-mobile")
  await page.goto(shared)
  await page.getByText(/Imported Sepolia/).waitFor()
  assert.equal(await page.locator(".line").count(), 1)
  assert.equal(
    await page.locator(".line a").getAttribute("href"),
    "https://sepolia.arbiscan.io/tx/" + exported.races[0].tx,
  )
  assert.ok(publicRequests.every((path) => !path.includes("#") && !path.startsWith("api/")))
  await button("Share pulse").click()
  await page.goto(root + "#sample=5")
  await page.getByText(/identifies its sender/).waitFor()
  assert.equal(await linkField.inputValue(), shared)
  await page.keyboard.press("Escape")
  await page.goto(shared)
  await page.getByText(/Imported Sepolia/).waitFor()
  await source.selectOption("sample")
  assert.equal(page.url(), root)
  assert.deepEqual(failures, [])
  console.log("Passed layout, interaction, benchmark, capture, collector and error checks.")
} finally {
  gate.resolve()
  await browser.close()
}
