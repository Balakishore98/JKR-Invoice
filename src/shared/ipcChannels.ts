export const IPC = {
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsSetGmailAppPassword: 'settings:setGmailAppPassword',
  settingsTestGmail: 'settings:testGmail',
  settingsSetSupabaseConfig: 'settings:setSupabaseConfig',
  settingsGetImages: 'settings:getImages',
  settingsUploadImage: 'settings:uploadImage',
  settingsRemoveImage: 'settings:removeImage',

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
  invoicesDelete: 'invoices:delete',
  invoicesSavePdf: 'invoices:savePdf',
  invoicesPrint: 'invoices:print',
  invoicesEmail: 'invoices:email',

  quotationsList: 'quotations:list',
  quotationsGet: 'quotations:get',
  quotationsCreate: 'quotations:create',
  quotationsUpdate: 'quotations:update',
  quotationsSetStatus: 'quotations:setStatus',
  quotationsConvertToInvoice: 'quotations:convertToInvoice',
  quotationsDelete: 'quotations:delete',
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
  reportsExport: 'reports:export',
  reportsInvoiceRegister: 'reports:invoiceRegister',

  backupStatus: 'backup:status',
  backupChooseFolder: 'backup:chooseFolder',
  backupNow: 'backup:now',
  backupInspect: 'backup:inspect',
  backupRestore: 'backup:restore',
  backupReveal: 'backup:reveal',

  updateStatus: 'update:getStatus',
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',

  syncStatus: 'sync:status',
  syncNow: 'sync:now'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
