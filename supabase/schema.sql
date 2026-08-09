-- JKR Engineering - Billing Software
-- Cloud mirror schema for Supabase Postgres.
--
-- The desktop app keeps SQLite on the PC as the source of truth so it works
-- with no internet. Every local write is queued and pushed here when a
-- connection is available, giving an off-site backup and a base for a future
-- read-only web/mobile view.
--
-- Apply once via the Supabase SQL Editor (Dashboard -> SQL Editor -> New query).

create table if not exists customers (
  id                bigint primary key,
  name              text not null,
  gstin             text,
  address_line1     text,
  address_line2     text,
  city              text,
  state             text,
  state_code        text,
  pincode           text,
  phone             text,
  email             text,
  notes             text,
  is_active         boolean not null default true,
  created_at        timestamptz,
  updated_at        timestamptz
);
create index if not exists idx_customers_name on customers (name);

create table if not exists products (
  id                bigint primary key,
  category          text,
  description       text not null,
  hsn_code          text,
  default_rate      numeric(14, 2),
  unit              text not null default 'Nos'
);
create index if not exists idx_products_description on products (description);

create table if not exists quotations (
  id                    bigint primary key,
  quotation_no          text unique not null,
  quotation_date        date not null,
  valid_until           date,
  customer_id           bigint references customers (id),
  customer_name         text not null,
  customer_address      text,
  customer_gstin        text,
  subtotal              numeric(14, 2) not null default 0,
  discount_amount       numeric(14, 2) not null default 0,
  taxable_value         numeric(14, 2) not null default 0,
  cgst_rate             numeric(6, 3) not null default 0,
  cgst_amount           numeric(14, 2) not null default 0,
  sgst_rate             numeric(6, 3) not null default 0,
  sgst_amount           numeric(14, 2) not null default 0,
  igst_rate             numeric(6, 3) not null default 0,
  igst_amount           numeric(14, 2) not null default 0,
  freight_charges       numeric(14, 2) not null default 0,
  round_off             numeric(14, 2) not null default 0,
  net_total             numeric(14, 2) not null default 0,
  notes                 text,
  status                text not null default 'draft',
  converted_invoice_id  bigint,
  created_at            timestamptz,
  updated_at            timestamptz
);

create table if not exists quotation_items (
  id            bigint primary key generated always as identity,
  quotation_id  bigint not null references quotations (id) on delete cascade,
  si_no         integer not null,
  description   text not null,
  hsn_code      text,
  qty           numeric(14, 3) not null default 1,
  unit          text not null default 'Nos',
  rate          numeric(14, 2) not null default 0,
  amount        numeric(14, 2) not null default 0
);
create index if not exists idx_quotation_items_quotation on quotation_items (quotation_id);

create table if not exists invoices (
  id                  bigint primary key,
  invoice_no          integer unique not null,
  invoice_date        date not null,
  customer_id         bigint references customers (id),
  customer_name       text not null,
  customer_address    text,
  customer_gstin      text,
  customer_state      text,
  customer_state_code text,
  po_number           text,
  po_date             date,
  dc_number           text,
  dc_date             date,
  subtotal            numeric(14, 2) not null default 0,
  discount_amount     numeric(14, 2) not null default 0,
  taxable_value       numeric(14, 2) not null default 0,
  cgst_rate           numeric(6, 3) not null default 0,
  cgst_amount         numeric(14, 2) not null default 0,
  sgst_rate           numeric(6, 3) not null default 0,
  sgst_amount         numeric(14, 2) not null default 0,
  igst_rate           numeric(6, 3) not null default 0,
  igst_amount         numeric(14, 2) not null default 0,
  freight_charges     numeric(14, 2) not null default 0,
  round_off           numeric(14, 2) not null default 0,
  net_total           numeric(14, 2) not null default 0,
  amount_in_words     text,
  status              text not null default 'issued',
  source              text not null default 'app',
  quotation_id        bigint references quotations (id),
  email_sent_at       timestamptz,
  paid_at             timestamptz,
  notes               text,
  created_at          timestamptz,
  updated_at          timestamptz
);
create index if not exists idx_invoices_customer on invoices (customer_id);
create index if not exists idx_invoices_date on invoices (invoice_date);
create index if not exists idx_invoices_status on invoices (status);

create table if not exists invoice_items (
  id          bigint primary key generated always as identity,
  invoice_id  bigint not null references invoices (id) on delete cascade,
  si_no       integer not null,
  description text not null,
  hsn_code    text,
  qty         numeric(14, 3) not null default 1,
  unit        text not null default 'Nos',
  rate        numeric(14, 2) not null default 0,
  amount      numeric(14, 2) not null default 0
);
create index if not exists idx_invoice_items_invoice on invoice_items (invoice_id);

-- Row Level Security -------------------------------------------------------
-- This is business data, so it must never be world-readable. RLS is enabled
-- with NO permissive policy, which blocks the anon/public key entirely; the
-- desktop app should sync using the service_role key, which bypasses RLS.
--
-- Keep the service_role key on the billing PC only - it grants full access.
-- If you later add a web/mobile view, add an authenticated-only select policy
-- here rather than loosening these.

alter table customers       enable row level security;
alter table products        enable row level security;
alter table quotations      enable row level security;
alter table quotation_items enable row level security;
alter table invoices        enable row level security;
alter table invoice_items   enable row level security;
