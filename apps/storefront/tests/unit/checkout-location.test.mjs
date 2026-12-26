import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createServer } from "vite"

let vite, locations
before(async () => {
  const root = new URL("../..", import.meta.url).pathname
  vite = await createServer({
    configFile: false, root, resolve: { alias: { "@": root + "/src" } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true },
  })
  locations = await vite.ssrLoadModule("/src/lib/utils/checkout-location.ts")
})
after(() => vite.close())

test("all 25 districts have unique city names and five-digit postal entries", () => {
  const { districts, citiesFor } = locations
  assert.equal(districts.length, 25)
  const codes = new Set()
  for (const district of districts) {
    const names = new Set()
    const rows = citiesFor(district)
    assert.ok(rows.length > 0)
    for (const [city, code] of rows) {
      assert.ok(city.trim() && !names.has(city.toLowerCase()), city)
      assert.match(code, /^\d{5}$/)
      assert.ok(!codes.has(code), code)
      codes.add(code)
      names.add(city.toLowerCase())
    }
  }
  assert.ok(codes.size >= 2121)
  assert.equal(citiesFor("").length, 0)
})

test("city matches stay inside the district, including alternate spellings and postcode searches", () => {
  const { searchCities, matchesCity } = locations
  assert.equal(searchCities("Kandy", "Borella").length, 0)
  assert.equal(searchCities("Colombo", "  bORELla ")[0][0], "Colombo 8")
  assert.equal(searchCities("Colombo", "00800")[0][0], "Colombo 8")
  assert.equal(searchCities("Colombo", "colombo 08")[0][1], "00800")
  assert.equal(searchCities("Gampaha", "Negambo")[0][0], "Negombo")
  assert.equal(searchCities("Kalutara", "Aluthgama")[0][1], "12080")
  assert.equal(searchCities("Puttalam", "12080").length, 0)
  assert.equal(searchCities("Kandy", "20400")[0][0], "Peradeniya")
  assert.ok(matchesCity(searchCities("Gampaha", "ja ela")[0], "Ja-Ela"))
})

test("unlisted towns require an explicit choice and cannot reuse another district's entry", () => {
  assert.equal(locations.unlistedTown("  Example   Village  "), "Example Village")
  assert.equal(locations.unlistedTown("borella"), "")
  assert.equal(locations.unlistedTown("NE-GOMBO"), "")
  assert.equal(locations.unlistedTown("00100"), "")
})

test("legacy and separate addresses keep their city, province and metadata", () => {
  const { savedDistrict, cartAddress } = locations
  const old = { country_code: "lk", city: "Borella", postal_code: "00800", province: "Western", metadata: { note: "test" } }
  assert.equal(savedDistrict(old), "Colombo")
  assert.equal(savedDistrict({ ...old, country_code: "gb" }), "")
  assert.equal(savedDistrict({ ...old, city: "Unknown" }), "")
  const shipping = cartAddress({ ...old, district: "Colombo" }, old)
  assert.deepEqual(shipping.metadata, { note: "test", district: "Colombo" })
  assert.equal(shipping.province, "Western")
  assert.equal(shipping.city, "Borella")
  assert.equal(savedDistrict(shipping), "Colombo")
  const billing = cartAddress({ country_code: "lk", district: "Kandy", city: "Peradeniya" })
  assert.equal(billing.metadata.district, "Kandy")
  assert.equal(cartAddress({ country_code: "gb", city: "London" }, shipping).metadata.district, undefined)
  assert.equal(old.metadata.district, undefined)
})

test("supplementary localities stay searchable without inventing postcodes", () => {
  const { districts, provinceFor, searchCities, savedDistrict } = locations
  assert.equal(provinceFor("Jaffna"), "Northern")
  assert.equal(provinceFor("Colombo"), "Western")
  assert.equal(provinceFor(""), "")
  assert.equal(new Set(districts.map(provinceFor)).size, 9)
  assert.deepEqual(searchCities("Jaffna", "Nallur")[0], ["Nallur", ""])
  assert.equal(searchCities("Gampaha", "Nallur").length, 0)
  assert.equal(locations.unlistedTown("Nallur"), "")
  assert.equal(savedDistrict({ country_code: "lk", city: "Nallur", postal_code: "40000" }), "Jaffna")
  assert.deepEqual(searchCities("Colombo", "Malabe").map(row => row[1]), ["10115"])
})
