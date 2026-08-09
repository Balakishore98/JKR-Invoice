import type Database from 'better-sqlite3'
import type { CompanySettings } from '@shared/types'
import type { SettingsUpdateInput } from '@shared/api'

export type { SettingsUpdateInput }

interface SettingsRow {
  id: 1
  name: string
  tagline: string | null
  address_line1: string | null
  address_line2: string | null
  city: string | null
  state: string
  state_code: string
  pincode: string | null
  gstin: string | null
  pan: string | null
  email: string | null
  phone: string | null
  bank_name: string | null
  bank_account_no: string | null
  bank_ifsc: string | null
  bank_branch: string | null
  default_gst_rate: number
  next_invoice_no: number
  next_quotation_no: number
  invoice_prefix: string
  quotation_prefix: string
  gmail_address: string | null
  gmail_app_password_enc: Buffer | null
  supabase_url: string | null
  supabase_anon_key_enc: Buffer | null
}

function toCompanySettings(row: SettingsRow): CompanySettings {
  return {
    id: 1,
    name: row.name,
    tagline: row.tagline,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    state: row.state,
    stateCode: row.state_code,
    pincode: row.pincode,
    gstin: row.gstin,
    pan: row.pan,
    email: row.email,
    phone: row.phone,
    bankName: row.bank_name,
    bankAccountNo: row.bank_account_no,
    bankIfsc: row.bank_ifsc,
    bankBranch: row.bank_branch,
    defaultGstRate: row.default_gst_rate,
    nextInvoiceNo: row.next_invoice_no,
    nextQuotationNo: row.next_quotation_no,
    invoicePrefix: row.invoice_prefix,
    quotationPrefix: row.quotation_prefix,
    gmailAddress: row.gmail_address,
    hasGmailAppPassword: !!row.gmail_app_password_enc,
    supabaseUrl: row.supabase_url,
    hasSupabaseKey: !!row.supabase_anon_key_enc
  }
}

export function getSettings(db: Database.Database): CompanySettings {
  const row = db.prepare('SELECT * FROM company_settings WHERE id = 1').get() as SettingsRow
  return toCompanySettings(row)
}

const FIELD_TO_COLUMN: Record<string, string> = {
  name: 'name',
  tagline: 'tagline',
  addressLine1: 'address_line1',
  addressLine2: 'address_line2',
  city: 'city',
  state: 'state',
  stateCode: 'state_code',
  pincode: 'pincode',
  gstin: 'gstin',
  pan: 'pan',
  email: 'email',
  phone: 'phone',
  bankName: 'bank_name',
  bankAccountNo: 'bank_account_no',
  bankIfsc: 'bank_ifsc',
  bankBranch: 'bank_branch',
  defaultGstRate: 'default_gst_rate',
  invoicePrefix: 'invoice_prefix',
  quotationPrefix: 'quotation_prefix',
  gmailAddress: 'gmail_address',
  supabaseUrl: 'supabase_url'
}

export function updateSettings(db: Database.Database, input: SettingsUpdateInput): CompanySettings {
  const entries = Object.entries(input).filter(([key]) => key in FIELD_TO_COLUMN)
  if (entries.length > 0) {
    const setClause = entries.map(([key]) => `${FIELD_TO_COLUMN[key]} = @${key}`).join(', ')
    db.prepare(
      `UPDATE company_settings SET ${setClause}, updated_at = datetime('now') WHERE id = 1`
    ).run(input)
  }
  return getSettings(db)
}

/** Encrypted blobs are written separately since callers pass already-encrypted buffers. */
export function setGmailAppPasswordEnc(db: Database.Database, enc: Buffer | null): void {
  db.prepare('UPDATE company_settings SET gmail_app_password_enc = ? WHERE id = 1').run(enc)
}

export function getGmailAppPasswordEnc(db: Database.Database): Buffer | null {
  const row = db
    .prepare('SELECT gmail_app_password_enc as enc FROM company_settings WHERE id = 1')
    .get() as { enc: Buffer | null }
  return row.enc
}

export function setSupabaseAnonKeyEnc(db: Database.Database, enc: Buffer | null): void {
  db.prepare('UPDATE company_settings SET supabase_anon_key_enc = ? WHERE id = 1').run(enc)
}

export function getSupabaseAnonKeyEnc(db: Database.Database): Buffer | null {
  const row = db
    .prepare('SELECT supabase_anon_key_enc as enc FROM company_settings WHERE id = 1')
    .get() as { enc: Buffer | null }
  return row.enc
}
