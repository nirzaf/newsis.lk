import { ChevronDownMini } from "@medusajs/icons"
import { useEffect, useRef, useState } from "react"
import { Input } from "@/components/ui/input"
import { matchesCity, searchCities, unlistedTown } from "@/lib/utils/checkout-location"

interface CityProps {
  id: string
  district: string
  city: string
  onSelect: (name: string, postcode: string) => void
}

export default function CheckoutCity({ id, district, city, onSelect }: CityProps) {
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLUListElement>(null)
  const open = query !== null
  const results = open ? searchCities(district, query === city ? "" : query) : []
  const manual = query && !results.length && unlistedTown(query)
  const matches = manual ? [[manual, ""]] : results
  const listId = id + "-options"

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" })
    else if (list.current) list.current.scrollTop = 0
  }, [active, query])

  function close() {
    setQuery(null)
    setActive(-1)
  }

  function choose([name, code]: string[]) {
    onSelect(name, code)
    close()
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">City</label>
      <div className="checkout-city">
        <Input
          id={id}
          name="city"
          role="combobox"
          aria-required="true"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && active >= 0 ? listId + active : undefined}
          disabled={!district}
          placeholder={district ? "Search city or postcode" : "Select a district first"}
          value={query ?? city}
          onFocus={event => {
            event.currentTarget.select()
            setQuery(city)
          }}
          onClick={event => {
            if (city) event.currentTarget.select()
            if (!open) setQuery(city)
          }}
          onChange={event => {
            setQuery(event.target.value)
            setActive(-1)
            if (city) onSelect("", "")
          }}
          onBlur={() => {
            const exact = query && !city && results.find(row => matchesCity(row, query))
            if (exact) choose(exact)
            else close()
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === "Escape") {
              close()
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              if (!open) setQuery("")
              const count = open ? matches.length : searchCities(district, "").length
              if (count) setActive(event.key === "ArrowDown"
                ? Math.min(active + 1, count - 1)
                : active <= 0 ? count - 1 : active - 1)
            } else if (event.key === "Enter" && open) {
              event.preventDefault()
              if (active < 0 && city) return close()
              const option = matches[active] ?? results.find(row => matchesCity(row, query))
                ?? (results.length === 1 ? results[0] : undefined)
              if (option) choose(option)
              else if (matches.length) setActive(0)
            }
          }}
        />
        <ChevronDownMini aria-hidden="true" />
        {open && (
          <ul id={listId} role="listbox" aria-label={district + " cities"} ref={list}>
            {matches.map((row, index) => {
              const [name, code, alias] = row
              return (
                <li
                  key={code || name}
                  id={listId + index}
                  role="option"
                  aria-selected={name === city}
                  data-active={active === index}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => choose(row)}
                >
                  {manual ? (
                    <span>Use “{name}” as an unlisted town in {district}. Enter the postcode manually.</span>
                  ) : (
                    <>
                      <span>{name}{name.startsWith("Colombo ") && alias ? " · " + alias : ""}</span>
                      <small>{code || "Enter postcode"}</small>
                    </>
                  )}
                </li>
              )
            })}
            {!matches.length && (
              <li role="presentation">
                <span role="status">No matches in {district}. Try another spelling or the postal town.</span>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
