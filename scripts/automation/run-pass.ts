/**
 * RUN ONE CONTENT-AUTOMATION PASS OUTSIDE VERCEL.
 *
 * Why: in the Vercel Functions view (7 days to 12 Dec 2026) the route
 * /api/content/automation/cron is the largest single consumer of Active CPU,
 * about 30% of the project's total. This runs the SAME route handler, unchanged,
 * from a scheduled GitHub Actions job (.github/workflows/automation-pass.yml),
 * so the work leaves Vercel without a second copy of it to keep in step.
 *
 * It calls `GET` of the route with the Bearer CRON_SECRET, so the hourly claim
 * (lib/content/automation/pass-gate.ts) still applies: if Vercel or cron-job.org
 * also calls in the same window, only one of them runs the pass. Run with:
 *   npx tsx --tsconfig tsconfig.automation.json scripts/automation/run-pass.ts
 * and with VERCEL_ENV=production, which the isolated lanes check.
 */
import { drainAfter } from './next-server-shim'

async function main() {
  const secret = process.env.CRON_SECRET
  if (!secret) throw new Error('CRON_SECRET is not set')
  // Flags only (true/false/unset), never a value.
  for (const k of ['ENABLE_CONTENT', 'ENABLE_CONTENT_AUTOMATION', 'VERCEL_ENV']) {
    console.log('[automation-runner] env', k, 'len' + String(process.env[k]?.length) + ' first2code ' + String(process.env[k]?.charCodeAt(0)))
  }
  const placeholders = Object.keys(process.env).filter((k) => /^\[[A-Za-z ]+\]$/.test(process.env[k] ?? '')).sort()
  console.log('[automation-runner] placeholder-valued variables', placeholders.length, placeholders.join(','))
  const { GET } = await import('../../app/api/content/automation/cron/route')
  const res = await GET(
    new Request('https://runner.invalid/api/content/automation/cron', {
      headers: { authorization: `Bearer ${secret}`, 'user-agent': 'github-actions-automation-pass' },
    }),
  )
  console.log('[automation-runner] route answered', res.status, await res.text())
  await drainAfter()
  console.log('[automation-runner] pass finished')
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error('[automation-runner] failed', e instanceof Error ? e.message : String(e))
    process.exit(1)
  },
)
