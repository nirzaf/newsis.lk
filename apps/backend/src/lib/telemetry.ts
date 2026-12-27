// No credentials in app containers.
import { AsyncLocalStorage } from "node:async_hooks"
export const requestTrace = new AsyncLocalStorage<string>()
import { randomBytes } from "node:crypto"
import { createSocket, type Socket } from "node:dgram"
import { isIPv4 } from "node:net"

const address = process.env.NEWSIS_RELAY_IP || ""
export const enabled = process.env.NEWSIS_TELEMETRY === "1" && isIPv4(address)
let socket: Socket | undefined
let pending = 0

export function begin(input = requestTrace.getStore() || "") {
  if (!enabled) return
  try {
    const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-0[01]$/.exec(input)
    const valid = match && !/^0+$/.test(match[1]) && !/^0+$/.test(match[2])
    const trace = valid ? match[1] : randomBytes(16).toString("hex")
    const context = "00-" + trace + "-" + randomBytes(8).toString("hex") + "-01"
    return { context, parent: valid ? match[2] : "", start: performance.now() }
  } catch { return }
}

export function emit(service: string, operation: string, status: number, value = 0, span = begin()) {
  if (!span || pending >= 128) return
  try {
    if (!socket) {
      socket = createSocket("udp4").on("error", () => {}).unref()
    }
    const packet = JSON.stringify([service, operation, status, performance.now()-span.start,
      value, span.context, span.parent])
    socket.send(packet, 4319, address, () => { pending-- })
    pending++
  } catch { /* Monitoring cannot affect requests. */ }
}

export function route(path: string, fallback: string) {
  const parts = path.split("?")[0].split("/")
  const routes = [["refunds","refund"],["cancel","cancel"],["returns","return"],
    ["complete","checkout"],["auth","auth"],["payments","payment"],["payment-collections","payment"],
    ["orders","order"],["inventory-items","inventory"],["carts","cart"],["customers","customer"],
    ["products","product"],["categories","category"],["product-categories","category"],["search","search"]]
  return routes.find(([segment]) => parts.includes(segment))?.[1] || fallback
}
