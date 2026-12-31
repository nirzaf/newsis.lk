/*
 * Verify patched packages as resolved by their actual consumers, not just
 * top-level versions or lockfile strings. Run in the frozen-install images.
 */
const assert = require("node:assert/strict")
const { createRequire } = require("node:module")
const { mkdtemp, mkdir, writeFile, readFile, rm } = require("node:fs/promises")
const { tmpdir } = require("node:os")
const { join } = require("node:path")

const app = createRequire(join(process.cwd(), "package.json"))
const consumer = (loader, name) => createRequire(loader.resolve(name))

function patched(loader, name, minimum) {
  const version = loader(name + "/package.json").version
  assert.match(version, /^\d+\.\d+\.\d+$/, name + " must be a stable release")
  const actual = version.split(".").map(Number)
  const floor = minimum.split(".").map(Number)
  const firstDifference = actual.findIndex((value, index) => value !== floor[index])
  assert(firstDifference === -1 || actual[firstDifference] > floor[firstDifference],
    name + " " + version + " is below the security floor " + minimum)
  console.log(name + " " + version)
}

function checkMatcher(loader) {
  patched(loader, "minimatch", "11.0.25")
  const matcher = consumer(loader, "minimatch/raw")
  patched(matcher, "@isaacs/nonrecursive-glob-match", "1.1.11")
  // Exercise both the bundled and real dependency paths used by the libraries.
  for (const name of ["minimatch", "minimatch/raw"]) {
    const { minimatch, Minimatch } = loader(name)
    assert.equal(minimatch("src/modules/entry.ts", "**/*.{ts,js}"), true)
    assert.equal(minimatch("src/modules/entry.md", "**/*.{ts,js}"), false)
    assert.equal(new Minimatch("*.txt").match("தமிழ்.txt"), true)
  }
}

async function backend() {
  const root = await mkdtemp(join(tmpdir(), "newsis-dependencies-"))
  try {
    await mkdir(join(root, "ignored"))
    await writeFile(join(root, "entry.ts"), "test fixture")
    await writeFile(join(root, "ignored", "fixture.ts"), "test fixture")
    for (const name of ["@medusajs/cli", "@medusajs/framework", "@medusajs/admin-bundler", "@vercel/nft"]) {
      const loader = consumer(app, name)
      patched(loader, "glob", "15.0.14")
      checkMatcher(consumer(loader, "glob/raw"))
      const { glob } = loader("glob")
      // The Medusa CLI, migrator and source tracing use these two public APIs.
      assert.deepEqual(glob.sync("*.ts", { cwd: root }), ["entry.ts"])
      assert.deepEqual(await glob("*.ts", { cwd: root }), ["entry.ts"])
      // A caller's documented subtree exclusion must also cover literal prefixes.
      const ignore = { childrenIgnored: path => path.isNamed("ignored") }
      assert.deepEqual(await glob("ignored/*.ts", { cwd: root, ignore }), [])
      assert.deepEqual(glob.sync("ignored/*.ts", { cwd: root, ignore }), [])
    }
    const loader = consumer(app, "@mapbox/node-pre-gyp")
    patched(loader, "tar", "8.2.2")
    const tar = loader("tar")
    const archive = join(root, "fixture.tar")
    const unpacked = join(root, "unpacked")
    await mkdir(unpacked)
    await tar.create({ cwd: root, file: archive }, ["entry.ts"])
    await tar.extract({ cwd: unpacked, file: archive })
    assert.equal(await readFile(join(unpacked, "entry.ts"), "utf8"), "test fixture")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function storefront() {
  const eslint = consumer(app, "eslint")
  checkMatcher(eslint)
  checkMatcher(consumer(eslint, "@eslint/config-array"))
  const typescript = consumer(app, "typescript-eslint")
  const parser = consumer(typescript, "@typescript-eslint/parser")
  checkMatcher(consumer(parser, "@typescript-eslint/typescript-estree"))
}

async function main() {
  if (process.argv[2] === "backend") await backend()
  else if (process.argv[2] === "storefront") storefront()
  else throw Error("Expected backend or storefront")
  console.log("Security dependency versions and consumer compatibility verified")
}

main().catch(error => { console.error(error); process.exitCode = 1 })
