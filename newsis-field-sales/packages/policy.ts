import { z } from 'zod'

const list = z.array(z.string().trim().min(1).max(140))
export const policySchema = z.object({
  orders: z.boolean(),
  outletApproval: z.boolean().optional(),
  specialOrders: z.boolean(),
  towns: list,
  categories: list,
  channels: list,
  banks: list,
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
})
export type Policy = z.infer<typeof policySchema>
