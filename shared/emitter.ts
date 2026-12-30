// Pulse.sol built with solc 0.8.37 using contracts/foundry.toml. Keep this
// snapshot independent of the machine that builds the portable wallet app.
import type { Address } from "viem"
import { checkChain, requireThat, type Client } from "./sepolia.ts"

export const RUNTIME =
  "0x6080604052348015600e575f5ffd5b50600436106026575f3560e01c8063518176de14602a575b5f5ffd5b603960353660046068565b603b565b005b60405181907f99a487d17c93b790f716616e9ecc877424fbe7bff8873d88243f89f939174c10905f90a250565b5f602082840312156077575f5ffd5b503591905056"
export const CREATE = ("0x6080604052348015600e575f5ffd5b50607e80601a5f395ff3fe" +
  RUNTIME.slice(2)) as `0x${string}`

export async function verifyEmitter(client: Client, address: Address) {
  await checkChain(client)
  const code = await client.getCode({ address })
  requireThat(
    code?.toLowerCase() === RUNTIME,
    "Use a verified PulseEmitter deployment on Arbitrum Sepolia.",
  )
}
