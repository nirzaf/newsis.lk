import { Capacitor, registerPlugin } from '@capacitor/core'

export interface NativeSession {
  user: string
  deviceId: string
  expiresAt: number
  roles: string[]
}

export interface NativeSnapshot {
  bankDirectory?: unknown
  version: number
  state: string | null
  queue: import('../packages/contracts').QueueRow[]
  syncHealth?: import('../packages/contracts').SyncHealth
  lastSync?: number
}

export interface FieldSalesNative {
  expenseLoad(options: { owner: string }): Promise<{ version: number; body: string }>
  expenseSave(options: { owner: string; version: number; body: string }): Promise<{ version: number }>
  expenseSync(options: { owner: string; manual: boolean }): Promise<{ error: string }>
  expenseRpc(options: { owner: string; method: 'expense_receipt'; arguments: object }): Promise<unknown>
  login(options: { username: string; password: string; deviceId: string }): Promise<NativeSession>
  resume(): Promise<NativeSession>
  biometric(options: { enabled?: boolean }): Promise<{ enabled: boolean }>
  logout(): Promise<void>
  bootstrap(options: { deviceId: string; route?: string; revisions?: string }): Promise<{ data: string }>
  invoiceChanges(options: { route: string }): Promise<unknown>
  registration(): Promise<import('../packages/recovery').Registration>
  restorePending(options: { version: number; eventId: string }): Promise<void>
  load(): Promise<NativeSnapshot>
  commit(options: {
    version: number
    state: string
    events: { id: string; payload: string; dependsOn?: string }[]
  }): Promise<{ version: number }>
  sync(options?: { retry?: boolean }): Promise<void>
  shareReceipt(options: { id: string }): Promise<void>
  shareInvoice(options: { reference: string; total: number }): Promise<void>
  scanBle(): Promise<{ printers: { name: string; address: string }[] }>
  printers(): Promise<{ printers: { name: string; address: string }[] }>
  checkForUpdates(): Promise<void>
  pair(): Promise<void>
  invoice(options: { html: string }): Promise<void>
  print(options: {
    address: string
    width: 58 | 80
    text: string
    duplicate?: boolean
  }): Promise<void>
}

export const isAndroid = Capacitor.getPlatform() === 'android'
export const Native = registerPlugin<FieldSalesNative>('FieldSales')
