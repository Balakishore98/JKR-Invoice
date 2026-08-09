import fs from 'node:fs'
import path from 'node:path'

/**
 * The invoice/quotation HTML is rendered inside a `data:` URL, which has no
 * origin and therefore cannot load `file://` images. The logo is inlined as a
 * base64 data URI instead. It is read once and cached, since every PDF and
 * print job needs it.
 */
let cached: string | null | undefined

function resolveLogoPath(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron')
    if (typeof electron !== 'string' && electron.app?.isPackaged) {
      return path.join(process.resourcesPath, 'logo.png')
    }
  } catch {
    // Not running under Electron (e.g. a standalone script) - fall through.
  }
  return path.join(process.cwd(), 'resources', 'logo.png')
}

/**
 * Path to the icon shown in the window title bar and taskbar. The packaged
 * build embeds a proper .ico into the executable, so this mainly matters in
 * development.
 */
export function getWindowIconPath(): string {
  return path.join(process.cwd(), 'build', 'icon.png')
}

/** Returns the logo as a data URI, or null if it is not available. */
export function getLogoDataUri(): string | null {
  if (cached !== undefined) return cached

  try {
    const buffer = fs.readFileSync(resolveLogoPath())
    cached = `data:image/png;base64,${buffer.toString('base64')}`
  } catch {
    // A missing logo must never stop an invoice being produced.
    cached = null
  }
  return cached
}
