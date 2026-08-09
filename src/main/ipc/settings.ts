import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC } from '@shared/ipcChannels'
import {
  getGmailAppPasswordEnc,
  getSettings,
  setGmailAppPasswordEnc,
  setSupabaseAnonKeyEnc,
  updateSettings,
  type SettingsUpdateInput
} from '../db/repositories/settingsRepo'
import { decryptSecret, encryptSecret } from '../services/secrets'
import { sendEmail } from '../services/email'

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
