import type {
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
  SyncStatus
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
    savePdf(id: number): Promise<string | null>
    print(id: number): Promise<void>
    email(input: EmailInput): Promise<ActionResult>
  }
  quotations: {
    list(search?: string): Promise<Quotation[]>
    get(id: number): Promise<Quotation | null>
    create(input: QuotationFormInput): Promise<Quotation>
    update(id: number, input: QuotationFormInput): Promise<Quotation>
    setStatus(id: number, status: DocStatus): Promise<Quotation>
    convertToInvoice(id: number): Promise<Invoice>
    savePdf(id: number): Promise<string | null>
    print(id: number): Promise<void>
    email(input: EmailInput): Promise<ActionResult>
  }
  reports: {
    dashboard(): Promise<DashboardSummary>
    monthlySales(year: number): Promise<MonthlySalesRow[]>
    gstSummary(year: number): Promise<GstSummaryRow[]>
    hsnSummary(input: { fromDate: string; toDate: string }): Promise<HsnSummaryRow[]>
    customerLedger(customerId: number): Promise<CustomerLedgerEntry[]>
    outstanding(): Promise<OutstandingInvoiceRow[]>
    exportSalesRegisterCsv(year: number): Promise<string | null>
  }
  sync: {
    status(): Promise<SyncStatus>
    now(): Promise<{ synced: number; error: string | null }>
  }
}
