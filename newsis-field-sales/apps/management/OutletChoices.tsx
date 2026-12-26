import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { citiesFor, districts } from '../../packages/locations'

const defaults = {
  categories: ['Retailer', 'Wholesaler', 'Pharmacy', 'Supermarket', 'Distributor', 'Other'],
  channels: ['Retail', 'Wholesale'],
  towns: [],
}
type Kind = keyof typeof defaults
type Option = { name: string; districts: string[]; terms: string }

// A town policy stores names only. Show every applicable district for shared names.
function optionsFor(kind: Kind, saved: string[]) {
  const options = new Map<string, Option>()
  function add(name: string, district?: string, aliases: string[] = []) {
    const key = name.toLowerCase()
    const option = options.get(key) ?? { name, districts: [], terms: key }
    if (district) {
      if (!option.districts.includes(district)) option.districts.push(district)
      option.terms += ` ${[district, ...aliases].join(' ').toLowerCase()}`
    }
    options.set(key, option)
  }
  for (const name of [...saved, ...defaults[kind]]) add(name)
  if (kind === 'towns') {
    for (const district of districts) {
      for (const [name, ...aliases] of citiesFor(district)) add(name, district, aliases)
    }
  }
  return [...options.values()]
}

type Props = {
  kind: Kind
  label: string
  saved: string[]
  selected: string[]
  change: (next: string[]) => void
}

export function OutletChoices({ kind, label, saved, selected, change }: Props) {
  const [open, setOpen] = useState(false)
  const [pinned, pin] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(50)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const id = `setting-${kind}`
  const options = useMemo(() => (open ? optionsFor(kind, saved) : []), [kind, saved, open])
  const names = new Set(options.map((option) => option.name.toLowerCase()))
  const additions = selected.filter((name) => !names.has(name.toLowerCase()))
  const custom = additions.map((name) => ({ name, terms: name.toLowerCase(), districts: [] as string[] }))
  const text = query.trim()
  const term = text.toLowerCase()
  // Keep the list still while checking boxes. Bring selected names to the top on reopening.
  const found = [...custom, ...options].filter((option) => option.terms.includes(term))
  const preferred = (option: Option) =>
    term ? option.name.toLowerCase().startsWith(term) : pinned.includes(option.name)
  const matches = [...found.filter(preferred), ...found.filter((option) => !preferred(option))]
  const canAdd =
    text &&
    (kind !== 'towns' || !matches.length) &&
    !names.has(term) &&
    !additions.some((name) => name.toLowerCase() === term)
  const full = selected.length >= 500
  const empty =
    kind === 'towns' ? 'All towns' : kind === 'categories' ? 'Select categories' : 'Select channels'
  useEffect(() => {
    if (!open) return
    search.current?.focus()
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])
  function close() {
    setOpen(false)
    trigger.current?.focus()
  }
  function toggle(name: string) {
    const next = selected.includes(name) ? selected.filter((v) => v !== name) : [...selected, name]
    // Restore the original order if a manager deselects and then reselects a saved choice.
    change([...saved.filter((v) => next.includes(v)), ...next.filter((v) => !saved.includes(v))])
  }
  return (
    <div className="biz-field biz-picker" data-setting={kind} ref={root}>
      <label htmlFor={id}>{label}</label>
      <button
        type="button"
        id={id}
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? `${id}-options` : undefined}
        aria-describedby={`${id}-summary`}
        className="biz-choice"
        onClick={() => {
          pin(selected)
          setOpen(!open)
          setQuery('')
          setLimit(50)
        }}
      >
        <span>{selected.length ? selected.join(', ') : empty}</span>
        <ChevronDown aria-hidden />
      </button>
      <small id={`${id}-summary`}>
        {kind === 'towns' && !selected.length
          ? 'Using the district directory'
          : kind === 'towns'
            ? `Only ${selected.length} selected ${selected.length === 1 ? 'town' : 'towns'} allowed`
            : kind === 'channels' && !selected.length
              ? 'No channels selected'
              : `${selected.length} selected`}
      </small>
      {open && (
        <fieldset
          id={`${id}-options`}
          className="biz-options"
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              close()
            }
          }}
        >
          <div className="biz-search">
            <Search aria-hidden />
            <input
              ref={search}
              type="search"
              aria-label={`Search ${label.toLowerCase()}`}
              placeholder={kind === 'towns' ? 'Town or district' : 'Search or add'}
              value={query}
              maxLength={140}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(50)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
            />
          </div>
          <div className="biz-options-list">
            {matches.slice(0, limit).map((option) => {
              const checked = selected.includes(option.name)
              return (
                <label key={option.name}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={checked ? kind === 'categories' && selected.length === 1 : full}
                    onChange={() => toggle(option.name)}
                  />
                  <span>
                    {option.name}
                    {option.districts.length > 0 && <small>{option.districts.join(', ')}</small>}
                  </span>
                </label>
              )
            })}
            {matches.length > limit && (
              <button type="button" onClick={() => setLimit(limit + 50)}>
                Show more
              </button>
            )}
            {!matches.length && <small>No matching options.</small>}
            {canAdd && !full && (
              <button
                type="button"
                onClick={() => {
                  toggle(text)
                  setQuery('')
                  search.current?.focus()
                }}
              >
                Add custom {kind === 'towns' ? 'town' : kind === 'categories' ? 'category' : 'channel'} “
                {text}”
              </button>
            )}
          </div>
          <div className="biz-options-end">
            {kind === 'towns' && selected.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  change([])
                  close()
                }}
              >
                Use all towns
              </button>
            ) : (
              <span role="status">
                {full ? '500 selected · limit reached' : `${selected.length} selected`}
              </span>
            )}
            <button type="button" onClick={close}>
              Done
            </button>
          </div>
        </fieldset>
      )}
    </div>
  )
}
