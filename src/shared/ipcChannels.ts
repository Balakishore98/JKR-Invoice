export const IPC = {
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsSetGmailAppPassword: 'settings:setGmailAppPassword',
  settingsTestGmail: 'settings:testGmail',
  settingsSetSupabaseConfig: 'settings:setSupabaseConfig',

  customersList: 'customers:list',
  customersGet: 'customers:get',
  customersCreate: 'customers:create',
  customersUpdate: 'customers:update',
  customersDeactivate: 'customers:deactivate',

  productsList: 'products:list',
  productsCreate: 'products:create',
  productsUpdate: 'products:update',
  productsDelete: 'products:delete',

  invoicesList: 'invoices:list',
  invoicesGet: 'invoices:get',
  invoicesCreate: 'invoices:create',
  invoicesUpdate: 'invoices:update',
  invoicesSetStatus: 'invoices:setStatus',
  invoicesSavePdf: 'invoices:savePdf',
  invoicesPrint: 'invoices:print',
  invoicesEmail: 'invoices:email',

  quotationsList: 'quotations:list',
  quotationsGet: 'quotations:get',
  quotationsCreate: 'quotations:create',
  quotationsUpdate: 'quotations:update',
  quotationsSetStatus: 'quotations:setStatus',
  quotationsConvertToInvoice: 'quotations:convertToInvoice',
  quotationsSavePdf: 'quotations:savePdf',
  quotationsPrint: 'quotations:print',
  quotationsEmail: 'quotations:email',

  reportsDashboard: 'reports:dashboard',
  reportsMonthlySales: 'reports:monthlySales',
  reportsGstSummary: 'reports:gstSummary',
  reportsHsnSummary: 'reports:hsnSummary',
  reportsCustomerLedger: 'reports:customerLedger',
  reportsOutstanding: 'reports:outstanding',
  reportsExportSalesRegisterCsv: 'reports:exportSalesRegisterCsv',

  syncStatus: 'sync:status',
  syncNow: 'sync:now'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
