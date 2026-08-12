/**
 * Ends a script with a meaningful exit code.
 *
 * These scripts run two ways: under a real Electron main process (where the
 * app object exists and must be told to quit) and under ELECTRON_RUN_AS_NODE,
 * where `require('electron')` yields only a path string and `app` is
 * undefined. Calling `app.exit` unconditionally throws in the second case —
 * which turns a passing verification into a stack trace and, worse, loses the
 * exit code that says whether the checks actually passed.
 */
export function quit(code: number): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require('electron')
    if (typeof electron !== 'string' && typeof electron.app?.exit === 'function') {
      electron.app.exit(code)
      return
    }
  } catch {
    // Not under Electron at all.
  }
  process.exit(code)
}
