import type { FieldEvent, Line } from './contracts'
import { calculate } from './engine'
import type { Snapshot } from './store'
import { invoiceHtml, receipt } from './print-layout'

export type SampleKind = 'sale' | 'collection' | 'invoice' | 'sheet-collection'

// One disposable rendering input. Never load the device journal or invoke a sale/payment command.
export function samplePage(kind: SampleKind, width: number) {
  const collection = kind === 'collection' || kind === 'sheet-collection'
  const id = collection ? 'TEST-RCT-001' : 'TEST-INV-001'
  const customerId = 'TEST-C01'
  const lines: Line[] = [
    { sku: 'A', itemName: 'Shaving Gel Mint 500ml', qty: 2, price: 58500, discountBps: 1000, taxBps: 0 },
    { sku: 'A', itemName: 'Shaving Gel Mint 500ml', qty: 1, price: 0, discountBps: 0, taxBps: 0, freeIssue: true },
    { sku: 'B', itemName: 'Hair Tonic 350ml', qty: 3, price: 45000, discountBps: 0, taxBps: 0 },
  ]
  const total = calculate(lines).total
  const base = { id, deviceId: 'TEST', sessionId: 'TEST', route: 'Demo Territory', createdAt: new Date().toISOString() }
  const event: FieldEvent = collection ? {
    ...base, type: 'payment', previousBalance: total - 100000,
    payload: { customerId, method: 'Cash', amount: 50000, allocations: [{ invoiceId: 'TEST-INV-001', amount: 50000 }] },
  } : {
    ...base, type: 'sale', previousBalance: 0,
    payload: { customerId, reference: id, lines, total, cash: 100000 },
  }
  const data: Snapshot = {
    version: 0, queue: [{ id, status: 'Synced', reference: id }],
    state: {
      user: 'TEST', salesperson: 'Demo Rep', route: 'TEST', warehouse: 'TEST',
      deviceId: 'TEST', sessionId: null, events: [event], invoices: [], products: [],
      customers: [{ id: customerId, name: 'Sample Salon', address: 'Demo Road, Kandy',
        phone: '000 000 0000', creditLimit: 0, outstanding: 0 }],
    },
  }
  return {
    qr: id,
    text: kind === 'invoice' ? invoiceHtml(data, id, false, true) : receipt(data, id, false, width, true),
  }
}
