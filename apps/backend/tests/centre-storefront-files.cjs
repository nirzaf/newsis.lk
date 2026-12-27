// Run from apps/backend in a full checkout. The Medusa image does not mount the shop.
const { createHash } = require("node:crypto")
const { execFileSync } = require("node:child_process")
const { readdirSync, readFileSync, writeFileSync } = require("node:fs")
const { join } = require("node:path")
const sharp = require("sharp")

async function main() {
  const files = []
  const seen = new Set()
  for (const folder of ["hero", "images", "assets"]) {
    const root = join(folder === "assets" ? "../../public" : "../storefront/public", folder)
    const entries = readdirSync(root, { recursive: true, withFileTypes: true })
    const paths = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort()
    for (const path of paths) {
      if (!/\.(jpe?g|png|webp|avif|mp4|webm)$/i.test(path)) continue
      const relative = path.slice(root.length + 1)
      if (!/^[\w. /-]+$/.test(relative) || relative.includes("..")) throw Error("Unsupported path: " + relative)
      const url = "/" + folder + "/" + relative.replaceAll(" ", "%20")
      const data = readFileSync(path)
      const hash = createHash("sha256").update(data).digest("hex")
      if (seen.has(hash)) continue
      seen.add(hash)
      const file = { url, bytes: data.length }
      if (/\.(mp4|webm)$/i.test(path)) {
        const video = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0",
          "-show_entries", "stream=width,height:format=duration", "-of", "json", path]))
        Object.assign(file, video.streams[0], { duration: Number(video.format.duration) })
        file.poster = url.replace(/\.[^.]+$/, ".jpg")
      } else {
        const { width, height } = await sharp(data).metadata()
        Object.assign(file, { width, height })
      }
      files.push(file)
    }
  }
  for (const file of files) {
    if (file.poster && !files.some(item => item.url === file.poster)) throw Error("Missing poster: " + file.poster)
  }
  const target = "src/centre/storefront-files.json"
  const json = "[\n" + files.map(file => "  " + JSON.stringify(file)).join(",\n") + "\n]\n"
  if (process.argv.includes("--write")) writeFileSync(target, json)
  else if (readFileSync(target, "utf8") !== json) throw Error("Refresh with node tests/centre-storefront-files.cjs --write")
  console.log(files.length + " unique storefront files")
}
main().catch(error => { console.error(error); process.exitCode = 1 })
