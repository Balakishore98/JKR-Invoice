import { app, BrowserWindow } from 'electron'
import * as electronUpdaterNamespace from 'electron-updater'
import type { AppUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/types'

// electron-updater is CommonJS. Depending on how a bundler applies interop it
// surfaces either as the namespace itself or under `.default`, so accept both
// rather than depending on one tool's behaviour.
const updaterModule = (
  (electronUpdaterNamespace as unknown as { default?: typeof electronUpdaterNamespace }).default ??
  electronUpdaterNamespace
) as typeof electronUpdaterNamespace

const autoUpdater: AppUpdater = updaterModule.autoUpdater

/**
 * In-app updates via GitHub Releases.
 *
 * The app is not code-signed, so the download is verified by the SHA-512 hash
 * electron-builder publishes in latest.yml rather than by a certificate.
 * Windows SmartScreen may still warn on the very first install.
 *
 * Updates are never installed silently: billing software should not restart
 * itself while an invoice is half-typed, so the user is told an update is ready
 * and chooses when to apply it.
 */
let status: UpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  availableVersion: null,
  percent: 0,
  message: '',
  supported: false
}

let mainWindow: BrowserWindow | null = null

function setStatus(patch: Partial<UpdateStatus>): void {
  status = { ...status, ...patch }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:status', status)
  }
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

export function initUpdater(win: BrowserWindow): void {
  mainWindow = win

  // Only a packaged build has an update feed to talk to; in development
  // electron-updater would throw on a missing app-update.yml.
  status.supported = app.isPackaged
  if (!app.isPackaged) {
    setStatus({
      state: 'idle',
      message: 'Updates are only available in the installed app.'
    })
    return
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () =>
    setStatus({ state: 'checking', message: 'Checking for updates...' })
  )

  autoUpdater.on('update-available', (info) =>
    setStatus({
      state: 'available',
      availableVersion: info.version,
      message: `Version ${info.version} is available.`
    })
  )

  autoUpdater.on('update-not-available', () =>
    setStatus({
      state: 'idle',
      availableVersion: null,
      message: 'You are on the latest version.'
    })
  )

  autoUpdater.on('download-progress', (progress) =>
    setStatus({ state: 'downloading', percent: Math.round(progress.percent) })
  )

  autoUpdater.on('update-downloaded', (info) =>
    setStatus({
      state: 'downloaded',
      availableVersion: info.version,
      percent: 100,
      message: `Version ${info.version} is ready to install.`
    })
  )

  autoUpdater.on('error', (error) =>
    setStatus({
      state: 'error',
      message: error?.message ?? 'Could not check for updates.'
    })
  )
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    setStatus({ message: 'Updates are only available in the installed app.' })
    return status
  }
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    setStatus({
      state: 'error',
      message: error instanceof Error ? error.message : 'Could not check for updates.'
    })
  }
  return status
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  try {
    setStatus({ state: 'downloading', percent: 0, message: 'Downloading...' })
    await autoUpdater.downloadUpdate()
  } catch (error) {
    setStatus({
      state: 'error',
      message: error instanceof Error ? error.message : 'Download failed.'
    })
  }
  return status
}

/** Quits and installs. The caller should have warned about unsaved work. */
export function installUpdate(): void {
  autoUpdater.quitAndInstall()
}

/** A quiet check shortly after launch, so the user learns about updates without asking. */
export function scheduleStartupCheck(): void {
  if (!app.isPackaged) return
  setTimeout(() => {
    checkForUpdates().catch(() => {
      // Offline is the normal case for this app; failing quietly is correct.
    })
  }, 8000)
}
