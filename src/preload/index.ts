import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipcChannels'
import type { JkrApi } from '@shared/api'
import type { UpdateStatus } from '@shared/types'

const api: JkrApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (input) => ipcRenderer.invoke(IPC.settingsUpdate, input),
    setGmailAppPassword: (input) => ipcRenderer.invoke(IPC.settingsSetGmailAppPassword, input),
    testGmail: () => ipcRenderer.invoke(IPC.settingsTestGmail),
    setSupabaseConfig: (input) => ipcRenderer.invoke(IPC.settingsSetSupabaseConfig, input),
    getImages: () => ipcRenderer.invoke(IPC.settingsGetImages),
    uploadImage: (kind) => ipcRenderer.invoke(IPC.settingsUploadImage, kind),
    removeImage: (kind) => ipcRenderer.invoke(IPC.settingsRemoveImage, kind)
  },
  customers: {
    list: (search) => ipcRenderer.invoke(IPC.customersList, search),
    get: (id) => ipcRenderer.invoke(IPC.customersGet, id),
    create: (input) => ipcRenderer.invoke(IPC.customersCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.customersUpdate, { id, input }),
    deactivate: (id) => ipcRenderer.invoke(IPC.customersDeactivate, id)
  },
  products: {
    list: (search) => ipcRenderer.invoke(IPC.productsList, search),
    create: (input) => ipcRenderer.invoke(IPC.productsCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.productsUpdate, { id, input }),
    delete: (id) => ipcRenderer.invoke(IPC.productsDelete, id)
  },
  invoices: {
    list: (filters) => ipcRenderer.invoke(IPC.invoicesList, filters ?? {}),
    get: (id) => ipcRenderer.invoke(IPC.invoicesGet, id),
    create: (input) => ipcRenderer.invoke(IPC.invoicesCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.invoicesUpdate, { id, input }),
    setStatus: (id, status) => ipcRenderer.invoke(IPC.invoicesSetStatus, { id, status }),
    delete: (id) => ipcRenderer.invoke(IPC.invoicesDelete, id),
    savePdf: (id) => ipcRenderer.invoke(IPC.invoicesSavePdf, id),
    print: (id) => ipcRenderer.invoke(IPC.invoicesPrint, id),
    email: (input) => ipcRenderer.invoke(IPC.invoicesEmail, input)
  },
  quotations: {
    list: (filters) => ipcRenderer.invoke(IPC.quotationsList, filters ?? {}),
    get: (id) => ipcRenderer.invoke(IPC.quotationsGet, id),
    create: (input) => ipcRenderer.invoke(IPC.quotationsCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.quotationsUpdate, { id, input }),
    setStatus: (id, status) => ipcRenderer.invoke(IPC.quotationsSetStatus, { id, status }),
    convertToInvoice: (id) => ipcRenderer.invoke(IPC.quotationsConvertToInvoice, id),
    delete: (id) => ipcRenderer.invoke(IPC.quotationsDelete, id),
    savePdf: (id) => ipcRenderer.invoke(IPC.quotationsSavePdf, id),
    print: (id) => ipcRenderer.invoke(IPC.quotationsPrint, id),
    email: (input) => ipcRenderer.invoke(IPC.quotationsEmail, input)
  },
  reports: {
    dashboard: () => ipcRenderer.invoke(IPC.reportsDashboard),
    monthlySales: (input) => ipcRenderer.invoke(IPC.reportsMonthlySales, input),
    gstSummary: (input) => ipcRenderer.invoke(IPC.reportsGstSummary, input),
    hsnSummary: (input) => ipcRenderer.invoke(IPC.reportsHsnSummary, input),
    customerLedger: (customerId) => ipcRenderer.invoke(IPC.reportsCustomerLedger, customerId),
    outstanding: () => ipcRenderer.invoke(IPC.reportsOutstanding),
    invoiceRegister: (input) => ipcRenderer.invoke(IPC.reportsInvoiceRegister, input),
    export: (input) => ipcRenderer.invoke(IPC.reportsExport, input)
  },
  sync: {
    status: () => ipcRenderer.invoke(IPC.syncStatus),
    now: () => ipcRenderer.invoke(IPC.syncNow)
  },
  backup: {
    status: () => ipcRenderer.invoke(IPC.backupStatus),
    chooseFolder: () => ipcRenderer.invoke(IPC.backupChooseFolder),
    backupNow: () => ipcRenderer.invoke(IPC.backupNow),
    inspect: () => ipcRenderer.invoke(IPC.backupInspect),
    restore: (file) => ipcRenderer.invoke(IPC.backupRestore, file),
    revealFolder: () => ipcRenderer.invoke(IPC.backupReveal)
  },
  excelImport: {
    status: () => ipcRenderer.invoke(IPC.excelImportStatus),
    chooseFolder: () => ipcRenderer.invoke(IPC.excelImportChooseFolder),
    run: (dryRun?: boolean) => ipcRenderer.invoke(IPC.excelImportRun, dryRun),
    setAuto: (enabled: boolean) => ipcRenderer.invoke(IPC.excelImportSetAuto, enabled),
    revealFolder: () => ipcRenderer.invoke(IPC.excelImportReveal)
  },
  vendors: {
    list: (search) => ipcRenderer.invoke(IPC.vendorsList, search),
    get: (id) => ipcRenderer.invoke(IPC.vendorsGet, id),
    create: (input) => ipcRenderer.invoke(IPC.vendorsCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.vendorsUpdate, id, input),
    deactivate: (id) => ipcRenderer.invoke(IPC.vendorsDeactivate, id)
  },
  purchases: {
    list: (filters) => ipcRenderer.invoke(IPC.purchasesList, filters),
    get: (id) => ipcRenderer.invoke(IPC.purchasesGet, id),
    create: (input) => ipcRenderer.invoke(IPC.purchasesCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.purchasesUpdate, id, input),
    remove: (id) => ipcRenderer.invoke(IPC.purchasesDelete, id),
    categories: () => ipcRenderer.invoke(IPC.purchasesCategories)
  },
  expenses: {
    list: (filters) => ipcRenderer.invoke(IPC.expensesList, filters),
    create: (input) => ipcRenderer.invoke(IPC.expensesCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.expensesUpdate, id, input),
    remove: (id) => ipcRenderer.invoke(IPC.expensesDelete, id),
    categories: () => ipcRenderer.invoke(IPC.expensesCategories)
  },
  payments: {
    list: (filters) => ipcRenderer.invoke(IPC.paymentsList, filters),
    get: (id) => ipcRenderer.invoke(IPC.paymentsGet, id),
    create: (input) => ipcRenderer.invoke(IPC.paymentsCreate, input),
    remove: (id) => ipcRenderer.invoke(IPC.paymentsDelete, id),
    openDocuments: (partyType, partyId) =>
      ipcRenderer.invoke(IPC.paymentsOpenDocuments, partyType, partyId)
  },
  outstanding: {
    receivable: () => ipcRenderer.invoke(IPC.outstandingReceivable),
    payable: () => ipcRenderer.invoke(IPC.outstandingPayable)
  },
  analysis: {
    profitLoss: (from, to) => ipcRenderer.invoke(IPC.reportProfitLoss, from, to),
    revenueByCustomer: (from, to) => ipcRenderer.invoke(IPC.reportRevenueByCustomer, from, to),
    spendByVendor: (from, to) => ipcRenderer.invoke(IPC.reportSpendByVendor, from, to),
    cashflow: (from, to) => ipcRenderer.invoke(IPC.reportCashflow, from, to)
  },
  updates: {
    status: () => ipcRenderer.invoke(IPC.updateStatus),
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    download: () => ipcRenderer.invoke(IPC.updateDownload),
    install: () => ipcRenderer.invoke(IPC.updateInstall),
    onStatus: (callback) => {
      const listener = (_event: unknown, status: UpdateStatus): void => callback(status)
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.removeListener('update:status', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
