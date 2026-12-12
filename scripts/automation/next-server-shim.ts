/**
 * `next/server` for the off-Vercel automation runner (scripts/automation/run-pass.ts).
 *
 * Under `tsconfig.automation.json` the specifier 'next/server' resolves to THIS
 * file, so the cron route and every library it reaches can run unchanged
 * outside a Next request. Everything is re-exported from the real package; only
 * `after` differs: outside Next there is no response to outlive, so the task is
 * started at once and `drainAfter()` waits for all of them before the process
 * ends. The Vercel build never sees this file: it is not imported by the app.
 */
export * from '../../node_modules/next/server.js'

const pending: Promise<unknown>[] = []

export function after(task: unknown): void {
  const run = typeof task === 'function' ? Promise.resolve().then(task as () => unknown) : Promise.resolve(task)
  pending.push(run.catch((e) => console.error('[after] task failed', e instanceof Error ? e.message : String(e))))
}

/** Waits for every task registered with `after`, including ones registered meanwhile. */
export async function drainAfter(): Promise<void> {
  while (pending.length > 0) await Promise.all(pending.splice(0))
}
