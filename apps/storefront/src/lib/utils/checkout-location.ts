import directory from "@/lib/constants/lk-cities.json"
import type { AddressFormData } from "@/lib/types/global"
import type { HttpTypes } from "@medusajs/types"

export const districts = Object.keys(directory)

function normalize(value: string) {
  return value.toLowerCase().replace(/[\s.'-]+/g, "")
}

export function citiesFor(district: string) {
  return districts.includes(district) ? directory[district as keyof typeof directory] : []
}

export function searchCities(district: string, query: string) {
  const rows = citiesFor(district)
  const term = normalize(query)
  if (!term) return rows
  const starts: string[][] = []
  const contains: string[][] = []
  for (const row of rows) {
    const keys = row.map(normalize)
    if (keys.some(key => key.startsWith(term))) starts.push(row)
    else if (keys.some(key => key.includes(term))) contains.push(row)
  }
  return starts.concat(contains)
}

export function matchesCity(row: string[], query: string) {
  const term = normalize(query)
  return row.some(key => normalize(key) === term)
}

// A postal directory cannot cover every village. Don't offer a manual
// override for an exact match belonging to another district.
export function unlistedTown(query: string) {
  const name = query.trim().replace(/\s+/g, " ")
  if (!/^\p{L}[\p{L}\p{M} .'-]{1,79}$/u.test(name)) return ""
  if (districts.some(district => citiesFor(district).some(row => matchesCity(row, name)))) return ""
  return name
}

// Only infer a district for older carts when the saved locality is unambiguous.
export function savedDistrict(address?: HttpTypes.StoreCartAddress | null) {
  if (address?.country_code !== "lk") return ""
  const stored = address.metadata?.district
  if (typeof stored === "string" && districts.includes(stored)) return stored
  const city = normalize(address.city || "")
  if (!city) return ""
  if (city === "colombo") return "Colombo"
  const matches = districts.filter(district => citiesFor(district).some(([name, code, ...aliases]) =>
    (!address.postal_code || address.postal_code === code) &&
    [name, ...aliases].some(label => normalize(label) === city)
  ))
  return matches.length === 1 ? matches[0] : ""
}

export function cartAddress(
  { district, ...address }: AddressFormData,
  original?: HttpTypes.StoreCartAddress | null
): HttpTypes.StoreAddAddress {
  const metadata = { ...original?.metadata }
  if (address.country_code === "lk") metadata.district = district
  else delete metadata.district
  return { ...address, ...(original?.metadata || district ? { metadata } : {}) }
}
