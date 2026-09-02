// Single source of truth for the local SQLite schema. Kept as a plain TS
// string (rather than a loaded .sql file) so it works identically whether
// imported from the bundled Electron main process or from the standalone
// `tsx` migration script.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS company_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  tagline TEXT,
  address_line1 TEXT,
  address_line2 TEXT,
  city TEXT,
  state TEXT NOT NULL,
  state_code TEXT NOT NULL,
  pincode TEXT,
  gstin TEXT,
  pan TEXT,
  email TEXT,
  phone TEXT,
  bank_name TEXT,
  bank_account_no TEXT,
  bank_ifsc TEXT,
  bank_branch TEXT,
  default_gst_rate REAL NOT NULL DEFAULT 18,
  next_invoice_no INTEGER NOT NULL DEFAULT 1,
  next_quotation_no INTEGER NOT NULL DEFAULT 1,
  invoice_prefix TEXT NOT NULL DEFAULT '',
  quotation_prefix TEXT NOT NULL DEFAULT 'QT-',
  gmail_address TEXT,
  gmail_app_password_enc BLOB,
  supabase_url TEXT,
  supabase_anon_key_enc BLOB,
  logo_image BLOB,
  signature_image BLOB,
  upi_qr_image BLOB,
  upi_id TEXT,
  show_upi_on_invoice INTEGER NOT NULL DEFAULT 1,
  backup_folder TEXT,
  auto_backup INTEGER NOT NULL DEFAULT 1,
  last_backup_at TEXT,
  excel_folder TEXT,
  excel_auto_import INTEGER NOT NULL DEFAULT 1,
  last_excel_import_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  gstin TEXT,
  address_line1 TEXT,
  address_line2 TEXT,
  city TEXT,
  state TEXT,
  state_code TEXT,
  pincode TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT,
  description TEXT NOT NULL,
  hsn_code TEXT,
  default_rate REAL,
  unit TEXT NOT NULL DEFAULT 'Nos',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_description ON products(description);

CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_no TEXT UNIQUE NOT NULL,
  quotation_date TEXT NOT NULL,
  valid_until TEXT,
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  customer_address TEXT,
  customer_gstin TEXT,
  subtotal REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  taxable_value REAL NOT NULL DEFAULT 0,
  cgst_rate REAL NOT NULL DEFAULT 0,
  cgst_amount REAL NOT NULL DEFAULT 0,
  sgst_rate REAL NOT NULL DEFAULT 0,
  sgst_amount REAL NOT NULL DEFAULT 0,
  igst_rate REAL NOT NULL DEFAULT 0,
  igst_amount REAL NOT NULL DEFAULT 0,
  freight_charges REAL NOT NULL DEFAULT 0,
  round_off REAL NOT NULL DEFAULT 0,
  net_total REAL NOT NULL DEFAULT 0,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  converted_invoice_id INTEGER REFERENCES invoices(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_quotations_customer ON quotations(customer_id);

CREATE TABLE IF NOT EXISTS quotation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  si_no INTEGER NOT NULL,
  description TEXT NOT NULL,
  hsn_code TEXT,
  qty REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'Nos',
  rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_quotation_items_quotation ON quotation_items(quotation_id);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no INTEGER UNIQUE NOT NULL,
  invoice_date TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  customer_address TEXT,
  customer_gstin TEXT,
  customer_state TEXT,
  customer_state_code TEXT,
  po_number TEXT,
  po_date TEXT,
  dc_number TEXT,
  dc_date TEXT,
  subtotal REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  taxable_value REAL NOT NULL DEFAULT 0,
  cgst_rate REAL NOT NULL DEFAULT 0,
  cgst_amount REAL NOT NULL DEFAULT 0,
  sgst_rate REAL NOT NULL DEFAULT 0,
  sgst_amount REAL NOT NULL DEFAULT 0,
  igst_rate REAL NOT NULL DEFAULT 0,
  igst_amount REAL NOT NULL DEFAULT 0,
  freight_charges REAL NOT NULL DEFAULT 0,
  round_off REAL NOT NULL DEFAULT 0,
  net_total REAL NOT NULL DEFAULT 0,
  amount_in_words TEXT,
  status TEXT NOT NULL DEFAULT 'issued',
  source TEXT NOT NULL DEFAULT 'app',
  quotation_id INTEGER REFERENCES quotations(id),
  email_sent_at TEXT,
  paid_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  si_no INTEGER NOT NULL,
  description TEXT NOT NULL,
  hsn_code TEXT,
  qty REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'Nos',
  rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);

