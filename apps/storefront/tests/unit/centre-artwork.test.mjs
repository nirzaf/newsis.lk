import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const css = readFileSync(new URL("../../src/styles/centre.css", import.meta.url), "utf8")

test("promotional cards reserve a stable frame and contain the full artwork", () => {
  const artwork = css.match(/\.centre-offer-intro>img\s*\{([^}]+)}/)?.[1]
  assert.ok(artwork)
  assert.match(artwork, /object-fit:contain/)
  assert.match(artwork, /object-position:center/)
  assert.match(artwork, /aspect-ratio:4\/3/)
  assert.match(artwork, /align-self:center/)
  assert.match(artwork, /flex:none/)
  assert.match(artwork, /min-width:0/)
  assert.doesNotMatch(css, /\.centre-offer-intro>img\s*\{[^}]*object-fit:(?:cover|fill)/)
})

test("compact and mobile offer frames preserve aspect ratio with bounded space", () => {
  assert.match(css, /\.centre-offers\[data-compact\] \.centre-offer-intro>img \{width:22%;max-height:180px}/)
  assert.match(css, /\.centre-offer-intro>img, \.centre-offers\[data-compact\] \.centre-offer-intro>img \{width:100%;max-height:clamp\(180px,80vw,360px\)}/)
})

// The inline card fix must not undo the independently released homepage popup.
test("the separately scoped homepage popup retains uncropped artwork", () => {
  assert.match(css, /\.centre-popup-body>img\s*\{[^}]*object-fit:contain/)
})
