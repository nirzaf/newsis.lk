import { printOrderConfirmation } from '../../../packages/receipt'
import type { Snapshot } from '../../../packages/store'

export function printPreOrder(data: Snapshot, id: string, copy: boolean): Promise<void> {
  return printOrderConfirmation(data, id, copy)
}
