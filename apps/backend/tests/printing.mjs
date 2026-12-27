import test from "node:test"
import assert from "node:assert/strict"
import { documentData, shipments, dateLK, payment } from "../src/admin/printing/order.ts"
import { pdf } from "../src/admin/printing/paper.ts"

const address = {
  first_name: "Sample", last_name: "Buyer", address_1: "42 Test Road", address_2: "Unit 5",
  city: "Akurana", province: "Central", country_code: "lk", postal_code: "20850",
  phone: "0770000000", metadata: { district: "Kandy" },
}

function order() {
  return {
    id: "order_test", display_id: 103, is_draft_order: false, status: "pending",
    created_at: "2026-01-01T19:00:00Z", currency_code: "lkr", payment_status: "authorized",
    shipping_address: { ...address }, billing_address: { ...address, first_name: "Bill" },
    total: 367.5, shipping_total: 350, tax_total: 1.5, discount_total: 3.5, credit_line_total: 0,
    items: [{ id: "i", title: "Test item", variant_sku: "N001", quantity: 2, unit_price: 9.75, total: 17.5,
      detail: { fulfilled_quantity: 0 } }],
    fulfillments: [],
    payment_collections: [{ status: "authorized", amount: 367.5, currency_code: "lkr", payments: [
      { provider_id: "pp_system_default", amount: 367.5, captures: [], refunds: [] },
    ] }],
  }
}
const opts = {
  kind: "label", parcels: 4, sheet: true, cod: true, shipment: "remaining", dispatch: "2026-01-03",
}

test("Manual authorisation requires confirmation and only one parcel collects", () => {
  const o = order()
  assert.throws(() => documentData(o, { ...opts, cod: false }), /Confirm cash/)
  const doc = documentData(o, opts)
  assert.deepEqual(doc.payments, ["COD   LKR 367.50", ...Array(3).fill("NO COLLECTION")])
  assert.equal(doc.recipient.name, "Sample Buyer")
  assert.deepEqual(doc.recipient.addressLines,
    ["42 Test Road, Unit 5", "Akurana, Kandy District, Central", "20850, Sri Lanka"])
  assert.doesNotMatch(JSON.stringify(doc), /Bill Buyer|Test item|N001|17\.50/)
  assert.deepEqual(o, order())
})

test("Capture evidence and order status must agree, even for manual payments", () => {
  const o = order()
  const p = o.payment_collections[0].payments[0]
  o.payment_status = "captured"
  assert.throws(() => documentData(o, opts))
  p.captures.push({ amount: 300 })
  assert.throws(() => documentData(o, opts))
  p.captures.push({ amount: 67.5 })
  assert.deepEqual(documentData(o, opts).payments, Array(4).fill("PAID"))
  p.refunds.push({ amount: 1 })
  assert.throws(() => documentData(o, opts))
  assert.equal(payment(o).paid, false)
  assert.equal(documentData(o, { ...opts, kind: "invoice" }).refunded, 100)
})

test("Ambiguous or inactive orders cannot issue collection instructions", () => {
  for (const update of [{ status: "canceled" }, { is_draft_order: true }, { currency_code: "usd" },
    { payment_status: "partially_captured" }, { payment_status: "refunded" }, { credit_line_total: 5 },
    { total: -1 }, { total: 360 }, { shipping_address: { ...address, phone: null } }]) {
    assert.throws(() => documentData({ ...order(), ...update }, opts))
  }
  const o = order()
  o.payment_collections[0].payments[0].provider_id = "card"
  assert.throws(() => documentData(o, opts))
  for (const parcels of [0, 5, 1.5]) assert.throws(() => documentData(order(), { ...opts, parcels }))
})

test("Split order uses the selected fulfilment, actual dispatch date and remaining quantity", () => {
  const o = order()
  o.items[0].detail.fulfilled_quantity = 1
  o.fulfillments = [
    { id: "old", canceled_at: "2026-01-02", items: [] },
    { id: "first", shipped_at: "2026-01-03T20:00:00Z", items: [{ line_item_id: "i", quantity: 1 }] },
  ]
  assert.deepEqual(shipments(o).map(s => s.id), ["first", "remaining"])
  const first = documentData(o, { ...opts, shipment: "first", kind: "challan" })
  assert.equal(first.lines[0].quantity, 1)
  assert.equal(first.date, "2026-01-04")
  assert.doesNotMatch(JSON.stringify(first), /367|17\.5|1750|Bill Buyer/)
  assert.equal(documentData(o, { ...opts, kind: "challan" }).lines[0].quantity, 1)
  assert.deepEqual(documentData(o, { ...opts, cod: false }).payments, Array(4).fill("NO COLLECTION"))
  assert.throws(() => documentData(o, { ...opts, shipment: "old" }))
  o.fulfillments[1].items[0].quantity = 3
  assert.throws(() => documentData(o, { ...opts, shipment: "first", kind: "challan" }))
})

test("Full purchase invoice respects LKR, Colombo dates and billing, including tax and discount once", () => {
  const o = order()
  const doc = documentData(o, { ...opts, kind: "invoice" })
  assert.equal(doc.recipient.name, "Bill Buyer")
  assert.equal(doc.date, "2026-01-02")
  assert.equal(dateLK("2026-01-01T18:29:59Z"), "2026-01-01")
  assert.equal(doc.total, 36750)
  assert.equal(doc.lines[0].unit, 975)
  assert.equal(doc.lines[0].amount + doc.shipping, doc.total)
  assert.equal(doc.tax, 150)
  assert.equal(doc.discount, 350)
  assert.equal(doc.paid, false)
  o.total++
  assert.throws(() => documentData(o, { ...opts, kind: "invoice" }), /adjustments/)
})

test("PDF has correct media boxes, binary offsets and page count", async () => {
  const image = "data:image/jpeg;base64,/9j/2Q=="
  const blob = pdf([{ width: 100, height: 150, image }, { width: 210, height: 297, image }])
  assert.equal(blob.type, "application/pdf")
  const body = Buffer.from(await blob.arrayBuffer()).toString("latin1")
  assert.match(body, /\/Count 2/)
  assert.match(body, /MediaBox \[0 0 283.4646 425.1969\]/)
  assert.match(body, /MediaBox \[0 0 595.2756 841.8898\]/)
  const xref = Number(body.match(/startxref\n(\d+)/)[1])
  const lines = body.slice(xref).split("\n")
  assert.equal(lines[0], "xref")
  for (let i = 1; i <= 8; i++) assert.ok(body.slice(Number(lines[i + 2].split(" ")[0])).startsWith(i + " 0 obj"))
})
