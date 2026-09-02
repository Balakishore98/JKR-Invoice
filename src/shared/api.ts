import type {
  BackupFile,
  AgeingSummary,
  BackupStatus,
  CostType,
  ExcelImportStatus,
  Expense,
  ExpenseInput,
  ImportResult,
  OutstandingRow,
  Payment,
  PaymentInput,
  ProfitLossReport,
  Purchase,
  PurchaseInput,
  Vendor,
  VendorInput,
  BrandImageKind,
  BrandImages,
  CompanySettings,
  Customer,
  CustomerLedgerEntry,
  CustomerInput,
  DashboardSummary,
  DocStatus,
  GstSummaryRow,
  HsnSummaryRow,
  Invoice,
  LineItem,
  MonthlySalesRow,
  Product,
  ProductInput,
  Quotation,
  SyncStatus,
  UpdateStatus
} from './types'

export interface InvoiceFormInput {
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
  freightCharges: number
  discountAmount: number
  gstRate?: number
  notes: string | null
  items: LineItem[]
  status?: DocStatus
  quotationId?: number | null
}

export interface QuotationFormInput {
  quotationDate: string
  validUntil: string | null
  customerId: number | null
  customerName: string
  customerAddress: string | null
  customerGstin: string | null
  customerStateCode: string | null
  freightCharges: number
  discountAmount: number
  gstRate?: number
  notes: string | null
  items: LineItem[]
}

export interface SettingsUpdateInput {
  name?: string
  tagline?: string | null
  addressLine1?: string | null
  addressLine2?: string | null
  city?: string | null
  state?: string
  stateCode?: string
  pincode?: string | null
  gstin?: string | null
  pan?: string | null
  email?: string | null
  phone?: string | null
  bankName?: string | null
  bankAccountNo?: string | null
  bankIfsc?: string | null
  bankBranch?: string | null
  defaultGstRate?: number
  invoicePrefix?: string
  quotationPrefix?: string
  gmailAddress?: string | null
  supabaseUrl?: string | null
  upiId?: string | null
  showUpiOnInvoice?: boolean
  backupFolder?: string | null
  autoBackup?: boolean
  excelFolder?: string | null
  excelAutoImport?: boolean
}

export interface PurchaseFilters {
  search?: string
  vendorId?: number
  fromDate?: string
  toDate?: string
  status?: string
  costType?: CostType
}

export interface ExpenseFilters {
  search?: string
  category?: string
  fromDate?: string
  toDate?: string
}

export interface PaymentFilters {
  direction?: 'in' | 'out'
  partyType?: 'customer' | 'vendor'
  partyId?: number
  fromDate?: string
  toDate?: string
  search?: string
}

export interface QuotationFilters {
  search?: string
  status?: DocStatus
  customerId?: number
  fromDate?: string
  toDate?: string
}

export interface InvoiceFilters {
  search?: string
  status?: DocStatus
  customerId?: number
  fromDate?: string
  toDate?: string
  limit?: number
}

export interface ActionResult {
  ok: boolean
  message: string
}

export interface OutstandingInvoiceRow {
  id: number
  invoiceNo: number
  invoiceDate: string
  customerName: string
  netTotal: number
  status: DocStatus
}

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'

export interface ExportColumn {
  key: string
  label: string
  numeric?: boolean
  /** A count rather than money — rendered without decimal places. */
  integer?: boolean
}

export interface ExportPayload {
  title: string
  subtitle?: string
  columns: ExportColumn[]
  rows: Record<string, unknown>[]
  totalKeys?: string[]
}

export interface ReportExportRequest {
  request: ExportPayload
  format: ExportFormat
  suggestedName: string
}

export interface InvoiceRegisterRow {
  invoiceNo: number
  invoiceDate: string
  customerName: string
  customerGstin: string | null
  freight: number
  salesValue: number
  discount: number
  taxableValue: number
  cgst: number
  sgst: number
  igst: number
  netTotal: number
  status: string
}

export interface EmailInput {
  id: number
  to: string
  subject?: string
  message?: string
}

