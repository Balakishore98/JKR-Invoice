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

This walks the `jkr/` folder, parses every per-invoice sheet, and loads customers,
the HSN/product catalog and the full invoice history into the local database. It
then checks every imported invoice against the yearly `SALES' …` registers and
writes `data/migration-report.json`.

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

## Cloud backup (optional)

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
