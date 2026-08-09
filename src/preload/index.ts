import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipcChannels'
import type { JkrApi } from '@shared/api'

const api: JkrApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (input) => ipcRenderer.invoke(IPC.settingsUpdate, input),
    setGmailAppPassword: (input) => ipcRenderer.invoke(IPC.settingsSetGmailAppPassword, input),
    testGmail: () => ipcRenderer.invoke(IPC.settingsTestGmail),
    setSupabaseConfig: (input) => ipcRenderer.invoke(IPC.settingsSetSupabaseConfig, input)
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
    savePdf: (id) => ipcRenderer.invoke(IPC.invoicesSavePdf, id),
    print: (id) => ipcRenderer.invoke(IPC.invoicesPrint, id),
    email: (input) => ipcRenderer.invoke(IPC.invoicesEmail, input)
  },
  quotations: {
    list: (search) => ipcRenderer.invoke(IPC.quotationsList, search),
    get: (id) => ipcRenderer.invoke(IPC.quotationsGet, id),
    create: (input) => ipcRenderer.invoke(IPC.quotationsCreate, input),
    update: (id, input) => ipcRenderer.invoke(IPC.quotationsUpdate, { id, input }),
    setStatus: (id, status) => ipcRenderer.invoke(IPC.quotationsSetStatus, { id, status }),
    convertToInvoice: (id) => ipcRenderer.invoke(IPC.quotationsConvertToInvoice, id),
    savePdf: (id) => ipcRenderer.invoke(IPC.quotationsSavePdf, id),
    print: (id) => ipcRenderer.invoke(IPC.quotationsPrint, id),
    email: (input) => ipcRenderer.invoke(IPC.quotationsEmail, input)
  },
  reports: {
    dashboard: () => ipcRenderer.invoke(IPC.reportsDashboard),
    monthlySales: (year) => ipcRenderer.invoke(IPC.reportsMonthlySales, year),
    gstSummary: (year) => ipcRenderer.invoke(IPC.reportsGstSummary, year),
    hsnSummary: (input) => ipcRenderer.invoke(IPC.reportsHsnSummary, input),
    customerLedger: (customerId) => ipcRenderer.invoke(IPC.reportsCustomerLedger, customerId),
    outstanding: () => ipcRenderer.invoke(IPC.reportsOutstanding),
    exportSalesRegisterCsv: (year) => ipcRenderer.invoke(IPC.reportsExportSalesRegisterCsv, year)
  },
  sync: {
    status: () => ipcRenderer.invoke(IPC.syncStatus),
    now: () => ipcRenderer.invoke(IPC.syncNow)
  }
}

contextBridge.exposeInMainWorld('api', api)
