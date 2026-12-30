import { readFile } from "node:fs/promises"
import { benchmark, FRAME_COUNTS } from "../shared/benchmark.ts"
import { loadBlood } from "../shared/blood.ts"

const blood = await loadBlood(await readFile(".cache/pulse.wasm"))
console.log("Median of 9 warmed batches · includes decoding / Wasm copy")
for (const size of FRAME_COUNTS) {
  console.log("\n2 matches per", size, "frames")
  for (const row of await benchmark(blood, size))
    console.log(row.name.padEnd(29), row.micros.toFixed(3), "µs/frame")
}
