import { useLocation, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import ProductCard from "@/components/product-card"
import { useCategories } from "@/lib/hooks/use-categories"
import { useProducts } from "@/lib/hooks/use-products"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { department, pack, price, productTypes } from "@/lib/utils/catalog"

const sorts = [
  ["title", "Name A–Z"], ["-title", "Name Z–A"], ["-created_at", "Newest"],
  ["low", "Price low to high"], ["high", "Price high to low"],
]

function toggle(values: string[], value: string) {
  return (values.includes(value) ? values.filter(v => v !== value) : [...values, value]).join(",") || undefined
}

export function ProductSearch({ regionId, categoryId, heading }: {
  regionId?: string; categoryId?: string; heading: string
}) {
  const { pathname, searchStr } = useLocation()
  const root = "/" + (getCountryCodeFromPath(pathname) || "lk")
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const params = new URLSearchParams(searchStr)
  const order = sorts.find(([key]) => key === params.get("sort"))?.[0] ?? "title"
  const types = (params.get("type") || "").split(",").filter(t => productTypes.some(p => p.key === t))
  const sizes = (params.get("size") || "").split(",").filter(s => /^\d+(\.\d+)?(ml|g|kg|L)$/.test(s))
  const max = params.get("max")
  const ceiling = max && Number.isFinite(+max) && +max >= 0 ? +max : undefined
  const active = types.length + sizes.length + Number(ceiling != null)
  const priceSort = order === "low" || order === "high"
  function update(changes: Record<string, string | number | undefined>) {
    void navigate({ to: ".", search: prev => ({ ...prev, ...changes }), resetScroll: false, replace: true })
  }
  function clear() {
    update({ type: undefined, size: undefined, max: undefined })
  }

  const { data: categories } = useCategories()
  const { data, isLoading, isError, refetch, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage } = useProducts({
    region_id: regionId,
    query_params: {
      limit: 24, order: priceSort ? "title" : order, ...(categoryId ? { category_id: [categoryId] } : {}),
      fields: "id,title,handle,thumbnail,*images,*variants,*variants.images,*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,+variants.allow_backorder",
    },
  })
  // A filtered result or price sort must include matches beyond the first Medusa page.
  const needsMore = (active > 0 || priceSort) && hasNextPage && !isError
  useEffect(() => {
    if (needsMore && !isFetching) void fetchNextPage()
  }, [needsMore, isFetching, fetchNextPage])

  const products = data?.pages.flatMap(page => page.products) ?? []
  const variants = products.flatMap(p => p.variants ?? [])
  const sizeOptions = Array.from(new Set(variants.map(pack).filter(Boolean).concat(sizes)))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
  const typeOptions = productTypes.filter(t => types.includes(t.key) || products.some(p => t.pattern.test(p.title)))
  const highest = Math.max(1, ...variants.map(price).filter(Number.isFinite))
  const currency = variants.find(v => v.calculated_price)?.calculated_price?.currency_code?.toUpperCase()
  const rows = products.flatMap(product => {
    if (types.length && !typeOptions.some(t => types.includes(t.key) && t.pattern.test(product.title))) return []
    const matches = (product.variants ?? []).filter(v =>
      (!sizes.length || sizes.includes(pack(v))) && (ceiling == null || price(v) <= ceiling))
    if ((sizes.length || ceiling != null) && !matches.length) return []
    const cheapest = matches.slice().sort((a, b) => price(a) - price(b))[0]
    return [{ product, variant: sizes.length || ceiling != null ? cheapest : undefined, amount: cheapest ? price(cheapest) : Infinity }]
  })
  if (priceSort) rows.sort((a, b) => {
    if (!Number.isFinite(a.amount) || !Number.isFinite(b.amount)) return a.amount - b.amount
    return order === "low" ? a.amount - b.amount : b.amount - a.amount
  })

  const loading = isLoading || needsMore
  const count = active ? rows.length : data?.pages[0].count
  const total = count == null || loading ? "" : count + (count === 1 ? " product" : " products")
  return <div className="catalogue"><div className="shop-width">
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href={root}>Home</a><span>/</span>
      {categoryId && <><a href={root + "/store"}>All products</a><span>/</span></>}
      <span aria-current="page">{heading}</span>
    </nav>
    <h1>{heading}</h1>
    <div className="catalog-tools">
      <div className="catalog-bar">
        <button className="filters-toggle" aria-controls="filters" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
            <path d="M1 6h4m4 0h10M1 14h10m4 0h4"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/>
          </svg> Filters{active > 0 && " (" + active + ")"}
        </button>
        <span role="status">{total}</span>
        <select value={order} aria-label="Sort products" onChange={e => update({ sort: e.target.value })}>
          {sorts.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <aside id="filters" data-expanded={expanded} aria-label="Product filters">
        <div className="filter-title"><strong>Filters</strong>{active > 0 && <button onClick={clear}>Clear all</button>}</div>
        <details open><summary>Category</summary>
          <nav aria-label="Product categories">
            <a href={root + "/store"} aria-current={!categoryId ? "page" : undefined}>All products</a>
            {categories?.map(c => <a key={c.id} href={root + "/categories/" + c.handle}
              aria-current={categoryId === c.id ? "page" : undefined}>{department(c.name)}</a>)}
          </nav>
        </details>
        {currency && <details open><summary>Price</summary>
          <label className="limit">Up to {currency}
            <input type="number" min="0" step="any" placeholder={String(highest)} value={ceiling ?? ""}
              onChange={e => update({ max: e.target.value === "" ? undefined : Math.max(0, e.target.valueAsNumber) })}/>
          </label>
          <input type="range" aria-label="Maximum price" min="0" max={highest} value={ceiling ?? highest}
            onChange={e => update({ max: e.target.valueAsNumber === highest ? undefined : e.target.valueAsNumber })}/>
        </details>}
        {!!typeOptions.length && <details open><summary>Product type</summary>
          {typeOptions.map(t => <label key={t.key}><input type="checkbox" checked={types.includes(t.key)}
            onChange={() => update({ type: toggle(types, t.key) })}/>{t.name}</label>)}
        </details>}
        {!!sizeOptions.length && <details open><summary>Pack size</summary>
          <div className="sizes">{sizeOptions.map(size => <label key={size}>
            <input type="checkbox" checked={sizes.includes(size)}
              onChange={() => update({ size: toggle(sizes, size) })}/>{size}
          </label>)}</div>
        </details>}
        <button className="show-results" onClick={() => setExpanded(false)}>Show {total || "results"}</button>
      </aside>
      <div className="catalog-results">
        {!!active && <div className="chips">
          {types.map(t => <button key={t} onClick={() => update({ type: toggle(types, t) })}>
            {productTypes.find(p => p.key === t)?.name} ×</button>)}
          {sizes.map(s => <button key={s} onClick={() => update({ size: toggle(sizes, s) })}>{s} ×</button>)}
          {ceiling != null && <button onClick={() => update({ max: undefined })}>Up to {currency} {ceiling} ×</button>}
        </div>}
        {loading ? <p role="status" className="catalog-message">Loading products…</p> :
          isError ? <div role="alert" className="catalog-message">We couldn’t load products.
            <button disabled={isFetching} onClick={() => refetch()}>Try again</button>
          </div> : !rows.length ? <div className="catalog-message">No products found.
            {active ? <button onClick={clear}>Clear filters</button> : <a href={root + "/store"}>View all products</a>}
          </div> : <div className="product-grid">
            {rows.map(({ product, variant }) => <ProductCard key={product.id} product={product} variant={variant} quickAdd/>)}
          </div>}
        {hasNextPage && !loading && !isError && <button className="shop-link" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
          {isFetchingNextPage ? "Loading…" : "Load more"}
        </button>}
      </div>
    </div>
  </div></div>
}
