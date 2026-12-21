// TanStack Start emits CSS twice. The HTML must reference the client's actual asset.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
const pattern = /^app-[\w-]+\.css$/
const names = readdirSync("dist/client/assets").filter(name => pattern.test(name))
if (names.length !== 1) throw new Error("Expected one storefront stylesheet")
let found = false
for (const file of readdirSync("dist/server", { recursive: true })) {
  if (!file.endsWith(".js")) continue
  const path = "dist/server/" + file
  const source = readFileSync(path,"utf8")
  const result = source.replace(/\/assets\/app-[\w-]+\.css/g, () => {
    found = true
    return "/assets/" + names[0]
  })
  if (result !== source) writeFileSync(path, result)
}
if (!found) throw new Error("SSR did not reference the storefront CSS")
