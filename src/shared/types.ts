export interface CompanySettings {
  id: 1
  name: string
  tagline: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string
  stateCode: string
  pincode: string | null
  gstin: string | null
  pan: string | null
  email: string | null
  phone: string | null
  bankName: string | null
  bankAccountNo: string | null
  bankIfsc: string | null
  bankBranch: string | null
  defaultGstRate: number
  nextInvoiceNo: number
  nextQuotationNo: number
  invoicePrefix: string
  quotationPrefix: string
  gmailAddress: string | null
  hasGmailAppPassword: boolean
  supabaseUrl: string | null
  hasSupabaseKey: boolean
  upiId: string | null
  showUpiOnInvoice: boolean
  hasLogoImage: boolean
  hasSignatureImage: boolean
  hasUpiQrImage: boolean
  backupFolder: string | null
  autoBackup: boolean
  lastBackupAt: string | null
  excelFolder: string | null
  excelAutoImport: boolean
  lastExcelImportAt: string | null
}

export interface BackupFile {
  path: string
  name: string
  sizeBytes: number
  takenAt: string
  invoiceCount: number | null
}

export interface BackupStatus {
  folder: string
  autoBackup: boolean
  lastBackupAt: string | null
  backups: BackupFile[]
  /** Row counts in the live database, so a backup can be sanity-checked. */
  liveInvoiceCount: number
  liveCustomerCount: number
}

/** One invoice the Excel importer added. */
export interface ImportedInvoice {
  invoiceNo: number
  date: string
  customerName: string
  netTotal: number
  file: string
  sheet: string
}

/** A sheet the importer deliberately declined, with the reason shown to the user. */
export interface ImportSkip {
  invoiceNo: number
  reason: string
  file: string
  sheet: string
}

export interface ImportResult {
  folder: string
  ok: boolean
  message: string
  filesScanned: number
  imported: ImportedInvoice[]
  skipped: ImportSkip[]
  counterMovedTo: number | null
}

export interface ExcelImportStatus {
  folder: string
  folderExists: boolean
  autoImport: boolean
  lastImportAt: string | null
}

/** Images the user uploads in Settings and that appear on printed documents. */
export type BrandImageKind = 'logo' | 'signature' | 'upiQr'

export interface BrandImages {
  logo: string | null
  signature: string | null
  upiQr: string | null
}

export interface Customer {
  id: number
  name: string
  gstin: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  stateCode: string | null
  pincode: string | null
  phone: string | null
  email: string | null
  notes: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type CustomerInput = Omit<Customer, 'id' | 'createdAt' | 'updatedAt'>

export interface Product {
  id: number
  category: string | null
  description: string
  hsnCode: string | null
  defaultRate: number | null
  unit: string
}

export type ProductInput = Omit<Product, 'id'>

export interface LineItem {
  id?: number
  siNo: number
  description: string
  hsnCode: string | null
  qty: number
  unit: string
  rate: number
  amount: number
}

export type DocStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'rejected'
  | 'converted'
  | 'issued'
  | 'paid'
  | 'overdue'
  | 'cancelled'

export interface TaxBreakup {
  /** Sum of line items only, before discount/freight. Matches "SALES VAL." in the old register. */
  subtotal: number
  /** Flat amount deducted before GST (the "LESS: DISCOUNT" line). */
  discountAmount: number
  /** subtotal - discount + freight - the value GST is actually charged on. */
  taxableValue: number
  cgstRate: number
  cgstAmount: number
  sgstRate: number
  sgstAmount: number
  igstRate: number
  igstAmount: number
  freightCharges: number
  roundOff: number
  netTotal: number
}

export interface Quotation extends TaxBreakup {
  id: number
  quotationNo: string
  quotationDate: string
  validUntil: string | null
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  notes: string | null
  status: DocStatus
  convertedInvoiceId: number | null
  items: LineItem[]
  createdAt: string
  updatedAt: string
}

export type QuotationInput = Omit<
  Quotation,
  'id' | 'createdAt' | 'updatedAt' | 'quotationNo' | 'convertedInvoiceId'
>

export interface Invoice extends TaxBreakup {
  id: number
  invoiceNo: number
  invoiceDate: string
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  customerState: string | null
  customerStateCode: string | null
  poNumber: string | null
  poDate: string | null
  dcNumber: string | null
  dcDate: string | null
  amountInWords: string
  status: DocStatus
  source: 'app' | 'legacy_import'
  quotationId: number | null
  emailSentAt: string | null
  paidAt: string | null
  notes: string | null
  items: LineItem[]
  createdAt: string
  updatedAt: string
}

export type InvoiceInput = Omit<
  Invoice,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'invoiceNo'
  | 'amountInWords'
  | 'source'
  | 'emailSentAt'
  | 'paidAt'
>

export interface MonthlySalesRow {
  month: string
  invoiceCount: number
  salesValue: number
  cgst: number
  sgst: number
  igst: number
  freight: number
  netTotal: number
}

export interface GstSummaryRow {
  month: string
  taxableValue: number
  cgst: number
  sgst: number
  igst: number
  total: number
}

export interface HsnSummaryRow {
  hsnCode: string
  description: string
  qty: number
  taxableValue: number
  cgst: number
  sgst: number
  igst: number
}

export interface CustomerLedgerEntry {
  invoiceId: number
  invoiceNo: number
  invoiceDate: string
  netTotal: number
  status: DocStatus
}

export interface DashboardSummary {
  currentMonthRevenue: number
  currentMonthInvoiceCount: number
  /** Last month up to the same day, so a part-finished month compares fairly. */
  previousMonthToDateRevenue: number
  outstandingAmount: number
  outstandingCount: number
  revenueByMonth: { month: string; total: number }[]
  topCustomers: { customerName: string; total: number }[]
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error'
  currentVersion: string
  availableVersion: string | null
  percent: number
  message: string
  /** False in development, where there is no update feed to talk to. */
  supported: boolean
}

export interface SyncStatus {
  configured: boolean
  pendingCount: number
  lastSyncedAt: string | null
  lastError: string | null
  online: boolean
}

export interface MigrationReportRow {
  file: string
  sheet: string
  status: 'imported' | 'skipped' | 'error' | 'duplicate'
  invoiceNo?: number | string
  message?: string
}

export interface MigrationReport {
  startedAt: string
  finishedAt: string
  customersImported: number
  productsImported: number
  invoicesImported: number
  invoicesSkipped: number
  discrepancies: { month: string; registerTotal: number; importedTotal: number }[]
  rows: MigrationReportRow[]
}
