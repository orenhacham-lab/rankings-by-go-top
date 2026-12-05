/**
 * The measurement rules: what counts as success, failure, inconclusive and not-yet-evaluable, and every reason the
 * answer must stay "inconclusive" (thin data, no baseline, overlap, a short window, no control group).
 * Each protection has a CONTROL: the same input without the protection must reach the wrong conclusion.
 * Run: npx tsx lib/learning/__qa__/measure.qa.ts
 */
import { afterRange, baselineFor, measureAction, pickAfterSnapshot, pickBaselineSnapshot } from '../measure'
import type { SnapRow, Snapshot } from '../types'

let pass = 0, fail = 0
const check = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`) } }

const row = (query: string, page: string, impressions: number, position: number): SnapRow => ({ query, page, impressions, clicks: 0, position })
const TARGET = '/a'
/** A site: the target page plus `n` other pages, 100 impressions each, so a control exists. */
const site = (windowEnd: string, targetPos: number, targetImpr: number, otherPos: number, otherImpr = 100): Snapshot => ({
  windowEnd,
  rows: [row('q1', TARGET, targetImpr, targetPos), ...Array.from({ length: 5 }, (_, i) => row(`o${i}`, `/o${i}`, otherImpr, otherPos))],
})
const action = (baseline: Snapshot | null, executedAt = '2026-10-20T10:00:00Z') => ({ targetUrl: TARGET, targetQueries: [] as string[], executedAt, baseline })
const run = (before: Snapshot, after: Snapshot, w: 14 | 28 | 56 | 90 = 28, others: { id: string; targetUrl: string; targetQueries: string[]; executedAt: string | null }[] = [], useSite = true) =>
  measureAction({ action: action(baselineFor(before, TARGET, [])), windowDays: w, after, baselineSite: useSite ? before : null, others })

const B = site('2026-10-18', 12, 400, 20)

// success, with a flat control
let r = run(B, site('2026-11-20', 7, 400, 20))
check('a 5-position gain on 400 impressions with a flat control is a success', r.outcome === 'success')
check('and it reaches high confidence (28d, 200+ impressions, control ok, 2x the noise floor)', r.confidence === 'high')
// failure
r = run(B, site('2026-11-20', 17, 400, 20))
check('a 5-position loss is a failure', r.outcome === 'failure')
// noise
r = run(B, site('2026-11-20', 11.2, 400, 20))
check('a 0.8-position move is inside the noise floor: inconclusive', r.outcome === 'inconclusive' && r.reasons.includes('within_noise'))
// seasonality / site-wide shift
const lifted = run(B, site('2026-11-20', 7, 400, 15))
check('the whole site gaining 5 positions cancels the target gaining 5: inconclusive (seasonality / site-wide shift)', lifted.outcome === 'inconclusive')
check('CONTROL for the control group: without a control group the same data reads as a (low-confidence) success', (() => {
  const x = run(B, site('2026-11-20', 7, 400, 15), 28, [], false)
  return x.outcome === 'success' && x.confidence === 'low' && x.reasons.includes('no_reliable_control')
})())
// impressions lost
r = run(B, site('2026-11-20', 7, 150, 20))
check('a position gain bought with losing most impressions is not a success', r.outcome !== 'success')
// thin data
r = run({ ...B, rows: [row('q1', TARGET, 20, 12), ...B.rows.slice(1)] }, site('2026-11-20', 5, 20, 20))
check('20 impressions are too thin to conclude anything', r.outcome === 'inconclusive' && r.reasons.includes('insufficient_impressions'))
// baseline problems
check('no baseline: inconclusive', measureAction({ action: action(null), windowDays: 28, after: site('2026-11-20', 7, 400, 20), others: [] }).reasons.includes('no_baseline'))
check('a baseline 30 days old: inconclusive', (() => {
  const old = site('2026-09-20', 12, 400, 20)
  return measureAction({ action: action(baselineFor(old, TARGET, [])), windowDays: 28, after: site('2026-11-20', 7, 400, 20), baselineSite: old, others: [] }).reasons.includes('baseline_too_old')
})())
// overlap
const overlap = [{ id: 'x', targetUrl: TARGET, targetQueries: [], executedAt: '2026-11-01T00:00:00Z' }]
r = run(B, site('2026-11-20', 7, 400, 20), 28, overlap)
check('another action on the same page inside the span makes it inconclusive (overlapping_change)', r.outcome === 'inconclusive' && r.reasons.includes('overlapping_change'))
check('CONTROL: the same action OUTSIDE the span does not', run(B, site('2026-11-20', 7, 400, 20), 28, [{ ...overlap[0], executedAt: '2026-09-01T00:00:00Z' }]).outcome === 'success')
check('an action on ANOTHER page does not block (and its page leaves the control group)', run(B, site('2026-11-20', 7, 400, 20), 28, [{ id: 'y', targetUrl: '/o1', targetQueries: [], executedAt: '2026-11-01T00:00:00Z' }]).outcome === 'success')
check('another action sharing a QUERY blocks too', measureAction({
  action: { ...action(baselineFor(B, TARGET, ['q1'])), targetQueries: ['q1'] }, windowDays: 28, after: site('2026-11-20', 7, 400, 20), baselineSite: B,
  others: [{ id: 'z', targetUrl: '/elsewhere', targetQueries: ['Q1'], executedAt: '2026-11-01T00:00:00Z' }],
}).reasons.includes('overlapping_change'))
// short window
r = run(B, site('2026-11-05', 17, 400, 20), 14)
check('a 14-day window can never say failure', r.outcome !== 'failure')
r = run(B, site('2026-11-05', 7, 400, 20), 14)
check('a 14-day success is low confidence', r.outcome === 'success' && r.confidence === 'low' && r.reasons.includes('window_includes_pre_action_days'))
// vocabulary
const all = [run(B, site('2026-11-20', 7, 400, 20)), run(B, site('2026-11-20', 17, 400, 20)), run(B, site('2026-11-20', 11.5, 400, 20))]
check('only success / failure / inconclusive are ever produced', all.every((x) => ['success', 'failure', 'inconclusive'].includes(x.outcome)))
check('the numbers behind a verdict are returned', all[0].numbers.positionDelta !== null && all[0].numbers.noiseFloor !== null)

// not yet evaluable, ready, no data
const now = (d: string) => Date.parse(`${d}T12:00:00Z`)
const snaps = [site('2026-11-20', 7, 400, 20)]
check('before the window ends: not yet evaluable', pickAfterSnapshot('2026-10-20T10:00:00Z', 28, [], now('2026-11-10')).state === 'not_yet_evaluable')
check('window over, no snapshot yet: still not yet evaluable (we wait)', pickAfterSnapshot('2026-10-20T10:00:00Z', 28, [], now('2026-11-20')).state === 'not_yet_evaluable')
check('a snapshot inside [exec+28, exec+34] answers', pickAfterSnapshot('2026-10-20T10:00:00Z', 28, snaps, now('2026-11-25')).state === 'ready')
check('a snapshot BEFORE the window ends does not answer it', pickAfterSnapshot('2026-10-20T10:00:00Z', 28, [site('2026-11-10', 7, 400, 20)], now('2026-11-25')).state === 'not_yet_evaluable')
check('two weeks past the span with nothing: no_data', pickAfterSnapshot('2026-10-20T10:00:00Z', 28, [], now('2026-12-10')).state === 'no_data')
check('afterRange is exec+W .. +6', JSON.stringify(afterRange('2026-10-20T10:00:00Z', 28)) === '{"from":"2026-11-17","to":"2026-11-23"}')
check('the baseline is the newest snapshot on or before the action', pickBaselineSnapshot('2026-10-20T10:00:00Z', [site('2026-10-10', 1, 1, 1), site('2026-10-18', 1, 1, 1), site('2026-10-25', 1, 1, 1)])?.windowEnd === '2026-10-18')
check('baselineFor keeps only the target page (bounded)', baselineFor(B, TARGET, [])!.rows.length === 1)

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
export {}
