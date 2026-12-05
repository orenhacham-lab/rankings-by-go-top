/**
 * Recording and the weekly measurement pass, against an in-memory database that honours ON CONFLICT DO NOTHING.
 * Proves: flags off = zero reads and writes; one row per dedupe key; a measurement can never be taken twice, even by racing
 * runs; each project sees only its own history; a missing table degrades to nothing; a blog proposal becomes executed only
 * when its page is later seen to change, with weaker confidence; the gates (production, Sunday 06:00 UTC, time budget).
 * Run: npx tsx lib/learning/__qa__/job-store.qa.ts
 */
import { FakeAdmin } from '@/lib/__qa__/_fake-admin'
import { recordLearningAction } from '../record'
import { runLearningJob, runLearningPass } from '../job'
import { insertAction, insertMeasurement } from '../store'
import { proposalsOf, recordBlogProposals } from '../blog'
import type { ArticleOutcome } from '@/lib/blog/auto/outcomes'

let pass = 0, fail = 0
const check = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`) } }
type Row = Record<string, unknown>

/** FakeAdmin's upsert overwrites; PostgREST's `ignoreDuplicates` does not. Model the real behaviour for the QA. */
let seq = 0
function realistic(fake: FakeAdmin): FakeAdmin {
  const from = fake.from.bind(fake)
  fake.from = ((name: string) => {
    const q = from(name) as unknown as { upsert: (p: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => unknown }
    const upsert = q.upsert.bind(q)
    q.upsert = (payload, opts) => {
      if (!opts?.ignoreDuplicates || !opts.onConflict) return upsert(payload, opts)
      const cols = opts.onConflict.split(',').map((c) => c.trim())
      const existing = fake.tables[name] ?? []
      const fresh = (Array.isArray(payload) ? payload : [payload]).filter((it) => !existing.some((r) => cols.every((c) => r[c] === it[c])))
      return upsert(fresh.map((it) => ({ id: `row-${++seq}`, ...it })), opts)
    }
    return q
  }) as typeof fake.from
  return fake
}

const ON = { LEARNING_RECORD_ENABLED: 'true' }
const hist = (project: string, windowEnd: string, targetPos: number, otherPos: number, targetImpr = 400): Row[] => [
  { project_id: project, window_days: 28, window_end: windowEnd, query: 'q1', page: '/a', impressions: targetImpr, clicks: 0, position: targetPos },
  ...Array.from({ length: 5 }, (_, i) => ({ project_id: project, window_days: 28, window_end: windowEnd, query: `o${i}`, page: `/o${i}`, impressions: 100, clicks: 0, position: otherPos })),
]
const NOW = new Date('2026-12-06T06:10:00Z') // a Sunday

async function main() {
  // ── flags off: nothing is read or written ────────────────────────────────
  let touched = 0
  const spy: Record<string, { select: () => null; insert: () => null; upsert: () => null; update: () => null; delete: () => null }> = {}
  for (const t of ['learning_actions', 'learning_measurements', 'gsc_page_query_history']) spy[t] = { select: () => (touched++, null), insert: () => (touched++, null), upsert: () => (touched++, null), update: () => (touched++, null), delete: () => (touched++, null) }
  const off = realistic(new FakeAdmin({}, spy))
  check('record flag OFF: recordLearningAction returns "off"', await recordLearningAction(off as never, { projectId: 'P', source: 's', strategyKey: 'k', targetUrl: '/a', targetQueries: [], hypothesis: 'h', executedAt: NOW.toISOString() }, {}) === 'off')
  check('record flag OFF: the job returns "off"', (await runLearningJob(off as never, { env: { VERCEL_ENV: 'production' }, now: NOW })).status === 'off')
  check('record flag OFF: not one read or write happened', touched === 0)
  check('only the exact string "true" turns it on', await recordLearningAction(off as never, { projectId: 'P', source: 's', strategyKey: 'k', targetUrl: '/a', targetQueries: [], hypothesis: 'h' }, { LEARNING_RECORD_ENABLED: '1' }) === 'off')

  // ── recording ────────────────────────────────────────────────────────────
  const db = realistic(new FakeAdmin({ gsc_page_query_history: [...hist('P', '2026-10-18', 12, 20), ...hist('P', '2026-10-10', 30, 20), ...hist('Q', '2026-10-18', 3, 3)] }))
  const rec = { projectId: 'P', source: 'customer_marked_handled', strategyKey: 'improve_ctr', targetUrl: '/a', targetQueries: ['q1'], hypothesis: 'h', executedAt: '2026-10-20T10:00:00Z' }
  check('an executed action is inserted', await recordLearningAction(db as never, rec, ON) === 'inserted')
  const row = db.tables.learning_actions[0] as Row & { baseline: { windowEnd: string; rows: unknown[] } }
  check('its baseline is the newest snapshot before the action, of THIS project, target rows only', row.baseline.windowEnd === '2026-10-18' && row.baseline.rows.length === 1)
  check('the same action on the same day is a duplicate: still one row', await recordLearningAction(db as never, rec, ON) === 'duplicate' && db.tables.learning_actions.length === 1)
  check('the same action on ANOTHER project is its own row', await recordLearningAction(db as never, { ...rec, projectId: 'Q' }, ON) === 'inserted' && db.tables.learning_actions.length === 2)
  // not deployed
  const nd = realistic(new FakeAdmin({}, { learning_actions: { upsert: () => ({ code: '42P01', message: 'relation "learning_actions" does not exist' }) } }))
  check('tables not deployed: "not_deployed", no throw', await insertAction(nd as never, { projectId: 'P', source: 's', strategyKey: 'k', targetUrl: '/a', targetQueries: [], hypothesis: '', status: 'proposed', executedVia: null, executedAt: null, baseline: null, dedupeKey: 'd' }) === 'not_deployed')
  const boom = realistic(new FakeAdmin({}, { gsc_page_query_history: { select: () => ({ message: 'connection reset' }) }, learning_actions: { upsert: () => ({ message: 'connection reset' }) } }))
  check('a database failure while recording never throws', await recordLearningAction(boom as never, rec, ON).then((x) => x === 'error' || x === 'inserted' || x === 'duplicate'))

  // ── the pass ─────────────────────────────────────────────────────────────
  const world = (): FakeAdmin => realistic(new FakeAdmin({
    projects: [],
    gsc_page_query_history: [
      ...hist('P', '2026-10-18', 12, 20), ...hist('P', '2026-11-05', 9, 20), ...hist('P', '2026-11-20', 7, 20),
      // project Q has an IMPROVING page too, but its own action has no baseline: P's data must never fill that in.
      ...hist('Q', '2026-11-20', 7, 20),
    ],
  }))
  const w = world()
  await recordLearningAction(w as never, { ...rec, strategyKey: 'improve_page' }, ON)
  await recordLearningAction(w as never, { ...rec, projectId: 'Q', source: 'site_fix', strategyKey: 'improve_page' }, ON)
  const pass1 = await runLearningPass(w as never, NOW, Date.now() + 10_000)
  const ms = w.tables.learning_measurements as Row[]
  const of = (p: string, win: number) => ms.find((m) => m.project_id === p && m.window_days === win)
  check('the pass ran', pass1.status === 'ran')
  check('P: window 14 (snapshot 11-05) and 28 (snapshot 11-20) are measured; 56 and 90 are not yet due', !!of('P', 14) && !!of('P', 28) && !of('P', 56) && !of('P', 90))
  check('P 28d: success (position 12 -> 7, flat control)', of('P', 28)?.outcome === 'success')
  check('P 14d: success but only low confidence (short window)', of('P', 14)?.outcome === 'success' && of('P', 14)?.confidence === 'low')
  check('a customer-marked action can never reach HIGH confidence', of('P', 28)?.confidence !== 'high')
  check('Q has no baseline of its own: inconclusive no_baseline (P\'s history is never borrowed)', of('Q', 28)?.outcome === 'inconclusive' && (of('Q', 28)?.reasons as string[]).includes('no_baseline'))
  const before = ms.length
  await runLearningPass(w as never, NOW, Date.now() + 10_000)
  check('a second run adds NOTHING (a measurement is taken once)', ms.length === before)
  await Promise.all([1, 2, 3, 4].map(() => runLearningPass(w as never, NOW, Date.now() + 10_000)))
  check('four racing runs still add nothing', ms.length === before)
  check('(action, window) is unique in the table', new Set(ms.map((m) => `${m.action_id}:${m.window_days}`)).size === ms.length)
  check('direct double insert is reported as duplicate', await insertMeasurement(w as never, { actionId: String((w.tables.learning_actions[0] as Row).id), projectId: 'P', windowDays: 28, afterWindowEnd: '2026-11-20', outcome: 'failure', confidence: 'high', reasons: [], result: {} }) === 'duplicate' && of('P', 28)?.outcome === 'success')
  // later: the 56-day window becomes due
  await runLearningPass(w as never, new Date('2026-12-20T06:00:00Z'), Date.now() + 10_000)
  check('two weeks later with no snapshot: still waiting, nothing invented', !of('P', 56))
  w.tables.gsc_page_query_history.push(...hist('P', '2026-12-17', 7, 20))
  await runLearningPass(w as never, new Date('2026-12-20T06:00:00Z'), Date.now() + 10_000)
  check('when the 56-day snapshot arrives, the 56-day window is measured', of('P', 56)?.outcome === 'success')
  check('the table only ever holds success / failure / inconclusive', ms.every((m) => ['success', 'failure', 'inconclusive'].includes(String(m.outcome))))
  // no data at all
  const nodata = world()
  nodata.tables.gsc_page_query_history.length = 0
  nodata.tables.learning_actions = [{ id: 'z', project_id: 'P', source: 's', strategy_key: 'k', target_url: '/a', target_queries: [], status: 'executed', executed_at: '2026-10-01T00:00:00Z', baseline: null, baseline_window_end: null, created_at: '2026-10-01T00:00:00Z' }]
  await runLearningPass(nodata as never, new Date('2026-12-06T06:00:00Z'), Date.now() + 10_000)
  check('long past the span and no snapshot: inconclusive "no_data", never a guess', (nodata.tables.learning_measurements as Row[]).some((m) => m.window_days === 28 && m.outcome === 'inconclusive' && (m.reasons as string[]).includes('no_data')))

  // ── blog proposal → executed only when the page is seen to change ────────
  const blog = world()
  const table = [{ verdict: 'improve', target: { query: 'q1', page: '/a', impressions: 100, clicks: 0, position: 12 }, reason: 'r', locale: 'ja', slug: 's', impressions: 1, clicks: 0, bestPosition: 12, earningQuery: 'q1' }] as unknown as ArticleOutcome[]
  check('proposalsOf keeps only improve/retarget with a target', proposalsOf([...table, { ...table[0], verdict: 'holding', target: null } as ArticleOutcome]).length === 1)
  check('a proposal is recorded as PROPOSED, not executed', await recordBlogProposals(blog as never, 'P', table, ON) === 1 && (blog.tables.learning_actions[0] as Row).status === 'proposed')
  check('the same proposal next week is not recorded again', await recordBlogProposals(blog as never, 'P', table, ON) === 0 && blog.tables.learning_actions.length === 1)
  check('flag off: no proposal', await recordBlogProposals(blog as never, 'P', table, {}) === 0)
  ;(blog.tables.learning_actions[0] as Row).created_at = '2026-10-10T00:00:00Z'
  await runLearningPass(blog as never, NOW, Date.now() + 10_000, { pageUpdatedAt: async () => null })
  check('page unchanged: the proposal stays proposed and nothing is measured', (blog.tables.learning_actions[0] as Row).status === 'proposed' && !(blog.tables.learning_measurements ?? []).length)
  const res = await runLearningPass(blog as never, NOW, Date.now() + 10_000, { pageUpdatedAt: async () => '2026-10-20T10:00:00Z' })
  const a = blog.tables.learning_actions[0] as Row
  check('page changed after the proposal: executed via detected_update, baseline taken', a.status === 'executed' && a.executed_via === 'detected_update' && a.baseline_window_end === '2026-10-18' && res.status === 'ran' && res.detectedExecutions === 1)
  check('and it is then measured like any other', (blog.tables.learning_measurements as Row[]).some((m) => m.window_days === 28))
  check('a change within a day of the proposal is not taken as the action', await (async () => {
    const b = world(); await recordBlogProposals(b as never, 'P', table, ON)
    ;(b.tables.learning_actions[0] as Row).created_at = '2026-10-20T00:00:00Z'
    await runLearningPass(b as never, NOW, Date.now() + 10_000, { pageUpdatedAt: async () => '2026-10-20T10:00:00Z' })
    return (b.tables.learning_actions[0] as Row).status === 'proposed'
  })())

  // ── the gates ────────────────────────────────────────────────────────────
  const g = realistic(new FakeAdmin({}))
  check('not production: not_production', (await runLearningJob(g as never, { env: { ...ON }, now: NOW })).status === 'not_production')
  check('not Sunday 06:00 UTC: not_due', (await runLearningJob(g as never, { env: { ...ON, VERCEL_ENV: 'production' }, now: new Date('2026-12-05T06:10:00Z') })).status === 'not_due')
  check('no time left in the run: no_time', (await runLearningJob(g as never, { env: { ...ON, VERCEL_ENV: 'production' }, now: NOW, startedAtMs: Date.now() - 299_000, maxDurationMs: 300_000 })).status === 'no_time')
  check('nothing open: nothing_open', (await runLearningJob(g as never, { env: { ...ON, VERCEL_ENV: 'production' }, now: NOW, startedAtMs: Date.now(), maxDurationMs: 300_000 })).status === 'nothing_open')
  const down = realistic(new FakeAdmin({}, { learning_actions: { select: () => ({ code: '42P01', message: 'does not exist' }) } }))
  check('tables missing: the pass reports error and does not throw', (await runLearningPass(down as never, NOW, Date.now() + 5_000)).status === 'error')

  console.log(`${pass} passed, ${fail} failed`)
  if (fail) process.exit(1)
}
main()
export {}
