import { useEffect, useState } from 'react'
import type {
  BackupStatus,
  ExcelImportStatus,
  ImportResult,
  BrandImageKind,
  BrandImages,
  CompanySettings,
  SyncStatus,
  UpdateStatus
} from '@shared/types'
import type { SettingsUpdateInput } from '@shared/api'
import { useToast } from '../components/Toast'
import { formatDate } from '../lib/format'
import { Icon } from '../components/Icon'
import { GST_STATES, stateNameForCode } from '../lib/gstStates'

export default function Settings(): JSX.Element {
  const { notify } = useToast()
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [draft, setDraft] = useState<SettingsUpdateInput>({})
  const [gmailPassword, setGmailPassword] = useState('')
  const [supabaseKey, setSupabaseKey] = useState('')
  const [sync, setSync] = useState<SyncStatus | null>(null)
  const [images, setImages] = useState<BrandImages>({ logo: null, signature: null, upiQr: null })
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [backup, setBackup] = useState<BackupStatus | null>(null)
  const [excel, setExcel] = useState<ExcelImportStatus | null>(null)
  const [lastImport, setLastImport] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = async (): Promise<void> => {
    const current = await window.api.settings.get()
    setSettings(current)
    setDraft({
      name: current.name,
      tagline: current.tagline,
      addressLine1: current.addressLine1,
      addressLine2: current.addressLine2,
      city: current.city,
      state: current.state,
      stateCode: current.stateCode,
      pincode: current.pincode,
      gstin: current.gstin,
      pan: current.pan,
      email: current.email,
      phone: current.phone,
      bankName: current.bankName,
      bankAccountNo: current.bankAccountNo,
      bankIfsc: current.bankIfsc,
      defaultGstRate: current.defaultGstRate,
      invoicePrefix: current.invoicePrefix,
      quotationPrefix: current.quotationPrefix,
      supabaseUrl: current.supabaseUrl,
      upiId: current.upiId,
      autoBackup: current.autoBackup,
      showUpiOnInvoice: current.showUpiOnInvoice
    })
    setSync(await window.api.sync.status())
    setImages(await window.api.settings.getImages())
    setBackup(await window.api.backup.status())
    setExcel(await window.api.excelImport.status())
  }

  const backupNow = async (): Promise<void> => {
    setBusy(true)
    try {
      const file = await window.api.backup.backupNow()
      notify(`Backed up ${file.invoiceCount ?? '?'} invoices to ${file.name}`, 'success')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Backup failed.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const runExcelImport = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.excelImport.run()
      setLastImport(result)
      notify(result.message, result.ok ? 'success' : 'error')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read the Excel folder.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const chooseExcelFolder = async (): Promise<void> => {
    const folder = await window.api.excelImport.chooseFolder()
    if (folder) {
      notify('Excel folder updated.', 'success')
      setLastImport(null)
      refresh()
    }
  }

  const chooseBackupFolder = async (): Promise<void> => {
    const folder = await window.api.backup.chooseFolder()
    if (folder) {
      notify('Backup folder updated.', 'success')
      refresh()
    }
  }

  const restore = async (): Promise<void> => {
    const picked = await window.api.backup.inspect()
    if (!picked.file) {
      if (picked.message !== 'Cancelled.') notify(picked.message, 'error')
      return
    }
    if (!picked.ok) {
      notify(picked.message, 'error')
      return
    }
    const warning = [
      picked.message,
      '',
      'Restoring REPLACES everything currently in the app with the contents of this file.',
      'Your current data is snapshotted first, so this can be undone.',
      '',
      'The app will close and reopen. Continue?'
    ].join(String.fromCharCode(10))
    if (!confirm(warning)) return
    await window.api.backup.restore(picked.file)
  }

  const uploadImage = async (kind: BrandImageKind): Promise<void> => {
    setBusy(true)
    try {
      const next = await window.api.settings.uploadImage(kind)
      if (next) {
        setImages(next)
        notify('Image saved.', 'success')
        refresh()
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that image.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeImage = async (kind: BrandImageKind): Promise<void> => {
    setBusy(true)
    try {
      setImages(await window.api.settings.removeImage(kind))
      notify('Image removed.', 'success')
      refresh()
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    refresh()
    window.api.updates.status().then(setUpdate)
    // Progress arrives by push, so the bar moves during a download.
    return window.api.updates.onStatus(setUpdate)
  }, [])

  const patch = (changes: SettingsUpdateInput): void => setDraft((prev) => ({ ...prev, ...changes }))

  const saveCompany = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.settings.update(draft)
      notify('Company settings saved.', 'success')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const saveGmail = async (): Promise<void> => {
    if (!settings) return
    setBusy(true)
    try {
      await window.api.settings.setGmailAppPassword({
        gmailAddress: draft.email ?? settings.email ?? '',
        appPassword: gmailPassword
      })
      setGmailPassword('')
      notify('Gmail credentials saved securely.', 'success')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const testGmail = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.settings.testGmail()
      notify(result.message, result.ok ? 'success' : 'error')
    } finally {
      setBusy(false)
    }
  }

  const saveSupabase = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.settings.setSupabaseConfig({
        url: draft.supabaseUrl ?? '',
        anonKey: supabaseKey
      })
      setSupabaseKey('')
      notify('Cloud backup settings saved.', 'success')
      refresh()
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Failed to save.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const syncNow = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.sync.now()
      notify(
        result.error ? `Sync stopped: ${result.error}` : `Backed up ${result.synced} changes.`,
        result.error ? 'error' : 'success'
      )
      refresh()
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return <div className="empty">Loading...</div>

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Settings</h2>
          <p>Company details, invoice numbering, email and cloud backup</p>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Company Details (printed on every invoice)</p>
        <div className="form-grid">
          <div className="field">
            <label>Company Name</label>
            <input value={draft.name ?? ''} onChange={(e) => patch({ name: e.target.value })} />
            <span className="muted" style={{ fontSize: 11.5 }}>
              Also names the app window and the sidebar. Restart to see the window title change.
            </span>
          </div>
          <div className="field">
            <label>Tagline</label>
            <input
              value={draft.tagline ?? ''}
              onChange={(e) => patch({ tagline: e.target.value })}
              placeholder="MFRS. : CNC INDEXABLE TOOLING"
            />
          </div>
          <div className="field full">
            <label>Address Line 1</label>
            <input
              value={draft.addressLine1 ?? ''}
              onChange={(e) => patch({ addressLine1: e.target.value })}
            />
          </div>
          <div className="field full">
            <label>Address Line 2</label>
            <input
              value={draft.addressLine2 ?? ''}
              onChange={(e) => patch({ addressLine2: e.target.value })}
            />
          </div>
          <div className="field">
            <label>City</label>
            <input value={draft.city ?? ''} onChange={(e) => patch({ city: e.target.value })} />
          </div>
          <div className="field">
            <label>Pincode</label>
            <input
              value={draft.pincode ?? ''}
              onChange={(e) => patch({ pincode: e.target.value })}
            />
          </div>
          <div className="field">
            <label>State</label>
            <select
              value={draft.stateCode ?? ''}
              onChange={(e) =>
                patch({
                  stateCode: e.target.value,
                  state: stateNameForCode(e.target.value) ?? ''
                })
              }
            >
              {GST_STATES.map((state) => (
                <option key={state.code} value={state.code}>
                  {state.code} - {state.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>GSTIN</label>
            <input value={draft.gstin ?? ''} onChange={(e) => patch({ gstin: e.target.value })} />
          </div>
          <div className="field">
            <label>PAN</label>
            <input value={draft.pan ?? ''} onChange={(e) => patch({ pan: e.target.value })} />
          </div>
          <div className="field">
            <label>Phone</label>
            <input value={draft.phone ?? ''} onChange={(e) => patch({ phone: e.target.value })} />
          </div>
          <div className="field">
            <label>Email</label>
            <input value={draft.email ?? ''} onChange={(e) => patch({ email: e.target.value })} />
          </div>
          <div className="field">
            <label>Default GST Rate (%)</label>
            <input
              className="num"
              type="number"
              value={draft.defaultGstRate ?? 18}
              onChange={(e) => patch({ defaultGstRate: Number(e.target.value) })}
            />
          </div>
        </div>

        <p className="card-title" style={{ marginTop: 22 }}>
          Bank Details
        </p>
        <div className="form-grid">
          <div className="field full">
            <label>Bank Name &amp; Branch</label>
            <input
              value={draft.bankName ?? ''}
              onChange={(e) => patch({ bankName: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Account Number</label>
            <input
              value={draft.bankAccountNo ?? ''}
              onChange={(e) => patch({ bankAccountNo: e.target.value })}
            />
          </div>
          <div className="field">
            <label>IFSC Code</label>
            <input
              value={draft.bankIfsc ?? ''}
              onChange={(e) => patch({ bankIfsc: e.target.value })}
            />
          </div>
        </div>

        <p className="card-title" style={{ marginTop: 22 }}>
          Numbering
        </p>
        <div className="form-grid">
          <div className="field">
            <label>Next Invoice Number</label>
            <input value={settings.nextInvoiceNo} readOnly className="num muted" />
          </div>
          <div className="field">
            <label>Invoice Prefix</label>
            <input
              value={draft.invoicePrefix ?? ''}
              onChange={(e) => patch({ invoicePrefix: e.target.value })}
              placeholder="(none)"
            />
          </div>
          <div className="field">
            <label>Next Quotation Number</label>
            <input value={settings.nextQuotationNo} readOnly className="num muted" />
          </div>
          <div className="field">
            <label>Quotation Prefix</label>
            <input
              value={draft.quotationPrefix ?? ''}
              onChange={(e) => patch({ quotationPrefix: e.target.value })}
            />
          </div>
        </div>

        <div className="modal-actions">
          <button className="primary" onClick={saveCompany} disabled={busy}>
            Save Company Settings
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Logo, Signature &amp; UPI</p>
        <p className="muted" style={{ marginTop: -8, fontSize: 12.5 }}>
          These appear on every invoice and quotation you print or email. Images are stored inside
          your database, so they are included in backups and need setting up only once.
        </p>

        <div className="brand-grid">
          {(
            [
              {
                kind: 'logo' as const,
                label: 'Company Logo',
                hint: 'Shown top-left on documents and in the sidebar.',
                current: images.logo
              },
              {
                kind: 'signature' as const,
                label: 'Authorised Signature',
                hint: 'Printed above the signature line. Use a PNG with a transparent background.',
                current: images.signature
              },
              {
                kind: 'upiQr' as const,
                label: 'UPI QR Code',
                hint: 'Printed in the footer so customers can pay by scanning.',
                current: images.upiQr
              }
            ]
          ).map((entry) => (
            <div className="brand-slot" key={entry.kind}>
              <div className="party-label">{entry.label}</div>
              <div className="brand-preview">
                {entry.current ? (
                  <img src={entry.current} alt={entry.label} />
                ) : (
                  <span className="muted">Not set</span>
                )}
              </div>
              <p className="muted" style={{ fontSize: 11.5, margin: '2px 0 8px' }}>
                {entry.hint}
              </p>
              <div className="btn-row">
                <button className="small" disabled={busy} onClick={() => uploadImage(entry.kind)}>
                  {entry.current ? 'Replace' : 'Upload'}
                </button>
                {entry.current && (
                  <button
                    className="small danger"
                    disabled={busy}
                    onClick={() => removeImage(entry.kind)}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="form-grid" style={{ marginTop: 18 }}>
          <div className="field">
            <label>UPI ID</label>
            <input
              value={draft.upiId ?? ''}
              onChange={(e) => patch({ upiId: e.target.value })}
              placeholder="name@bank"
            />
          </div>
          <div className="field">
            <label>Show UPI on invoices</label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={draft.showUpiOnInvoice ?? true}
                onChange={(e) => patch({ showUpiOnInvoice: e.target.checked })}
              />
              <span>Print the QR code and UPI ID in the invoice footer</span>
            </label>
          </div>
        </div>

        <div className="modal-actions">
          <button className="primary" onClick={saveCompany} disabled={busy}>
            Save UPI Settings
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Email (Gmail)</p>
        <p className="muted" style={{ marginTop: -8, fontSize: 12.5 }}>
          Generate an App Password at{' '}
          <strong>Google Account &rarr; Security &rarr; 2-Step Verification &rarr; App passwords</strong>{' '}
          and paste it below. It is encrypted with Windows credential protection and never leaves
          this PC.
        </p>
        <div className="form-grid">
          <div className="field">
            <label>Gmail Address</label>
            <input value={draft.email ?? ''} onChange={(e) => patch({ email: e.target.value })} />
          </div>
          <div className="field">
            <label>App Password {settings.hasGmailAppPassword && <span>(saved)</span>}</label>
            <input
              type="password"
              value={gmailPassword}
              onChange={(e) => setGmailPassword(e.target.value)}
              placeholder={settings.hasGmailAppPassword ? '********' : 'xxxx xxxx xxxx xxxx'}
            />
          </div>
        </div>
        <div className="modal-actions">
          <button onClick={testGmail} disabled={busy || !settings.hasGmailAppPassword}>
            Send Test Email
          </button>
          <button className="primary" onClick={saveGmail} disabled={busy || !gmailPassword}>
            Save Email Settings
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">Import from Excel</p>
            <p className="card-sub">
              For the changeover. While staff still bill in the Excel workbooks, the app reads
              that folder and adds any invoice it does not already have &mdash; so reports here
              stay in step with what was actually billed.
            </p>
          </div>
          {excel?.folderExists && (
            <button className="small" onClick={() => window.api.excelImport.revealFolder()}>
              Open folder
            </button>
          )}
        </div>

        {excel && (
          <>
            {!excel.folderExists && (
              <p className="callout warn">
                The Excel folder was not found. If it lives in Dropbox, wait for it to finish
                syncing on this PC, or press Change to pick it.
              </p>
            )}

            <div className="form-grid">
              <div className="field full">
                <label>Excel invoice folder</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input value={excel.folder || 'Not set'} readOnly />
                  <button onClick={chooseExcelFolder} style={{ flexShrink: 0 }}>
                    Change
                  </button>
                </div>
                <span className="hint">
                  Point this at the shared Dropbox folder the workbooks are saved in, not a copy
                  on this PC &mdash; a local copy goes stale within days and hides new invoices.
                </span>
              </div>
              <div className="field">
                <label>Automatic import</label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={excel.autoImport}
                    onChange={(e) => {
                      window.api.excelImport.setAuto(e.target.checked).then(refresh)
                    }}
                  />
                  <span>Check the folder on launch and every 30 minutes</span>
                </label>
                <span className="hint">
                  Turn this off once everyone has stopped using Excel.
                </span>
              </div>
              <div className="field">
                <label>Last checked</label>
                <p className="static-value">
                  {excel.lastImportAt ? formatDate(excel.lastImportAt) : 'Never'}
                </p>
              </div>
            </div>

            <p className="callout">
              Invoices already in the app are never re-read or overwritten &mdash; those figures
              were filed with GST. Only invoices missing from the app are added. While both
              systems are in use, raise new bills in <strong>one place only</strong>, or the same
              number goes to two customers.
            </p>

            {lastImport && (
              <>
                {lastImport.imported.length > 0 && (
                  <div className="table-wrap" style={{ marginTop: 16 }}>
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Added</th>
                          <th>Date</th>
                          <th>Customer</th>
                          <th className="num">Net</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lastImport.imported.map((row) => (
                          <tr key={row.invoiceNo}>
                            <td>#{row.invoiceNo}</td>
                            <td className="cell-muted">{formatDate(row.date)}</td>
                            <td>{row.customerName}</td>
                            <td className="num">{row.netTotal.toLocaleString('en-IN')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {lastImport.skipped.length > 0 && (
                  <div className="table-wrap" style={{ marginTop: 16 }}>
                    <table className="data">
                      <thead>
                        <tr>
                          <th>Skipped</th>
                          <th>Why</th>
                          <th>Sheet</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lastImport.skipped.map((row) => (
                          <tr key={`${row.file}-${row.sheet}-${row.invoiceNo}`}>
                            <td>#{row.invoiceNo}</td>
                            <td className="cell-muted">{row.reason}</td>
                            <td className="cell-muted">{row.sheet}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
                  Scanned {lastImport.filesScanned} workbook
                  {lastImport.filesScanned === 1 ? '' : 's'}.
                  {lastImport.counterMovedTo
                    ? ` Next invoice number is now ${lastImport.counterMovedTo}.`
                    : ''}
                </p>
              </>
            )}
          </>
        )}

        <div className="modal-actions">
          <button className="primary" onClick={runExcelImport} disabled={busy}>
            <Icon name="download" />
            Check Excel folder now
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <p className="card-title">Backup &amp; Restore</p>
            <p className="card-sub">
              Your invoices live in a single file on this PC. Point this at a OneDrive, Google
              Drive or Dropbox folder and every backup is copied off this machine automatically.
            </p>
          </div>
          {backup && (
            <button className="small" onClick={() => window.api.backup.revealFolder()}>
              Open folder
            </button>
          )}
        </div>

        {backup && (
          <>
            <div className="stat-grid" style={{ marginBottom: 16 }}>
              <div className="stat">
                <span className="label">In the app now</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {backup.liveInvoiceCount.toLocaleString('en-IN')}
                </span>
                <span className="sub">
                  invoices &middot; {backup.liveCustomerCount.toLocaleString('en-IN')} customers
                </span>
              </div>
              <div className="stat">
                <span className="label">Last backup</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {backup.lastBackupAt ? formatDate(backup.lastBackupAt) : 'Never'}
                </span>
                <span className="sub">
                  {backup.lastBackupAt
                    ? new Date(backup.lastBackupAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : 'No backup has been taken yet'}
                </span>
              </div>
              <div className="stat">
                <span className="label">Snapshots kept</span>
                <span className="value" style={{ fontSize: 20 }}>
                  {backup.backups.length}
                </span>
                <span className="sub">Newest 30 are retained</span>
              </div>
            </div>

            <div className="form-grid">
              <div className="field full">
                <label>Backup folder</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input value={backup.folder} readOnly />
                  <button onClick={chooseBackupFolder} style={{ flexShrink: 0 }}>
                    Change
                  </button>
                </div>
                <span className="hint">
                  Choose a folder that syncs to the cloud &mdash; then a dead hard disk costs you
                  nothing. Install the app on the new PC, press Restore, and pick the newest file.
                </span>
              </div>
              <div className="field">
                <label>Automatic backup</label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={draft.autoBackup ?? true}
                    onChange={(e) => {
                      patch({ autoBackup: e.target.checked })
                      window.api.settings.update({ autoBackup: e.target.checked }).then(refresh)
                    }}
                  />
                  <span>Back up on close and every few hours</span>
                </label>
              </div>
            </div>

            {backup.backups.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Backup file</th>
                      <th>Taken</th>
                      <th className="num">Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backup.backups.slice(0, 5).map((file) => (
                      <tr key={file.path}>
                        <td>{file.name}</td>
                        <td className="cell-muted">
                          {formatDate(file.takenAt)}{' '}
                          {new Date(file.takenAt).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>
                        <td className="num cell-muted">
                          {(file.sizeBytes / 1024 / 1024).toFixed(1)} MB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        <div className="modal-actions">
          <button onClick={restore} disabled={busy}>
            Restore from backup&hellip;
          </button>
          <button className="primary" onClick={backupNow} disabled={busy}>
            <Icon name="download" />
            Back up now
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Cloud Backup (Supabase)</p>
        <p className="muted" style={{ marginTop: -8, fontSize: 12.5 }}>
          Optional. Your data is always saved on this PC first &mdash; the app works fully offline.
          When a connection is available, changes are copied to your Supabase project as a backup.
          Run <code>supabase/schema.sql</code> in the Supabase SQL Editor once before enabling this.
        </p>
        <div className="form-grid">
          <div className="field full">
            <label>Supabase Project URL</label>
            <input
              value={draft.supabaseUrl ?? ''}
              onChange={(e) => patch({ supabaseUrl: e.target.value })}
              placeholder="https://xxxxx.supabase.co"
            />
          </div>
          <div className="field full">
            <label>
              Supabase Service Role Key {settings.hasSupabaseKey && <span>(saved)</span>}
            </label>
            <input
              type="password"
              value={supabaseKey}
              onChange={(e) => setSupabaseKey(e.target.value)}
              placeholder={settings.hasSupabaseKey ? '********' : 'eyJhbGci...'}
            />
            <span className="muted" style={{ fontSize: 11.5 }}>
              Settings &rarr; API &rarr; <strong>service_role</strong> key. The tables are locked
              down so the public key cannot read them. This key grants full access &mdash; keep it
              on this PC only and never share it.
            </span>
          </div>
        </div>

        {sync && (
          <div className="stat-grid" style={{ marginTop: 16, marginBottom: 0 }}>
            <div className="stat">
              <div className="label">Backup Status</div>
              <div className="value" style={{ fontSize: 16 }}>
                {sync.configured ? 'Connected' : 'Not configured'}
              </div>
              <div className="sub">{sync.pendingCount} changes waiting</div>
            </div>
            <div className="stat">
              <div className="label">Last Backup</div>
              <div className="value" style={{ fontSize: 16 }}>
                {sync.lastSyncedAt ? formatDate(sync.lastSyncedAt) : 'Never'}
              </div>
              {sync.lastError && (
                <div className="sub" style={{ color: 'var(--danger)' }}>
                  {sync.lastError}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button onClick={syncNow} disabled={busy || !settings.hasSupabaseKey}>
            Back Up Now
          </button>
          <button className="primary" onClick={saveSupabase} disabled={busy || !supabaseKey}>
            Save Backup Settings
          </button>
        </div>
      </div>

      <div className="card">
        <p className="card-title">Software Updates</p>
        <p className="muted" style={{ marginTop: -8, fontSize: 12.5 }}>
          Version <strong>{update?.currentVersion ?? '...'}</strong>.
          {update?.supported
            ? ' The app checks for a new version shortly after it starts. Nothing installs on its own — you choose when.'
            : ' Updates apply to the installed app; this copy is running from source.'}
        </p>

        {update?.message && (
          <p style={{ fontSize: 13, margin: '4px 0 0' }}>
            {update.state === 'error' ? (
              <span style={{ color: 'var(--danger)' }}>{update.message}</span>
            ) : (
              update.message
            )}
          </p>
        )}

        {update?.state === 'downloading' && (
          <div className="progress">
            <div className="progress-bar" style={{ width: `${update.percent}%` }} />
            <span className="progress-label">{update.percent}%</span>
          </div>
        )}

        <div className="modal-actions">
          <button
            disabled={busy || !update?.supported || update?.state === 'checking'}
            onClick={async () => setUpdate(await window.api.updates.check())}
          >
            {update?.state === 'checking' ? 'Checking...' : 'Check for Updates'}
          </button>

          {update?.state === 'available' && (
            <button
              className="primary"
              onClick={async () => setUpdate(await window.api.updates.download())}
            >
              Download {update.availableVersion}
            </button>
          )}

          {update?.state === 'downloaded' && (
            <button
              className="primary"
              onClick={() => {
                if (
                  confirm(
                    'The app will close and reinstall itself. Save any invoice you are working on first.'
                  )
                ) {
                  window.api.updates.install()
                }
              }}
            >
              Restart &amp; Install
            </button>
          )}
        </div>
      </div>
    </>
  )
}
