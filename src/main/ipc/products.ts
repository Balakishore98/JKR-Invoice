import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import type { ProductInput } from '@shared/types'
import { IPC } from '@shared/ipcChannels'
import { createProduct, deleteProduct, listProducts, updateProduct } from '../db/repositories/productsRepo'

export function registerProductsHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.productsList, (_event, search?: string) => listProducts(db, search))
  ipcMain.handle(IPC.productsCreate, (_event, input: ProductInput) => createProduct(db, input))
  ipcMain.handle(
    IPC.productsUpdate,
    (_event, { id, input }: { id: number; input: Partial<ProductInput> }) =>
      updateProduct(db, id, input)
  )
  ipcMain.handle(IPC.productsDelete, (_event, id: number) => deleteProduct(db, id))
}
