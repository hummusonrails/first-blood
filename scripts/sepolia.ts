import { mkdirSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { formatEther, formatUnits, zeroAddress } from "viem"
import {
  apiKey,
  artifact,
  checkEmitter,
  feeLimit,
  initEnv,
  network,
  prepare,
  publish,
  requireThat,
  safeError,
  signed,
  signer,
  type Call,
} from "../server/network.ts"
import { buyOne, dateOf, plan, readRound, testLimit } from "../server/tickets.ts"

const tokens = (units: bigint) => formatUnits(units, 6) + " TEST"
const link = (hash: string) => "https://sepolia.arbiscan.io/tx/" + hash
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      send: { type: "boolean", default: false },
      "max-test": { type: "string" },
    },
  })
  const [command] = positionals
  requireThat(
    positionals.length === 1 &&
      ["init", "status", "ticket", "deploy"].includes(command) &&
      (!values.send || command === "ticket" || command === "deploy") &&
      (!values["max-test"] || command === "ticket"),
    "Usage: pnpm sepolia init | status | deploy [--send] | ticket [--max-test N --send]",
  )
  if (command === "init") {
    const address = initEnv()
    console.log("Created a private .env for disposable Sepolia account", address)
    console.log("Add a standard Arbitrum Sepolia WebSocket endpoint to SEPOLIA_WSS_URL.")
    return
  }

  const client = network()
  const account = command !== "status" || process.env.FIRST_BLOOD_PRIVATE_KEY ? signer() : undefined
  const cap = feeLimit()
  if (account)
    console.log(
      "Arbitrum Sepolia ·",
      account.address,
      "· per-transaction limit",
      formatEther(cap),
      "ETH",
    )
  async function submit(name: string, call: Call) {
    requireThat(account && values.send, "Use --send for a state change.")
    const transaction = await signed(client, account, call, cap)
    console.log(
      name,
      "· at most",
      formatEther(transaction.maxCost),
      "ETH ·",
      link(transaction.hash),
    )
    return publish(client, transaction)
  }
  if (command === "deploy" && account) {
    const call = { data: artifact().data }
    if (!values.send) {
      const { estimate, maxCost } = await prepare(client, account, call, cap)
      console.log(
        "Deployment preview · estimated gas",
        estimate.toString(),
        "· at most",
        formatEther(maxCost),
        "ETH",
      )
      return
    }
    const receipt = await submit("Deploy PulseEmitter", call)
    const address = receipt.contractAddress
    requireThat(address, "Missing deployment address.")
    await checkEmitter(client, address)
    mkdirSync(".cache", { recursive: true })
    writeFileSync(
      ".cache/emitter-421614.json",
      JSON.stringify({ address, tx: receipt.transactionHash }),
    )
    console.log("Verified PulseEmitter at", address)
    if (process.env.PULSE_ADDRESS)
      console.log("Your existing PULSE_ADDRESS takes precedence over the recorded deployment.")
    return
  }

  const refresh = () => readRound(client, account?.address ?? zeroAddress)
  const state = await refresh()
  console.log(
    "Round",
    String(state.round),
    "·",
    tokens(state.price),
    "· sold",
    String(state.sold),
    "/",
    String(state.capacity),
  )
  console.log("New access starts", dateOf(state.end))
  if (state.reservedUntil > state.now)
    console.log("Renewals only until", dateOf(state.reservedUntil))
  if (account)
    console.log(
      "Wallet",
      tokens(state.wallet),
      "and",
      formatEther(state.eth),
      "ETH · Tickets balance",
      tokens(state.credit),
      "· purchased this round",
      String(state.alreadyBought),
    )
  if (command === "status" || !account) return
  const max = values.send || values["max-test"] ? testLimit(values["max-test"]) : state.price
  const { deposit, approve } = plan(state, max)
  console.log(
    "Approval needed",
    tokens(approve),
    "· deposit",
    tokens(deposit),
    "· purchase 1 ticket for",
    tokens(state.price),
  )
  if (!values.send) {
    console.log("Preview only. Add --send --max-test N to purchase.")
    return
  }
  await buyOne(state, account.address, max, apiKey(), refresh, submit)
  console.log("Verified one ticket. Start pnpm live after", dateOf(state.end))
}
main().catch((err) => {
  console.error(
    safeError(
      err,
      "Sepolia request failed. Check RPC, funds and any printed transaction hash before retrying.",
    ),
  )
  process.exitCode = 1
})
