# JKR Engineering — Billing Software

A Windows desktop application that replaces JKR Engineering's Excel-based invoicing
workflow. It runs **fully offline** — invoices can be created, printed and exported
with no internet connection — and optionally mirrors everything to Supabase as a
cloud backup.

## What it does

- **Tax Invoices** — GST-compliant invoices with automatic CGST/SGST (intrastate)
  or IGST (interstate) calculation, freight, discounts, round-off and amount in words.
- **Quotations** — prepare quotes, email them, and convert an accepted quote into
  an invoice in one click.
- **Customers** — searchable master with GSTIN, address, contact details and a
  per-customer ledger.
- **Products / HSN catalog** — descriptions with HSN codes and last-used rates,
  auto-filling as you type on an invoice.
- **Reports** — monthly sales register (matching the old Excel layout), GST summary
  for GSTR filing, HSN-wise summary, customer ledger, outstanding dues, CSV export.
- **PDF & Print** — clean A4 invoice layout, save as PDF or send to a printer.
- **Email** — send invoices/quotations straight from `jkrchidambaram@gmail.com`
  with the PDF attached.
- **Vendors & Purchase Bills** — what suppliers charge, priced through the same
  GST engine as a sales invoice and split into materials versus running costs.
- **Expenses** — wages, rent, power and the rest, by category.
- **Payments** — receipts and payments allocated across the documents they
  settle, including part payments and TDS deductions.
- **Outstanding** — receivable and payable, aged 0-30 / 31-60 / 61-90 / 90+.
- **Profit & Loss** — revenue, cost of materials, gross profit, expenses and net
  profit, with a monthly trend, revenue by customer, spend by vendor and
  cashflow.
- **Cloud backup** — optional Supabase mirror that syncs whenever a connection
  is available; the app never blocks on it.

## Tech

Electron + React + TypeScript + Vite, with `better-sqlite3` for local storage
and `@supabase/supabase-js` for the optional cloud mirror.

```
src/
  main/          Electron main process
    db/          SQLite schema + repositories (one per entity)
    ipc/         IPC handlers, one module per feature area
    services/    tax calc, numbering, PDF, email, secrets, sync
  preload/       contextBridge API exposed to the renderer
  renderer/      React UI (pages/, components/, lib/)
  shared/        types, IPC channel names, and the tax engine used by BOTH
                 the renderer's live preview and the main process
scripts/         legacy Excel migration + verification tooling
supabase/        cloud mirror schema
```

The GST engine lives in `src/shared/taxCalc.ts` deliberately: the renderer's live
totals preview and the main process's authoritative calculation import the same
function, so the number on screen can never drift from the number that is saved.

## Branding

The logo appears in the app sidebar, in the header of every invoice and
quotation, and as the Windows application icon. Brand colour is `#7F0606`.

The original artwork lives in `brand/`. If it ever changes, drop the new file
in as `brand/jkr-logo-original.png` and regenerate the derived assets:

```bash
pip install pillow
python brand/make-logo-assets.py
```

That writes `resources/logo.png` (trimmed, transparent — used in the UI and
inlined into PDFs) and `build/icon.png` (square, padded — electron-builder
turns it into the Windows icon).

## Getting started

```bash
npm install
npm run dev          # run the app in development
npm run build:win    # produce a Windows installer in release/
```

### Previewing output without installing

```bash
npm run preview            # render the newest invoice to data/preview-invoice.png + .pdf
npm run preview -- 6193    # a specific invoice number
npm run build && npm run preview:app   # screenshot each app page to data/screen-*.png
```

Useful for checking the printed layout after changing the document template.

### Verifying the tax engine

`npm run verify:tax` checks the GST calculation and amount-in-words against real
figures taken from JKR's historical invoices (including freight-taxed and
discounted cases). It must pass before shipping any change to `taxCalc.ts`.

## Importing the old Excel records

```bash
npm run migrate:legacy -- --dry-run    # report only, writes nothing
npm run migrate:legacy                 # perform the import
```

This walks the Excel archive, parses every per-invoice sheet, and loads
customers, the HSN/product catalog and the full invoice history into the local
database. It then checks every imported invoice against the yearly `SALES' …`
registers and writes `data/migration-report.json`.

**The source is `%USERPROFILE%\Dropbox\jkr` by default, and it must stay that
way.** The staff bill from whichever PC they are at and save into Dropbox, so
only the synced folder is ever current. A local copy of it looks identical and
goes stale within days: one such copy was five days behind and silently hid
invoice #6194. Override with `--source "<path>"` only for a one-off.

The parser locates fields by their **label text** rather than fixed cell
coordinates, because the layout drifts across the eight years of files.

### Rules the migration follows

- **Historical invoices are preserved verbatim.** Those figures were already
  filed with GST, so the totals printed on the sheet are kept as-is. The tax
  engine is only used to fill gaps, and any sheet whose own arithmetic does not
  add up is rebuilt from its `Sub. Total` cell and listed in the report.