CREATE TABLE IF NOT EXISTS sync_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  row_id INTEGER NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_pending ON sync_outbox(synced_at);

-- ---------------------------------------------------------------------------
-- Purchase side: who JKR buys from, what they bought, and what it cost.
-- Mirrors the sales side deliberately, so the two halves of the P&L are built
-- from the same shapes and the same GST split.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  gstin TEXT,
  address_line1 TEXT,
  address_line2 TEXT,
  city TEXT,
  state TEXT,
  state_code TEXT,
  pincode TEXT,
  phone TEXT,
  email TEXT,
  contact_person TEXT,
  -- What they supply, for grouping in reports: raw material, tooling,
  -- job work, utilities, services.
  category TEXT,
  payment_terms_days INTEGER NOT NULL DEFAULT 0,
  opening_balance REAL NOT NULL DEFAULT 0,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vendors_name ON vendors(name);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- The supplier's own bill number, so it is text and only unique per vendor.
  bill_no TEXT NOT NULL,
  bill_date TEXT NOT NULL,
  received_date TEXT,
  due_date TEXT,
  vendor_id INTEGER REFERENCES vendors(id),
  vendor_name TEXT NOT NULL,
  vendor_gstin TEXT,
  vendor_state_code TEXT,
  subtotal REAL NOT NULL DEFAULT 0,
  discount_amount REAL NOT NULL DEFAULT 0,
  taxable_value REAL NOT NULL DEFAULT 0,
  cgst_rate REAL NOT NULL DEFAULT 0,
  cgst_amount REAL NOT NULL DEFAULT 0,
  sgst_rate REAL NOT NULL DEFAULT 0,
  sgst_amount REAL NOT NULL DEFAULT 0,
  igst_rate REAL NOT NULL DEFAULT 0,
  igst_amount REAL NOT NULL DEFAULT 0,
  freight_charges REAL NOT NULL DEFAULT 0,
  round_off REAL NOT NULL DEFAULT 0,
  net_total REAL NOT NULL DEFAULT 0,
  -- Whether the GST on this bill can be claimed back. A blocked credit still
  -- belongs in the P&L as cost, so this is separate from the amounts.
  itc_eligible INTEGER NOT NULL DEFAULT 1,
  -- 'goods' feeds cost of materials; 'expense' feeds operating expenses.
  cost_type TEXT NOT NULL DEFAULT 'goods',
  category TEXT,
  status TEXT NOT NULL DEFAULT 'unpaid',
  source TEXT NOT NULL DEFAULT 'app',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (vendor_name, bill_no)
);
CREATE INDEX IF NOT EXISTS idx_purchases_vendor ON purchases(vendor_id);
CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(bill_date);
CREATE INDEX IF NOT EXISTS idx_purchases_status ON purchases(status);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  si_no INTEGER NOT NULL,
  description TEXT NOT NULL,
  hsn_code TEXT,
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'Nos',
  rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);

-- Costs with no supplier bill behind them: salaries, rent, power, bank
-- charges. Kept apart from purchases so the P&L can separate what was bought
-- to make the goods from what it costs to keep the doors open.
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_date TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  vendor_id INTEGER REFERENCES vendors(id),
  vendor_name TEXT,
  amount REAL NOT NULL DEFAULT 0,
  gst_amount REAL NOT NULL DEFAULT 0,
  itc_eligible INTEGER NOT NULL DEFAULT 0,
  payment_mode TEXT,
  reference TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);

-- ---------------------------------------------------------------------------
-- Money actually moving, in either direction.
--
-- A payment is recorded once and then allocated across one or more documents,
-- rather than being stored on the invoice itself. A single cheque routinely
-- settles three invoices and part of a fourth, and a customer just as often
-- pays half of one - neither fits a "paid" flag on the document.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 'in'  = received from a customer
  -- 'out' = paid to a vendor
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  payment_date TEXT NOT NULL,
  party_type TEXT NOT NULL CHECK (party_type IN ('customer', 'vendor')),
  party_id INTEGER,
  party_name TEXT NOT NULL,
  amount REAL NOT NULL,
  mode TEXT NOT NULL DEFAULT 'bank',
  reference TEXT,
  -- Bank charges or TDS withheld, so the allocated total can exceed the cash
  -- that actually landed without the books drifting.
  deduction_amount REAL NOT NULL DEFAULT 0,
  deduction_reason TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_party ON payments(party_type, party_id);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('invoice', 'purchase')),
  document_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  UNIQUE (payment_id, document_type, document_id)
);
CREATE INDEX IF NOT EXISTS idx_alloc_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_alloc_document ON payment_allocations(document_type, document_id);


CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`