export interface JkrApi {
  settings: {
    get(): Promise<CompanySettings>
    update(input: SettingsUpdateInput): Promise<CompanySettings>
    setGmailAppPassword(input: {
      gmailAddress: string
      appPassword: string
    }): Promise<CompanySettings>
    testGmail(): Promise<ActionResult>
    setSupabaseConfig(input: { url: string; anonKey: string }): Promise<CompanySettings>
    getImages(): Promise<BrandImages>
    /** Opens a file picker and stores the chosen image. Returns null if cancelled. */
    uploadImage(kind: BrandImageKind): Promise<BrandImages | null>
    removeImage(kind: BrandImageKind): Promise<BrandImages>
  }
  customers: {
    list(search?: string): Promise<Customer[]>
    get(id: number): Promise<Customer | null>
    create(input: CustomerInput): Promise<Customer>
    update(id: number, input: Partial<CustomerInput>): Promise<Customer>
    deactivate(id: number): Promise<void>
  }
  products: {
    list(search?: string): Promise<Product[]>
    create(input: ProductInput): Promise<Product>
    update(id: number, input: Partial<ProductInput>): Promise<Product>
    delete(id: number): Promise<void>
  }
  invoices: {
    list(filters?: InvoiceFilters): Promise<Invoice[]>
    get(id: number): Promise<Invoice | null>
    create(input: InvoiceFormInput): Promise<Invoice>
    update(id: number, input: InvoiceFormInput): Promise<Invoice>
    setStatus(id: number, status: DocStatus): Promise<Invoice>
    delete(id: number): Promise<void>
    savePdf(id: number): Promise<string | null>
    print(id: number): Promise<void>
    email(input: EmailInput): Promise<ActionResult>
  }
  quotations: {
    list(filters?: QuotationFilters): Promise<Quotation[]>
    get(id: number): Promise<Quotation | null>
    create(input: QuotationFormInput): Promise<Quotation>
    update(id: number, input: QuotationFormInput): Promise<Quotation>
    setStatus(id: number, status: DocStatus): Promise<Quotation>
    convertToInvoice(id: number): Promise<Invoice>
    delete(id: number): Promise<void>
    savePdf(id: number): Promise<string | null>
    print(id: number): Promise<void>
    email(input: EmailInput): Promise<ActionResult>
  }
  reports: {
    dashboard(): Promise<DashboardSummary>
    monthlySales(input: { fromDate: string; toDate: string }): Promise<MonthlySalesRow[]>
    gstSummary(input: { fromDate: string; toDate: string }): Promise<GstSummaryRow[]>
    hsnSummary(input: { fromDate: string; toDate: string }): Promise<HsnSummaryRow[]>
    customerLedger(customerId: number): Promise<CustomerLedgerEntry[]>
    outstanding(): Promise<OutstandingInvoiceRow[]>
    invoiceRegister(input: { fromDate: string; toDate: string }): Promise<InvoiceRegisterRow[]>
    /** Writes the rows currently on screen to a file. Returns null if cancelled. */
    export(input: ReportExportRequest): Promise<string | null>
  }
  sync: {
    status(): Promise<SyncStatus>
    now(): Promise<{ synced: number; error: string | null }>
  }
  backup: {
    status(): Promise<BackupStatus>
    chooseFolder(): Promise<string | null>
    backupNow(): Promise<BackupFile>
    /** Opens a file picker and reports what the chosen file contains. */
    inspect(): Promise<{ ok: boolean; message: string; file?: string }>
    /** Replaces the live database and relaunches the app. */
    restore(file: string): Promise<void>
    revealFolder(): Promise<void>
  }
  vendors: {
    list(search?: string): Promise<Vendor[]>
    get(id: number): Promise<Vendor | null>
    create(input: VendorInput): Promise<Vendor>
    update(id: number, input: VendorInput): Promise<Vendor>
    /** Vendors are deactivated, never deleted - their bills must keep resolving. */
    deactivate(id: number): Promise<void>
  }
  purchases: {
    list(filters?: PurchaseFilters): Promise<Purchase[]>
    get(id: number): Promise<Purchase | null>
    create(input: PurchaseInput): Promise<Purchase>
    update(id: number, input: PurchaseInput): Promise<Purchase>
    remove(id: number): Promise<void>
    categories(): Promise<string[]>
  }
  expenses: {
    list(filters?: ExpenseFilters): Promise<Expense[]>
    create(input: ExpenseInput): Promise<Expense>
    update(id: number, input: ExpenseInput): Promise<Expense>
    remove(id: number): Promise<void>
    categories(): Promise<string[]>
  }
  payments: {
    list(filters?: PaymentFilters): Promise<Payment[]>
    get(id: number): Promise<Payment | null>
    /** Refuses to allocate more than a document actually owes. */
    create(input: PaymentInput): Promise<Payment>
    remove(id: number): Promise<void>
    openDocuments(partyType: 'customer' | 'vendor', partyId: number): Promise<OutstandingRow[]>
  }
  outstanding: {
    receivable(): Promise<AgeingSummary>
    payable(): Promise<AgeingSummary>
  }
  analysis: {
    profitLoss(fromDate: string, toDate: string): Promise<ProfitLossReport>
    revenueByCustomer(
      fromDate: string,
      toDate: string
    ): Promise<
      { customerId: number | null; customerName: string; invoiceCount: number; revenue: number; share: number }[]
    >
    spendByVendor(
      fromDate: string,
      toDate: string
    ): Promise<
      { vendorId: number | null; vendorName: string; billCount: number; spend: number; share: number }[]
    >
    cashflow(
      fromDate: string,
      toDate: string
    ): Promise<{ month: string; received: number; paid: number; net: number }[]>
  }
  excelImport: {
    status(): Promise<ExcelImportStatus>
    chooseFolder(): Promise<string | null>
    /** Scans the Excel folder and adds any invoice the database lacks. */
    run(dryRun?: boolean): Promise<ImportResult>
    setAuto(enabled: boolean): Promise<boolean>
    revealFolder(): Promise<void>
  }
  updates: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    download(): Promise<UpdateStatus>
    install(): Promise<void>
    /** Subscribe to progress. Returns an unsubscribe function. */
    onStatus(callback: (status: UpdateStatus) => void): () => void
  }
}
