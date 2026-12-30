export const CHAIN_ID = 421614
export const TOPIC = "0x99a487d17c93b790f716616e9ecc877424fbe7bff8873d88243f89f939174c10"
export const FRAME_LIMIT = 2 * 1024 * 1024
export type Lane = "fast" | "rpc"
export type Target = {
  tx: string
  contract: string
  topic: typeof TOPIC
  id: string
  subscription: string
}

type Exports = {
  memory: WebAssembly.Memory
  __wasm_call_ctors?: () => void
  blood_alloc: (bytes: number, align: number) => number
  may_contain: (raw: number, len: number, id: number, size: number) => number
  observe: (
    raw: number,
    len: number,
    identity: number,
    size: number,
    hash: number,
    hashLen: number,
    lane: number,
    origin: bigint,
    arrival: bigint,
  ) => bigint
}

// One fixed arena per instance. There is no per-message malloc at the ABI.
// Re-read memory.buffer after calls because the runtime may grow linear memory.
export async function loadBlood(binary: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const { instance } = await WebAssembly.instantiate(binary)
  const api = instance.exports as unknown as Exports
  api.__wasm_call_ctors?.()
  const keySpace = 2048
  const ptr = api.blood_alloc(FRAME_LIMIT + keySpace, 16) >>> 0
  if (!ptr) throw new Error("Blood could not allocate a frame buffer.")
  const encoder = new TextEncoder()
  let bytes = new Uint8Array(api.memory.buffer)
  let last: Uint8Array | undefined
  function matcher(target: Target) {
    const key = encoder.encode(JSON.stringify(target))
    const hash = encoder.encode(target.tx)
    if (key.length + hash.length > keySpace)
      throw new Error("Subscription ID exceeds the matcher limit.")
    return (frame: Uint8Array, lane: Lane, origin: bigint, seen: bigint) => {
      if (frame.length > FRAME_LIMIT) return -1
      if (bytes.buffer !== api.memory.buffer) bytes = new Uint8Array(api.memory.buffer)
      if (last !== key) {
        bytes.set(key, ptr)
        bytes.set(hash, ptr + key.length)
        last = key
      }
      bytes.set(frame, ptr + keySpace)
      return Number(
        api.observe(
          ptr + keySpace,
          frame.length,
          ptr,
          key.length,
          ptr + key.length,
          hash.length,
          lane === "fast" ? 0 : 1,
          origin,
          seen,
        ),
      )
    }
  }
  // Wallet providers can broadcast before resolving eth_sendTransaction.
  function candidates(id: string) {
    const key = encoder.encode(id)
    if (key.length !== 66) throw new Error("Expected a pulse ID.")
    return (frame: Uint8Array) => {
      if (frame.length > FRAME_LIMIT) return false
      if (bytes.buffer !== api.memory.buffer) bytes = new Uint8Array(api.memory.buffer)
      if (last !== key) {
        bytes.set(key, ptr)
        last = key
      }
      bytes.set(frame, ptr + keySpace)
      return !!api.may_contain(ptr + keySpace, frame.length, ptr, key.length)
    }
  }
  return Object.assign(matcher, { candidates })
}
export type Blood = Awaited<ReturnType<typeof loadBlood>>
export type Observe = ReturnType<Blood>
