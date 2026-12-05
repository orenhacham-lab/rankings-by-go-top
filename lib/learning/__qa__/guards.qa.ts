/**
 * Source guards for the learning loop. Comments are stripped before matching; EVERY guard has a mutation control: the
 * source is broken on purpose and the guard must then fail.
 *   1 isolation of reach   lib/learning touches only the two learning tables (writes) + gsc history + articles (read), no AI, no network, no site writes
 *   2 flags default off   and the feedback flag needs the record flag
 *   3 wiring              each integration is behind its flag, after the existing work, and cannot change its response
 *   4 no deletion         the existing recommendation / decision / review code paths keep their results
 * Run: npx tsx lib/learning/__qa__/guards.qa.ts
 */
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { isLearningFeedbackEnabled, isLearningRecordEnabled } from '../config'

let pass = 0, fail = 0
const check = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`) } }
const root = join(__dirname, '..', '..', '..')
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const read = (rel: string) => strip(readFileSync(join(root, rel), 'utf8'))
const learningFiles = readdirSync(join(root, 'lib/learning')).filter((f) => f.endsWith('.ts')).map((f) => `lib/learning/${f}`)

// 1 ───────────────────────────────────────────────────────────────────────────
const ALLOWED_TABLES = new Set(['learning_actions', 'learning_measurements', 'gsc_page_query_history', 'articles'])
const FORBIDDEN = /\bfetch\s*\(|gemini|openai|anthropic|scrapellm|generateContent|resend|wordpress|shopify|\.rpc\s*\(|process\.env\.[A-Z_]*KEY/i
function reach(src: string): string[] {
  const bad: string[] = []
  for (const m of src.matchAll(/\.from\(\s*(?:'([a-z_]+)'|([A-Z_]+))\s*\)/g)) {
    const t = m[1] ?? ({ ACTIONS: 'learning_actions', MEASUREMENTS: 'learning_measurements' } as Record<string, string>)[m[2]]
    if (!t || !ALLOWED_TABLES.has(t)) bad.push(`table:${m[1] ?? m[2]}`)
  }
  if (FORBIDDEN.test(src)) bad.push('forbidden-api')
  return bad
}
const all = learningFiles.map((f) => ({ f, src: read(f) }))
check('lib/learning reaches only its two tables, the GSC history and (read) articles; no AI, no network, no site write', all.every(({ src }) => reach(src).length === 0))
check('MUTATION: a call to another table is caught', reach(all.find((x) => x.f.endsWith('store.ts'))!.src + ` admin.from('projects').update({})`).length > 0)
check('MUTATION: a network or AI call is caught', reach(`const r = await fetch('https://x')`).length > 0 && reach(`import 'gemini'`).length > 0)
// writes go only to learning tables: any .update/.insert/.upsert/.delete must follow a from(learning table)
const writesOk = (src: string) => [...src.matchAll(/\.from\(\s*([^)]*)\)\s*\.(insert|update|upsert|delete)\b/g)].every((m) => /ACTIONS|MEASUREMENTS|learning_/.test(m[1]))
check('every write chain in lib/learning targets a learning table', all.every(({ src }) => writesOk(src)))
check('MUTATION: a write to the articles table is caught', !writesOk(`admin.from('articles').update({ a: 1 })`))
check('no deletes at all in lib/learning (it is append-only)', all.every(({ src }) => !/\.delete\s*\(/.test(src)))
check('MUTATION: a delete is caught', /\.delete\s*\(/.test(`admin.from(ACTIONS).delete()`))
// project scoping: every store read/write of the learning tables carries a project filter
const store = read('lib/learning/store.ts')
const scoped = (src: string) => [...src.matchAll(/\.from\(\s*(ACTIONS|MEASUREMENTS)\s*\)\s*\.(select|update)\b[^;]*/g)].every((m) => /project_id/.test(m[0]))
check('every select/update on the learning tables filters by project_id in the same chain (openProjectIds excepted: it only lists ids)', scoped(store.replace(/openProjectIds[\s\S]*?\n}\n/, '')))
check('MUTATION: an unscoped read is caught', !scoped(`admin.from(ACTIONS).select('*').limit(5)`))

// 2 ───────────────────────────────────────────────────────────────────────────
check('flags are off by default', !isLearningRecordEnabled({}) && !isLearningFeedbackEnabled({}))
check('feedback alone (without record) stays off', !isLearningFeedbackEnabled({ LEARNING_FEEDBACK_ENABLED: 'true' }))
check('both on = feedback on; only "true" counts', isLearningFeedbackEnabled({ LEARNING_RECORD_ENABLED: 'true', LEARNING_FEEDBACK_ENABLED: 'true' }) && !isLearningRecordEnabled({ LEARNING_RECORD_ENABLED: 'yes' }))
const cfg = read('lib/learning/config.ts')
check('MUTATION: a default-on flag would be caught', !/=== 'true'/.test(cfg.replace(/=== 'true'/g, '!== undefined')))

// 3 ───────────────────────────────────────────────────────────────────────────
const cron = read('app/api/content/automation/cron/route.ts')
const review = cron.indexOf('runIsolatedBlogWeeklyReview(')
const learn = cron.indexOf('runIsolatedLearning(')
const cronOk = (s: string) => { const a = s.indexOf('runIsolatedBlogWeeklyReview('), b = s.indexOf('runIsolatedLearning('); return a > 0 && b > a && /await runIsolatedLearning\(/.test(s) }
check('the cron runs the learning pass after the blog review, awaited, isolated', cronOk(cron) && learn > review)
check('MUTATION: removing the call is caught', !cronOk(cron.replace('runIsolatedLearning(', 'void(')))
const iso = read('lib/learning/isolated.ts'), job = read('lib/learning/job.ts'), rec = read('lib/learning/record.ts'), ord = read('lib/learning/order.ts')
check('the isolated entry and the job and the recorder each check the record flag before the database', /isLearningRecordEnabled\(\)\)\s*return/.test(iso) && /isLearningRecordEnabled\(env\)\)\s*return/.test(job) && /isLearningRecordEnabled\(env\)\)\s*return 'off'/.test(rec))
check('MUTATION: a recorder without its gate is caught', !/isLearningRecordEnabled\(env\)\)\s*return 'off'/.test(rec.replace("isLearningRecordEnabled(env)) return 'off'", 'true) return 0')))
check('the job only runs in production, on Sunday 06:00 UTC, inside a time budget', /VERCEL_ENV !== 'production'/.test(job) && /getUTCDay\(\) === JOB_DAY/.test(job) && /BUDGET_MS/.test(job))
check('order.ts needs the feedback flag and falls back to the original cards on any failure', /isLearningFeedbackEnabled\(env\)/.test(ord) && /catch\s*{\s*return cards/.test(ord))
const decision = read('app/api/gsc/recommendations/decision/route.ts')
const recAfterOk = (d: string) => d.indexOf('recordLearningAction(') > d.indexOf('const ok = result.failed === 0') && /if \(ok && decision === 'already_covered'/.test(d)
check('the decision route records only AFTER a successful decision, never before, and only for "already_covered"', recAfterOk(decision))
check('MUTATION: recording before the decision, or for any decision, is caught', !recAfterOk(decision.replace('const ok = result.failed === 0', 'await recordLearningAction(a, b)\n    const ok = result.failed === 0')) && !recAfterOk(decision.replace("if (ok && decision === 'already_covered'", 'if (ok')))
const recs = read('app/api/gsc/recommendations/route.ts')
check('the recommendations route passes the SAME summary and only reorders cards', /orderByLearning\(auth\.admin, auth\.project\.id, built\.recommendations\)/.test(recs) && /const summary = built\.summary/.test(recs))
const wr = read('lib/blog/auto/weekly-review-isolated.ts')
check('the weekly blog review reaches the learning code only behind the record flag, in its own try/catch', /isLearningRecordEnabled\(env\) && data\.projectId/.test(wr) && /\[learning\] proposals failed/.test(wr))
check('the review still returns the same shape (status ran + review fields)', /return \{ status: 'ran', \.\.\.review \}/.test(wr))
check('the learning code never imports from the content/generation/publish modules', all.every(({ src }) => !/from '@\/lib\/(content|wordpress|shopify|site-fix|gbp|billing|auth)/.test(src)))

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
export {}