- **Duplicates are scored, not guessed.** Several files can claim the same
  invoice number (loose copies in the root, cloud-sync "conflicted copy" files).
  The sheet whose *name* contains the invoice number wins, conflicted copies are
  penalised, and internally consistent totals are preferred.
- **Implausible bill numbers are skipped, not invented.** One register month
  contains an Excel fill-series accident (6168 → 6469 → 6770 → …, stepping by
  301). Those rows are reported for review instead of creating phantom invoices
  and pushing the live invoice counter thousands of numbers forward.
- **Disagreements are surfaced, never silently resolved.** Where JKR's register
  and their own invoice sheet disagree, the invoice sheet is kept (it is what the
  customer received) and the conflict is listed under `sourceConflicts` in the
  report.

### Loading the imported history into the installed app

The migration writes to the development database (`data/`), while the installed
application reads from its own user-data folder. To load the history into the
installed app — or to restore a backup:

```bash
# Close the app first: a running instance holds the database open.
npm run db:install -- "data/jkr-billing.sqlite3"
```

It prints the row counts it installed so you can confirm the copy landed.

The installed database lives at:

```
%APPDATA%\jkr-billing-software\jkr-billing.sqlite3
```

Copy that file somewhere safe to take a manual backup.

## Only one PC creates invoices

The database is a **single file on one PC**. That machine is the billing
machine. Other PCs may install the app to look things up, but must not raise
invoices, for one reason:

> Each installation numbers invoices from **its own** copy of the database. Two
> PCs billing on the same day both issue #6195, to different customers. There
> is no merge that fixes that afterwards — one of the two invoices has already
> gone out.

The same trap in a worse form: **never put `jkr-billing.sqlite3` itself inside
Dropbox.** Dropbox has no file locking and syncs whole files on a delay, so two
machines writing to it corrupts the database rather than sharing it. Dropbox is
for the *backups* — read-only snapshots, one per file, which is exactly the
shape a sync client handles safely.

If genuine simultaneous billing from several PCs is ever needed, that is a
shared-server change (the Supabase schema in `supabase/` is the starting
point), not a folder-sharing change.

## Importing from Excel while the changeover lasts

The app does not need Excel — but during the switchover the staff are still
billing into the shared workbooks from several PCs, and without this the app
would sit frozen at whatever it was seeded with while real billing carried on
elsewhere.

**Settings → Import from Excel** points at the shared Dropbox folder and pulls
in any invoice the database does not already hold. It runs 8 seconds after
launch and every 30 minutes, and there is a **Check Excel folder now** button
that reports exactly what it added and what it declined.

Rules it follows:

- **It only ever adds.** An invoice already in the database is never re-read or
  overwritten — those figures were filed with GST, and a sheet edited later
  must not silently rewrite the filed record.
- **Autosave snapshots and conflicted copies are ignored.** Trusting those
  mid-edit files would have rewritten five correct dates in Dec 2022 / May 2024.
- **Implausible numbers are refused.** A sheet claiming a number more than 100
  above the latest invoice is treated as a typo, not a new bill. JKR's June 2026
  register contains a fill-series accident running 6168 → 6469 → 6770 → 7071.
- **The counter only moves forward**, never back over a number already issued.

`npm run verify:excel` proves all of it against a throwaway copy of the real
database and the real archive: it deletes a recent invoice and checks the scan
brings back exactly that one with the right figures, edits an existing invoice
and checks a rescan leaves it alone, and wipes a stretch of history to confirm
the plausibility ceiling both blocks what is beyond it and admits what is
inside it.

The same code backs `npm run import:missing`, so the CLI and the in-app button
cannot drift apart.

> **While both systems are in use, raise new bills in one place only.** The
> import is one-way: Excel → app. It cannot tell the Excel workbooks that the
> app issued #6195, so if both are used the same number reaches two customers.
> This already happened once with #6194.

Turn the toggle off once everyone has stopped using Excel.

## The money side: vendors, bills, payments and profit

The sales half of the book was only ever half the picture. These modules
supply the other half, and with it a profit and loss that means something.

- **Vendors** — who JKR buys from, with GSTIN (which decides IGST vs CGST+SGST
  on their bills) and payment terms. Deactivated, never deleted: their bills
  have to keep resolving.
- **Purchase Bills** — a supplier's bill entered as they issued it, priced
  through the *same* `taxCalc` engine as a sales invoice, so both sides of the
  GST split are computed one way. Each bill is either **materials** (a direct
  cost of the goods) or **a running cost**, which is what separates gross
  profit from net. A unique index on (vendor, bill number) stops the same bill
  being entered twice and doubling the cost side.
- **Expenses** — costs with no supplier bill: wages, rent, power, bank charges.
- **Payments** — money in and out, recorded once and then *allocated* across
  the documents it settles. One cheque routinely clears three invoices and part
  of a fourth, and a customer just as often pays half of one; a "paid" flag on
  the document cannot express either. Over-allocation is refused rather than
  clamped, TDS and bank charges are recorded as a deduction that still counts
  towards settling the bill, and deleting a payment reopens whatever it closed.
