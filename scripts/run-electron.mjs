/**
 * Runs a TypeScript script inside a real Electron process.
 *
 *   node scripts/run-electron.mjs <entry.ts> [args...]
 *
 * Electron's GUI launcher does not accept Node's `--import` flag (it treats the
 * next argument as the app path), so the entry is bundled to CJS first and
 * Electron is pointed at the bundle. Native modules stay external because they
 * must be loaded from node_modules at runtime.
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import electronBinary from 'electron'

const [entry, ...forwarded] = process.argv.slice(2)
if (!entry) {
  console.error('usage: node scripts/run-electron.mjs <entry.ts> [args...]')
  process.exit(1)
}

const outFile = path.join(
  process.cwd(),
  'data',
  `${path.basename(entry, path.extname(entry))}.bundle.cjs`
)
fs.mkdirSync(path.dirname(outFile), { recursive: true })

await build({
  entryPoints: [entry],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  // Native modules and packages that misbehave when bundled must be loaded
  // from node_modules at runtime, exactly as the real app loads them.
  external: ['electron', 'better-sqlite3', 'electron-updater'],
  alias: { '@shared': path.resolve('src/shared') },
  logLevel: 'warning'
})

const result = spawnSync(electronBinary, [outFile, ...forwarded], { stdio: 'inherit' })
fs.rmSync(outFile, { force: true })
process.exit(result.status ?? 1)
