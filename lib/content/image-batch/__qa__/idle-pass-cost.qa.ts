/**
 * THE HOURLY CRON PASS PAID ~1.4 s OF CPU TO DO NOTHING.
 *
 * Measured 30 Dec 2026 in the per-step laps of the fra1 pass (cold instance every hour):
 *   runIsolatedInlineImageBatch      0.8-2.0 s  (a cold import of the Gemini client and the
 *                                                collector, to find 0 'submitted' rows)
 *   runIsolatedSeoBackfillSample     0.5-0.78 s (a read-only diagnostic whose sample
 *                                                converged weeks ago, run on all 24 passes)
 *
 * This suite pins the two fixes:
 *   1. the collector is loaded only after a one-row query finds a submitted job, and a
 *      failed query falls through to the full pass (so it can never hide a job);
 *   2. the SEO sample runs only in the daily Vercel-cron pass.
 *
 * Source guards (comments stripped), each with a mutation control.
 * Run: npx tsx lib/content/image-batch/__qa__/idle-pass-cost.qa.ts
 */
import fs from 'node:fs'
import path from 'node:path'

let pass = 0, fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++ } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const read = (f: string) => strip(fs.readFileSync(path.join(process.cwd(), f), 'utf8'))

const imageSrc = read('lib/content/image-batch/isolated.ts')
const cronSrc = read('app/api/content/automation/cron/route.ts')

const imageOk = (s: string) => {
  const pre = s.search(/from\('inline_image_batch_requests'\)\s*\.select\('id'\)\s*\.eq\('status', 'submitted'\)\s*\.limit\(1\)/)
  const load = s.search(/await import\('\.\/inline-image-batch'\)/)
  return {
    lazy: load > -1 && !/^import\s+\{[^}]*\}\s+from '\.\/inline-image-batch'/m.test(s),
    ordered: pre > -1 && load > -1 && pre < load,
    skipsOnEmpty: /!error && Array\.isArray\(data\) && data\.length === 0/.test(s) && /jobsChecked: 0, stored: 0, failed: 0, stillRunning: 0/.test(s),
  }
}
const seoGuarded = (s: string) => /if \(dailyStallCheck\) await runIsolatedSeoBackfillSample\(/.test(s)

const a = imageOk(imageSrc)
check('A1 the collector module is imported lazily, never at the top of isolated.ts', a.lazy)
check('A2 the one-row "submitted" query runs before the collector is loaded', a.ordered)
check('A3 an empty answer (and only a clean empty answer) skips the pass; an error falls through', a.skipsOnEmpty)
check('B1 the SEO sample runs only when this is the daily pass', seoGuarded(cronSrc))
check('B2 it is still called, with its own deadline', /runIsolatedSeoBackfillSample\(undefined, \{ startedAtMs/.test(cronSrc))

// ── MUTATION CONTROLS ────────────────────────────────────────────────────
const hoisted = "import { runInlineImageBatchPass } from './inline-image-batch'\n" + imageSrc
check('MUTATION CONTROL: hoisting the collector import back to the top fails A1', !imageOk(hoisted).lazy)
const noPre = imageSrc.replace(/\.eq\('status', 'submitted'\)\s*\.limit\(1\)/, '.limit(1)')
check('MUTATION CONTROL: dropping the status filter from the pre-check fails A2', !imageOk(noPre).ordered)
const swallow = imageSrc.replace('!error && Array.isArray(data) && data.length === 0', 'Array.isArray(data) && data.length === 0')
check('MUTATION CONTROL: ignoring the query error (skip on failure) fails A3', !imageOk(swallow).skipsOnEmpty)
const unconditional = cronSrc.replace('if (dailyStallCheck) await runIsolatedSeoBackfillSample(', 'await runIsolatedSeoBackfillSample(')
check('MUTATION CONTROL: calling the sample on every pass fails B1', !seoGuarded(unconditional))

console.log(`${pass} passed, ${fail} failed`)
if (fail > 0) process.exit(1)
export {}
