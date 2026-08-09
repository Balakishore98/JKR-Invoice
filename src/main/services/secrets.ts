import { safeStorage } from 'electron'

/**
 * Wraps Electron's OS-level credential encryption (DPAPI on Windows) so
 * secrets like the Gmail App Password and Supabase key are never stored or
 * logged in plain text.
 */
export function encryptSecret(plainText: string): Buffer {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS-level secret encryption is not available on this machine')
  }
  return safeStorage.encryptString(plainText)
}

export function decryptSecret(encrypted: Buffer): string {
  return safeStorage.decryptString(encrypted)
}
