/**
 * Runs the Electron smoke test.
 *
 * Electron's GUI launcher does not accept Node's `--import` flag (it treats the
 * next argument as the app path), so the TypeScript test is bundled to CJS
 * first and Electron is pointed at the bundle. Results are read back from a
 * file because Electron on Windows is not attached to the console.
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import electronBinary from 'electron'

const outFile = path.join(process.cwd(), 'data', 'smoke-bundle.cjs')
const resultsFile = path.join(process.cwd(), 'data', 'smoke-results.txt')

fs.rmSync(resultsFile, { force: true })

await build({
  entryPoints: ['scripts/smoke-test.ts'],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'better-sqlite3'],
  alias: { '@shared': path.resolve('src/shared') },
  logLevel: 'warning'
})

const result = spawnSync(electronBinary, [outFile], { stdio: 'inherit' })

if (fs.existsSync(resultsFile)) {
  console.log(fs.readFileSync(resultsFile, 'utf-8'))
} else {
  console.error('Smoke test produced no results file — Electron likely failed to start.')
}

fs.rmSync(outFile, { force: true })
process.exit(result.status ?? 1)
