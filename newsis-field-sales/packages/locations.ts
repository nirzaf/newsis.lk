import directory from '../newsis_field_sales/newsis_field_sales/locations.json'

export const districts = Object.keys(directory)

function normalize(value: string) {
  return value.toLowerCase().replace(/[\s.'-]+/g, '')
}

const places = new Map<string, Set<string>>()
for (const [district, { cities }] of Object.entries(directory)) {
  for (const [name, , ...aliases] of cities) {
    for (const label of [name, ...aliases]) {
      const key = normalize(label)
      if (!places.has(key)) places.set(key, new Set())
      places.get(key)?.add(district)
    }
  }
}

// Preserve explicitly approved local names that have no postal directory entry.
export function citiesFor(district: string, towns?: string[]) {
  if (!districts.includes(district)) return []
  const rows = directory[district as keyof typeof directory].cities
  if (!towns?.length) return rows
  return towns
    .filter((town) => places.get(normalize(town))?.has(district) ?? true)
    .map((town) => {
      const row = rows.find((entry) =>
        entry.some((label, i) => i !== 1 && normalize(label) === normalize(town)),
      )
      return row ? [town, ...row] : [town]
    })
}

export function validLocation(district?: string, town?: string, towns?: string[]) {
  return !!district && citiesFor(district, towns).some(([name]) => name === town)
}
