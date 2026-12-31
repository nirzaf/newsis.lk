import { z } from 'zod'

const list = z.array(z.string().trim().min(1).max(140))
const bankRevision = z.number().int().nonnegative()
export const bankDirectorySchema = z.object({
  bankRevision,
  banks: list,
  chequeBanks: list,
  checkoutMethods: z.array(z.enum(['Bank', 'Cheque'])),
}).refine((d) => {
  const names = new Set(d.banks)
  return d.chequeBanks.every((name) => names.has(name))
})

export const policySchema = z.object({
  orders: z.boolean(),
  outletApproval: z.boolean().optional(),
  // Stale snapshots may still advertise this retired capability.
  specialOrders: z.boolean().optional().transform(() => false),
  defaultTransaction: z.enum(['invoice', 'order']).optional(),
  creditSales: z.boolean().optional(),
  towns: list,
  categories: list,
  channels: list,
  banks: list,
  chequeBanks: list.optional(),
  bankRevision: bankRevision.optional(),
  checkoutMethods: z.array(z.enum(['Bank', 'Cheque', 'Card'])).optional(),
  splitPayments: z.boolean().optional(),
  cardEnabled: z.boolean().optional(),
  outcomes: list,
  surveys: list,
  displays: list,
  competitor: z.boolean(),
  driver: z.string(),
  helper: z.string(),
  qr: z.boolean(),
  target: z.number().int().nonnegative(),
  share: z.boolean(),
  recovery: z.boolean().optional(),
  depot: z.object({
    source: z.string().min(1),
    immediate: z.boolean(),
    available: z.record(z.string(), z.number().int().nonnegative()),
  }).optional(),
  vehicles: list.optional(),
  notices: z
    .array(
      z.object({ id: z.string(), kind: z.string(), state: z.string(), result: z.string().optional(), reason: z.string(), at: z.string() }),
    )
    .optional(),
  version: z.number().int().nonnegative().optional(),
  negativeStock: z.boolean().optional().transform(() => false),
  identification: z.boolean().optional(),
  duplicateApproval: z.boolean().optional(),
  approvedVisits: list.optional(),
  routeSwitch: z.object({ sessionId: z.string(), from: z.string(), to: z.string() }).optional(),
  advances: z.boolean().optional(),
  chequeDays: z.number().int().min(0).max(120).optional(),
  offlineHours: z.number().int().min(1).max(12).optional(),
  offlineTransactionLimit: z.number().int().nonnegative().optional(),
  offlineCreditLimit: z.number().int().nonnegative().optional(),
  creditDays: z.number().int().positive().optional(),
  retentionDays: z.number().int().positive().optional(),
  legalHold: z.boolean().optional(),
  printer: z.enum(['CX80B', 'Epson LQ-310']).optional(),
  copies: z.number().int().min(1).max(3).optional(),
  paperWidth: z.number().int().min(58).max(240).optional(),
  bankDetails: z.string().max(500).optional(),
  allowUnlinkedReturns: z.boolean().optional(),
  allowUnsoldReturns: z.boolean().optional(),
  returnWarehouses: z.object({ Good: z.string(), Damaged: z.string(), Expired: z.string() }).optional(),
  returnHistory: z.array(z.object({
    id: z.string(), at: z.string(), status: z.enum(['Pending', 'Approved', 'Rejected']),
    customerId: z.string(), invoiceId: z.string(), note: z.string(), category: z.string(),
    warehouse: z.string(),
    items: z.array(z.object({ sku: z.string(), qty: z.number().int().positive(), freeIssue: z.boolean() })),
  })).optional(),
  allowReturnRefunds: z.boolean().optional(),
  allowReplacements: z.boolean().optional(),
  returnStock: z
    .object({
      sessionId: z.string().min(1),
      changes: z.array(z.object({ sku: z.string().min(1), qty: z.number().int() })),
      cancelledSales: z.array(z.uuid()).optional(),
      transferRevision: z.string().optional(),
      transfers: z.array(z.object({
        sku: z.string().min(1),
        before: z.number().int(),
        after: z.number().int(),
        at: z.string(),
      })).optional(),
    })
    .optional(),
  returnCredits: z
    .array(z.object({ customerId: z.string(), note: z.string(), amount: z.number().int().positive() }))
    .optional(),
  bottleTypes: z
    .array(z.object({
      sku: z.string().min(1),
      name: z.string(),
      sizeMl: z.number().int().nonnegative(),
      baseValue: z.number().int().nonnegative(),
    }))
    .optional(),
  bottleStock: z.record(z.string(), z.number().int()).optional(),
  bottleTransfers: z
    .array(z.object({
      id: z.string(),
      at: z.string(),
      status: z.enum(['Pending', 'Pending Acceptance', 'Accepted', 'Rejected']),
      note: z.string(),
      lines: z.array(z.object({
        sku: z.string(),
        sent: z.number().int().nonnegative(),
        received: z.number().int().nonnegative(),
        shortage: z.number().int().nonnegative(),
        excess: z.number().int().nonnegative(),
      })),
    }))
    .optional(),
  pendingReturns: z
    .array(
      z.object({
        id: z.string(),
        customerId: z.string(),
        invoiceId: z.string(),
        sku: z.string(),
        freeIssue: z.boolean(),
        qty: z.number().int().positive(),
      }),
    )
    .optional(),
})
export type Policy = z.infer<typeof policySchema>
