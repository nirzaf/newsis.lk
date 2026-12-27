import Offers from "@/components/centre-offers"
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router"
import { useEffect, useState, type MouseEvent } from "react"
import ProductCard from "@/components/product-card"
import { useCategories } from "@/lib/hooks/use-categories"
import { useProducts } from "@/lib/hooks/use-products"
import { DEFAULT_SORT, listingQuery, PAGE_SIZE, readListing, sorts } from "@/lib/catalog/listing"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { department, pack, price, productTypes } from "@/lib/utils/catalog"

function toggle(values: string[], value: string) {
  return (values.includes(value) ? values.filter(v => v !== value) : [...values, value]).join(",") || undefined
}

/** Page numbers worth linking: both ends and the neighbours of the current page. */
function pageNumbers(current: number, last: number) {
  return Array.from({ length: last }, (_, index) => index + 1)
    .filter(n => n === 1 || n === last || Math.abs(n - current) <= 2)
}

export function CatalogueError({ heading }: { heading: string }) {
  const router = useRouter()
  const root = "/" + (getCountryCodeFromPath(useLocation().pathname) || "lk")
  return <div className="catalogue"><div className="shop-width">
    <nav className="crumbs" aria-label="Breadcrumb"><a href={root}>Home</a><span>/</span><span aria-current="page">{heading}</span></nav>
    <h1>{heading}</h1>
    <div role="alert" className="catalog-message">We couldn’t load products.
      <button onClick={() => router.invalidate()}>Try again</button>
    </div>
  </div></div>
}

export function ProductSearch({ regionId, categoryId, collectionId, heading }: {
  regionId?: string; categoryId?: string; collectionId?: string; heading: string
}) {
  const { pathname, searchStr } = useLocation()
  const root = "/" + (getCountryCodeFromPath(pathname) || "lk")
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const params = new URLSearchParams(searchStr)
  const search = Object.fromEntries(params)
  const { sort: order, priceSort } = readListing(search)
  const types = (params.get("type") || "").split(",").filter(t => productTypes.some(p => p.key === t))
  const sizes = (params.get("size") || "").split(",").filter(s => /^\d+(\.\d+)?(ml|g|kg|L)$/.test(s))
  const max = params.get("max")
  const ceiling = max && Number.isFinite(+max) && +max >= 0 ? +max : undefined
  const active = types.length + sizes.length + Number(ceiling != null)
  // A new filter or order starts a new list, so it never keeps the old page number.
  function update(changes: Record<string, string | number | undefined>) {
    void navigate({ to: ".", search: prev => ({ ...prev, page: undefined, ...changes }), resetScroll: false, replace: true })
  }
  function clear() {
    update({ type: undefined, size: undefined, max: undefined })
  }

  const { data: categories } = useCategories()
  const query = listingQuery({ regionId, categoryId, collectionId, search })
  const { data, isLoading, isError, refetch, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage } = useProducts(query)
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
  const current = query.startPage
  const lastPage = Math.ceil((data?.pages[0].count ?? 0) / PAGE_SIZE)
  const nextPage = current + (data?.pages.length ?? 1)
  function pageHref(page: number) {
    const next = new URLSearchParams()
    if (order !== DEFAULT_SORT) next.set("sort", order)
    if (page > 1) next.set("page", String(page))
    return pathname + (next.size ? "?" + next : "")
  }
  function loadMore(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!isFetchingNextPage) void fetchNextPage()
  }
  return <div className="catalogue"><div className="shop-width">
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href={root}>Home</a><span>/</span>
      {(categoryId || collectionId) && <><a href={root + "/store"}>All products</a><span>/</span></>}
      <span aria-current="page">{heading}</span>
    </nav>
    <h1>{heading}</h1>
    <Offers location={categoryId ? "category" : "store"} categoryIds={categoryId ? [categoryId] : undefined} />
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
            <a href={root + "/store"} aria-current={!categoryId && !collectionId ? "page" : undefined}>All products</a>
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
            {rows.map(({ product, variant }, index) => <ProductCard key={product.id} product={product} variant={variant} quickAdd
              priority={index === 0 ? "high" : index < 3 ? "eager" : undefined}/>)}
          </div>}
        {/* Real links, so the rest of the list can be reached without scripts. */}
        {hasNextPage && !loading && !isError && <a className="shop-link" href={pageHref(nextPage)}
          aria-disabled={isFetchingNextPage} onClick={loadMore}>
          {isFetchingNextPage ? "Loading…" : "Load more"}
        </a>}
        {lastPage > 1 && !active && !priceSort && !loading && !isError && <nav className="pages" aria-label="Product pages">
          {current > 1 && <a href={pageHref(current - 1)}>Previous</a>}
          {pageNumbers(current, lastPage).map((page, index, all) => <span key={page}>
            {index > 0 && page - all[index - 1] > 1 && <span aria-hidden="true">…</span>}
            <a href={pageHref(page)} aria-label={"Page " + page} aria-current={page === current ? "page" : undefined}>{page}</a>
          </span>)}
          {current < lastPage && <a href={pageHref(current + 1)}>Next</a>}
        </nav>}
      </div>
    </div>
  </div></div>
}
