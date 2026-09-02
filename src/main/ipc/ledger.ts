import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC } from '@shared/ipcChannels'
import type { ExpenseInput, PaymentInput, PurchaseInput, VendorInput } from '@shared/types'
import {
  createVendor,
  deactivateVendor,
  getVendor,
  listVendors,
  updateVendor
} from '../db/repositories/vendorsRepo'
import {
  createPurchase,
  deletePurchase,
  getPurchase,
  listPurchases,
  purchaseCategories,
  updatePurchase,
  type PurchaseFilters
} from '../db/repositories/purchasesRepo'
import {
  createExpense,
  deleteExpense,
  expenseCategories,
  listExpenses,
  updateExpense,
  type ExpenseFilters
} from '../db/repositories/expensesRepo'
import {
  createPayment,
  deletePayment,
  getPayment,
  listPayments,
  openDocumentsFor,
  outstanding,
  type PaymentFilters
} from '../db/repositories/paymentsRepo'
import {
  cashflow,
  profitAndLoss,
  revenueByCustomer,
  spendByVendor
} from '../db/repositories/pnlRepo'

/**
 * Everything on the money side: who JKR buys from, what they bought, what it
 * cost to run the place, what has actually been paid, and what that adds up to.
 */
export function registerLedgerHandlers(db: Database.Database): void {
  // --- Vendors ------------------------------------------------------------
  ipcMain.handle(IPC.vendorsList, (_e, search?: string) => listVendors(db, search))
  ipcMain.handle(IPC.vendorsGet, (_e, id: number) => getVendor(db, id))
  ipcMain.handle(IPC.vendorsCreate, (_e, input: VendorInput) => createVendor(db, input))
  ipcMain.handle(IPC.vendorsUpdate, (_e, id: number, input: VendorInput) =>
    updateVendor(db, id, input)
  )
  ipcMain.handle(IPC.vendorsDeactivate, (_e, id: number) => deactivateVendor(db, id))

  // --- Purchases ----------------------------------------------------------
  ipcMain.handle(IPC.purchasesList, (_e, filters: PurchaseFilters = {}) =>
    listPurchases(db, filters)
  )
  ipcMain.handle(IPC.purchasesGet, (_e, id: number) => getPurchase(db, id))
  ipcMain.handle(IPC.purchasesCreate, (_e, input: PurchaseInput) => createPurchase(db, input))
  ipcMain.handle(IPC.purchasesUpdate, (_e, id: number, input: PurchaseInput) =>
    updatePurchase(db, id, input)
  )
  ipcMain.handle(IPC.purchasesDelete, (_e, id: number) => deletePurchase(db, id))
  ipcMain.handle(IPC.purchasesCategories, () => purchaseCategories(db))

  // --- Expenses -----------------------------------------------------------
  ipcMain.handle(IPC.expensesList, (_e, filters: ExpenseFilters = {}) => listExpenses(db, filters))
  ipcMain.handle(IPC.expensesCreate, (_e, input: ExpenseInput) => createExpense(db, input))
  ipcMain.handle(IPC.expensesUpdate, (_e, id: number, input: ExpenseInput) =>
    updateExpense(db, id, input)
  )
  ipcMain.handle(IPC.expensesDelete, (_e, id: number) => deleteExpense(db, id))
  ipcMain.handle(IPC.expensesCategories, () => expenseCategories(db))

  // --- Payments -----------------------------------------------------------
  ipcMain.handle(IPC.paymentsList, (_e, filters: PaymentFilters = {}) => listPayments(db, filters))
  ipcMain.handle(IPC.paymentsGet, (_e, id: number) => getPayment(db, id))
  ipcMain.handle(IPC.paymentsCreate, (_e, input: PaymentInput) => createPayment(db, input))
  ipcMain.handle(IPC.paymentsDelete, (_e, id: number) => deletePayment(db, id))
  ipcMain.handle(
    IPC.paymentsOpenDocuments,
    (_e, partyType: 'customer' | 'vendor', partyId: number) =>
      openDocumentsFor(db, partyType, partyId)
  )

  // --- Outstanding --------------------------------------------------------
  ipcMain.handle(IPC.outstandingReceivable, () => outstanding(db, 'in'))
  ipcMain.handle(IPC.outstandingPayable, () => outstanding(db, 'out'))

  // --- Analysis -----------------------------------------------------------
  ipcMain.handle(IPC.reportProfitLoss, (_e, fromDate: string, toDate: string) =>
    profitAndLoss(db, fromDate, toDate)
  )
  ipcMain.handle(IPC.reportRevenueByCustomer, (_e, fromDate: string, toDate: string) =>
    revenueByCustomer(db, fromDate, toDate)
  )
  ipcMain.handle(IPC.reportSpendByVendor, (_e, fromDate: string, toDate: string) =>
    spendByVendor(db, fromDate, toDate)
  )
  ipcMain.handle(IPC.reportCashflow, (_e, fromDate: string, toDate: string) =>
    cashflow(db, fromDate, toDate)
  )
}
