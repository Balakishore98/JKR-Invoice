import { BrowserWindow, dialog, ipcMain } from 'electron'
import fs from 'node:fs/promises'
import type Database from 'better-sqlite3'
import type { BrandImageKind, BrandImages } from '@shared/types'
import { IPC } from '@shared/ipcChannels'
import {
  getBrandImageDataUri,
  getGmailAppPasswordEnc,
  getSettings,
  setBrandImage,
  setGmailAppPasswordEnc,
  setSupabaseAnonKeyEnc,
  updateSettings,
  type SettingsUpdateInput
} from '../db/repositories/settingsRepo'
import { decryptSecret, encryptSecret } from '../services/secrets'
import { sendEmail } from '../services/email'

/** Guards against a huge image bloating the database and every generated PDF. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

function readImages(db: Database.Database): BrandImages {
  return {
    logo: getBrandImageDataUri(db, 'logo'),
    signature: getBrandImageDataUri(db, 'signature'),
    upiQr: getBrandImageDataUri(db, 'upiQr')
  }
}

export function registerSettingsHandlers(db: Database.Database): void {
  ipcMain.handle(IPC.settingsGet, () => getSettings(db))

  ipcMain.handle(IPC.settingsUpdate, (_event, input: SettingsUpdateInput) =>
    updateSettings(db, input)
  )

  ipcMain.handle(
    IPC.settingsSetGmailAppPassword,
    (_event, { gmailAddress, appPassword }: { gmailAddress: string; appPassword: string }) => {
      const enc = appPassword ? encryptSecret(appPassword) : null
      setGmailAppPasswordEnc(db, enc)
      updateSettings(db, { gmailAddress })
      return getSettings(db)
    }
  )

  ipcMain.handle(IPC.settingsTestGmail, async () => {
    const settings = getSettings(db)
    const enc = getGmailAppPasswordEnc(db)
    if (!settings.gmailAddress || !enc) {
      return { ok: false, message: 'Set your Gmail address and App Password first.' }
    }
    try {
      const appPassword = decryptSecret(enc)
      await sendEmail({
        gmailAddress: settings.gmailAddress,
        appPassword,
        to: settings.gmailAddress,
        subject: 'JKR Billing Software - Test Email',
        text: 'This is a test email confirming your Gmail App Password is working correctly.'
      })
      return { ok: true, message: `Test email sent to ${settings.gmailAddress}.` }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Failed to send test email.' }
    }
  })

  ipcMain.handle(IPC.settingsGetImages, (): BrandImages => readImages(db))

  ipcMain.handle(IPC.settingsUploadImage, async (event, kind: BrandImageKind) => {
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const { canceled, filePaths } = await dialog.showOpenDialog(parent as BrowserWindow, {
      title:
        kind === 'logo'
          ? 'Choose a logo image'
          : kind === 'signature'
            ? 'Choose a signature image'
            : 'Choose a UPI QR code image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
    })
    if (canceled || filePaths.length === 0) return null

    const buffer = await fs.readFile(filePaths[0]!)
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(
        `That image is ${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB. Please use one under 2 MB.`
      )
    }
    setBrandImage(db, kind, buffer)
    return readImages(db)
  })

  ipcMain.handle(IPC.settingsRemoveImage, (_event, kind: BrandImageKind): BrandImages => {
    setBrandImage(db, kind, null)
    return readImages(db)
  })

  ipcMain.handle(
    IPC.settingsSetSupabaseConfig,
    (_event, { url, anonKey }: { url: string; anonKey: string }) => {
      const enc = anonKey ? encryptSecret(anonKey) : null
      setSupabaseAnonKeyEnc(db, enc)
      updateSettings(db, { supabaseUrl: url })
      return getSettings(db)
    }
  )
}
