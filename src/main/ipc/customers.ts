import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import type { CustomerInput } from '@shared/types'
import { IPC } from '@shared/ipcChannels'
import {
  createCustomer,
  deactivateCustomer,
  getCustomer,
  listCustomers,
  updateCustomer
} from '../db/repositories/customersRepo'

export function registerCustomersHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.customersList, (_event, search?: string) => listCustomers(db, search))
  ipcMain.handle(IPC.customersGet, (_event, id: number) => getCustomer(db, id))
  ipcMain.handle(IPC.customersCreate, (_event, input: CustomerInput) => createCustomer(db, input))
  ipcMain.handle(
    IPC.customersUpdate,
    (_event, { id, input }: { id: number; input: Partial<CustomerInput> }) =>
      updateCustomer(db, id, input)
  )
  ipcMain.handle(IPC.customersDeactivate, (_event, id: number) => deactivateCustomer(db, id))
}