- **Outstanding** — receivable and payable, aged 0-30 / 31-60 / 61-90 / 90+,
  by party or by document. The ageing tiles are the filter.
- **Profit & Loss** — revenue, cost of materials, gross profit, operating
  expenses, net profit, with each cost line broken out by category and a
  month-by-month trend. Plus revenue by customer, spend by vendor, and cash in
  versus out.

### Two rules the P&L follows

**GST is never income or expense.** It is collected for the government on a
sale and reclaimed on a purchase, so every figure in the statement is a taxable
value. GST appears separately at the bottom as a net payable, because it
matters to cash even though it is not profit.

**Documents already marked paid are not outstanding.** The imported history
carries eight years of invoices marked paid with no payment rows behind them —
that money was collected long before this software existed. Deriving their
balance from allocations alone reported the whole history as owed, about
1.87 crore of imaginary debt.

Costs are counted when the bill is dated, not when the material is consumed:
there is no stock valuation, so a month with a large material purchase looks
leaner than it was. Where a period has revenue but no costs recorded at all,
the report says so rather than showing a fictional 100% margin.

`npm run verify:ledger` proves the arithmetic against a throwaway copy of the
real database: the GST split matches the sales engine, a part payment leaves
the right balance, over-allocation is refused, deleting a payment reopens the
bill, cancelled invoices drop out of receivables, ageing buckets sum to the
total, and GST stays out of profit.

## Backup and restore

Backups go to **Google Drive** if Google Drive for desktop is installed,
otherwise **Dropbox**. On first launch the app finds the
Dropbox folder by reading Dropbox's own `info.json` — so it works under any
Windows account, on any of the PCs — and writes to:

```
<Dropbox>\JKR Billing Backups\
```

**Settings → Backup & Restore** shows it and can change it:

1. **Change** picks a different folder (OneDrive or Google Drive work equally
   well — anything a sync client watches).
2. Leave **Automatic backup** on. A snapshot is written shortly after launch,
   every few hours, and once more on close. The newest 30 are kept.
3. The cloud client copies each snapshot off the machine.

Snapshots are written with SQLite's `VACUUM INTO`, so they are consistent even
while the app is in use — a plain file copy can catch the database mid-write or
miss data still sitting in the write-ahead log.

### Moving to another PC, or recovering from a dead one

1. Install the app on the new machine. It opens with the history baked into the
   installer (see below), which may be months old.
2. **Settings → Backup & Restore → Restore from backup…**
3. Pick the newest `jkr-billing-backup-*.sqlite3` from Dropbox. This is the step
   that brings back everything billed since the installer was built.

Everything returns: invoices, line items, customers, the HSN catalog, the logo,
signature and UPI QR, and the invoice counter. Restore refuses any file that is
not a JKR database, and snapshots the current data first, so restoring the wrong
file is recoverable.

`npm run verify:backup` proves it: it backs up a copy of the real database,
deletes it, restores it, and checks every table and a spot-check invoice came
back identical. An untested backup is not a backup.

From the command line: `npm run backup:now -- --folder "D:/OneDrive/JKR Backups"`.

## Shipping the history inside the installer

The installer carries a copy of the database, so a fresh install on a new PC
opens with the full history instead of an empty ledger:

```bash
npm run seed:make      # bake the current records into resources/seed.sqlite3
npm run verify:seed    # prove a fresh install gets them, and an existing one is untouched
npm run build:win
```

`seed:make` strips everything tied to the build machine before packing: the
Gmail App Password and Supabase key (both encrypted with *this* Windows
account's key, so useless elsewhere and not something to distribute) and the
local backup folder path. Re-run it before each release, or the installer ships
stale records.

The seed is only laid down when **no database exists yet**, so it can never
overwrite data on a machine already in use. `resources/seed.sqlite3` is
gitignored along with every other `*.sqlite3` — the history is company data and
does not belong in the repository.

## Cloud sync (optional)

1. In the Supabase dashboard open **SQL Editor** and run `supabase/schema.sql`.
2. In the app go to **Settings → Cloud Backup**, paste the project URL and the
   **service_role** key, and save.

The tables have Row Level Security enabled with no permissive policy, so the
public/anon key cannot read them — the service_role key is required, and it is
stored encrypted with Windows credential protection (`safeStorage`), never in
plain text and never in this repository.

## Email setup

In your Google Account, enable 2-Step Verification, then create an **App
Password** and paste it into **Settings → Email**. It is encrypted at rest the
same way. Use **Send Test Email** to confirm it works.

## Notes

- The local database lives in the app's user-data folder once installed, and in
  `data/` during development. It is gitignored — business data never enters the
  repository.
- Invoice numbering is one continuous running sequence (it does not reset each
  financial year), matching JKR's existing practice.
