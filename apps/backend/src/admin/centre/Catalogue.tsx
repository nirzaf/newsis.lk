import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  Button, DataTable, FocusModal, Text, createDataTableColumnHelper, useDataTable,
  type DataTableRowSelectionState,
} from "@medusajs/ui"
import { XMark } from "@medusajs/icons"
import { sdk, useDelayed } from "./client"
import { Hint } from "./fields"

type Kind = "products" | "categories"
type Option = { id: string; title: string; handle: string; image?: string | null }
type Props = { kind: Kind; ids: string[]; change: (ids: string[]) => void }

async function query(kind: Kind, filter: { id?: string[]; q?: string; limit: number; offset?: number }) {
  if (kind === "products") {
    const { products, count } = await sdk.admin.product.list({ ...filter, fields: "id,title,handle,thumbnail" })
    return { count, items: products.map(({ id, title, handle, thumbnail }) => ({ id, title, handle, image: thumbnail })) }
  }
  const { product_categories, count } = await sdk.admin.productCategory.list({ ...filter, fields: "id,name,handle" })
  return { count, items: product_categories.map(({ id, name, handle }) => ({ id, title: name, handle })) }
}

const column = createDataTableColumnHelper<Option>()
const columns = [
  column.select(),
  column.accessor("title", { header: "Name", cell: ({ row }) => <div className="nc-row">
    {row.original.image && <img loading="lazy" src={row.original.image} width={32} height={32} alt="" />}
    <Text size="small" weight="plus">{row.original.title}</Text>
  </div> }),
  column.accessor("handle", { header: "Handle" }),
]

function Search({ kind, ids, change, close }: Props & { close: () => void }) {
  const [selection, select] = useState<DataTableRowSelectionState>(() => Object.fromEntries(ids.map(id => [id, true])))
  const [search, setSearch] = useState("")
  const [pagination, paginate] = useState({ pageIndex: 0, pageSize: 10 })
  const q = useDelayed(search.trim())
  const result = useQuery({
    queryKey: ["storefront-catalogue", kind, q, pagination],
    queryFn: () => query(kind, { q: q || undefined, limit: pagination.pageSize, offset: pagination.pageSize * pagination.pageIndex }),
  })
  const table = useDataTable<Option>({
    data: result.data?.items ?? [], columns, getRowId: row => row.id,
    rowCount: result.data?.count ?? 0, isLoading: result.isLoading,
    pagination: { state: pagination, onPaginationChange: paginate },
    rowSelection: { state: selection, onRowSelectionChange: select },
    search: { state: search, onSearchChange: value => { setSearch(value); paginate(p => ({ ...p, pageIndex: 0 })) } },
  })
  const chosen = Object.keys(selection).filter(id => selection[id])
  return <FocusModal open onOpenChange={open => { if (!open) close() }}>
    <FocusModal.Content className="nc-root">
      <FocusModal.Header><FocusModal.Title>Choose {kind}</FocusModal.Title></FocusModal.Header>
      <FocusModal.Body className="overflow-auto">
        <div className="nc-selection">
          <FocusModal.Description>Search the Medusa catalogue. Your choices stay selected across pages.</FocusModal.Description>
          {result.isError && <Hint error>Could not load {kind}. Check access and try again.</Hint>}
          <DataTable instance={table}>
            <DataTable.Toolbar><DataTable.Search placeholder={"Search " + kind} /></DataTable.Toolbar>
            <DataTable.Table />
            <DataTable.Pagination />
          </DataTable>
        </div>
      </FocusModal.Body>
      <FocusModal.Footer>
        <Button variant="secondary" size="small" type="button" onClick={close}>Cancel</Button>
        <Button size="small" type="button" onClick={() => change(chosen)}>Use selection ({chosen.length})</Button>
      </FocusModal.Footer>
    </FocusModal.Content>
  </FocusModal>
}

export function Catalogue({ kind, ids, change }: Props) {
  const [open, setOpen] = useState(false)
  const selected = useQuery({
    queryKey: ["storefront-selected", kind, ids],
    queryFn: () => query(kind, { id: ids, limit: ids.length }),
    enabled: ids.length > 0,
  })
  return <div className="nc-row">
    <Button type="button" variant="secondary" size="small" onClick={() => setOpen(true)}>Choose {kind}</Button>
    {ids.length > 0 && selected.isLoading ? <Hint>Loading {kind}…</Hint> : ids.map(id => {
      const label = selected.data?.items.find(item => item.id === id)?.title ?? id
      return <button key={id} type="button" className="nc-chip" aria-label={"Remove " + label}
        onClick={() => change(ids.filter(other => other !== id))}>{label} <XMark /></button>
    })}
    {selected.isError && <Hint error>Could not load the selected {kind}.</Hint>}
    {open && <Search kind={kind} ids={ids} change={next => { change(next); setOpen(false) }} close={() => setOpen(false)} />}
  </div>
}
