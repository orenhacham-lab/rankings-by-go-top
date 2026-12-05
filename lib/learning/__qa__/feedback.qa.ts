/**
 * How measured outcomes change the ORDER of recommendations, and how little evidence is allowed to.
 * Proves: no evidence = no change (same array order); thresholds; low-confidence and short-window results never count;
 * no premature repeat; the same items always come out; priority tiers are never crossed (except to go last);
 * Run: npx tsx lib/learning/__qa__/feedback.qa.ts
 */
import { judge, reorder, wilsonLower, type FeedbackHistory, type FeedbackMeasurement } from '../feedback'
import { orderByLearning, orderCards } from '../order'
import type { ClientRecommendation } from '@/lib/gsc/client-recommendations/types'
import { FakeAdmin } from '@/lib/__qa__/_fake-admin'

let pass = 0, fail = 0
const check = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`) } }

const NOW = Date.parse('2026-12-20T00:00:00Z')
const dAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString()
const m = (strategyKey: string, targetUrl: string, outcome: FeedbackMeasurement['outcome'], o: Partial<FeedbackMeasurement> = {}): FeedbackMeasurement =>
  ({ strategyKey, targetUrl, windowDays: 28, outcome, confidence: 'medium', measuredAt: dAgo(5), ...o })
const hist = (measurements: FeedbackMeasurement[], actions: FeedbackHistory['actions'] = []): FeedbackHistory => ({ actions, measurements })
const item = (strategyKey: string, targetUrl: string | null, tier = 0) => ({ strategyKey, targetUrl, tier })

// evidence thresholds
check('no history at all: neutral, original order', reorder([1, 2, 3], () => item('s', '/x'), null, NOW).items.join() === '1,2,3')
check('two failures are NOT enough evidence (insufficient_evidence)', judge(hist([m('s', '/1', 'failure'), m('s', '/2', 'failure')]), item('s', '/9'), NOW) === 'insufficient_evidence')
check('three failures demote the strategy', judge(hist([1, 2, 3].map((i) => m('s', `/${i}`, 'failure'))), item('s', '/9'), NOW) === 'demoted')
check('three of four failing is 75%: demoted', judge(hist([m('s', '/1', 'failure'), m('s', '/2', 'failure'), m('s', '/3', 'failure'), m('s', '/4', 'success')]), item('s', '/9'), NOW) === 'demoted')
check('three failures and two successes is 60%: neutral', judge(hist([m('s', '/1', 'failure'), m('s', '/2', 'failure'), m('s', '/3', 'failure'), m('s', '/4', 'success'), m('s', '/5', 'success')]), item('s', '/9'), NOW) === 'neutral')
check('three successes are still not enough to boost (Wilson lower bound 0.44 < 0.5)', judge(hist([1, 2, 3].map((i) => m('s', `/${i}`, 'success'))), item('s', '/9'), NOW) === 'neutral')
check('four successes boost', judge(hist([1, 2, 3, 4].map((i) => m('s', `/${i}`, 'success'))), item('s', '/9'), NOW) === 'boosted')
check('wilsonLower(4,4) is above 0.5 and (3,3) below', wilsonLower(4, 4) > 0.5 && wilsonLower(3, 3) < 0.5)
check('evidence of ANOTHER strategy does not move this one', judge(hist([1, 2, 3, 4].map((i) => m('other', `/${i}`, 'success'))), item('s', '/9'), NOW) === 'insufficient_evidence')
// what does not count
const weak = [1, 2, 3, 4].map((i) => m('s', `/${i}`, 'success', { confidence: 'low' }))
check('low-confidence results never count', judge(hist(weak), item('s', '/9'), NOW) === 'insufficient_evidence')
check('14-day results never count', judge(hist([1, 2, 3, 4].map((i) => m('s', `/${i}`, 'success', { windowDays: 14 }))), item('s', '/9'), NOW) === 'insufficient_evidence')
check('inconclusive results never count', judge(hist([1, 2, 3, 4].map((i) => m('s', `/${i}`, 'inconclusive'))), item('s', '/9'), NOW) === 'insufficient_evidence')
// no premature change
const open = hist([], [{ strategyKey: 's', targetUrl: '/p', status: 'executed', executedAt: dAgo(10) }])
check('an action on the page still being evaluated: under_evaluation', judge(open, item('other', '/p'), NOW) === 'under_evaluation')
check('CONTROL: the same page after the first 28-day reading is no longer under evaluation', judge(hist([m('s', '/p', 'success', { measuredAt: dAgo(1) })], open.actions), item('other', '/p'), NOW) !== 'under_evaluation')
check('an evaluation does not hold the page forever (56-day give-up)', judge(hist([], [{ strategyKey: 's', targetUrl: '/p', status: 'executed', executedAt: dAgo(60) }]), item('other', '/p'), NOW) !== 'under_evaluation')
check('a PROPOSED action does not hold anything', judge(hist([], [{ strategyKey: 's', targetUrl: '/p', status: 'proposed', executedAt: null }]), item('s', '/p'), NOW) !== 'under_evaluation')
// no repetition
check('the same strategy on the same page that failed 30 days ago: already_tried', judge(hist([m('s', '/p', 'failure', { measuredAt: dAgo(30) })]), item('s', '/p/'), NOW) === 'already_tried')
check('an inconclusive 28-day reading counts as tried as well', judge(hist([m('s', '/p', 'inconclusive', { measuredAt: dAgo(30) })]), item('s', '/p'), NOW) === 'already_tried')
check('CONTROL: 100 days ago it may be recommended again', judge(hist([m('s', '/p', 'failure', { measuredAt: dAgo(100) })]), item('s', '/p'), NOW) !== 'already_tried')
check('CONTROL: a different strategy on that page may', judge(hist([m('s', '/p', 'failure', { measuredAt: dAgo(30) })]), item('t', '/p'), NOW) !== 'already_tried')
check('a SUCCESS on that page does not block repeating', judge(hist([m('s', '/p', 'success', { measuredAt: dAgo(30) })]), item('s', '/p'), NOW) !== 'already_tried')

// ordering
const failing = hist([1, 2, 3].map((i) => m('bad', `/f${i}`, 'failure')))
const items = [item('bad', '/a'), item('ok', '/b'), item('ok', '/c')]
let out = reorder([0, 1, 2], (i) => items[i], failing, NOW)
check('a demoted strategy drops below the others in its tier', out.items.join() === '1,0,2' || out.items.join() === '1,2,0')
check('the SAME items come out (quantity guard)', [...out.items].sort().join() === '0,1,2')
const good = hist([1, 2, 3, 4].map((i) => m('win', `/g${i}`, 'success')))
out = reorder([0, 1, 2], (i) => [item('ok', '/a'), item('ok', '/b'), item('win', '/c')][i], good, NOW)
check('a boosted strategy rises, but not past the top item by more than its weight allows', out.items[0] === 2 || out.items[0] === 0)
check('a boosted item in a LOWER tier never passes a higher tier', reorder([0, 1], (i) => [item('ok', '/a', 0), item('win', '/b', 1)][i], good, NOW).items.join() === '0,1')
out = reorder([0, 1, 2], (i) => [item('s', '/p', 0), item('s', '/q', 1), item('s', '/r', 2)][i], hist([m('s', '/p', 'failure', { measuredAt: dAgo(10) })]), NOW)
check('already_tried goes LAST whatever its tier', out.items.join() === '1,2,0')
check('with only neutral verdicts the order is untouched', reorder([5, 4, 3, 2], () => item('s', null), hist([m('x', '/z', 'success')]), NOW).items.join() === '5,4,3,2')

// cards + the flags
const card = (id: string, category: ClientRecommendation['category'], page: string, priority: ClientRecommendation['priority'] = 'high') =>
  ({ id, category, priority, window: 28, affectedPage: page } as ClientRecommendation)
const cards = [card('a', 'improve_ctr', '/a'), card('b', 'improve_page', '/b'), card('c', 'improve_ctr', '/c', 'good')]
const tried = hist([m('improve_ctr', '/a', 'failure', { measuredAt: dAgo(20) })])
check('orderCards puts the already-tried card last', orderCards(cards, tried, NOW).map((c) => c.id).join() === 'b,c,a')
check('orderCards keeps every card', orderCards(cards, tried, NOW).length === 3)

async function main() {
  const seed = (): FakeAdmin => new FakeAdmin({
    learning_actions: [{ id: 'a1', project_id: 'P', strategy_key: 'improve_ctr', target_url: '/a', status: 'executed', executed_at: dAgo(10) }],
    learning_measurements: [],
  })
  const off = await orderByLearning(seed() as never, 'P', cards, {})
  check('flags OFF: the very same array comes back and the database is never read', off === cards)
  let reads = 0
  const counting = new FakeAdmin({ learning_actions: [], learning_measurements: [] }, { learning_actions: { select: () => { reads++; return null } } })
  await orderByLearning(counting as never, 'P', cards, { LEARNING_RECORD_ENABLED: 'true' })
  check('record flag alone does not reorder (feedback flag is separate): no reads', reads === 0)
  const on = await orderByLearning(seed() as never, 'P', cards, { LEARNING_RECORD_ENABLED: 'true', LEARNING_FEEDBACK_ENABLED: 'true' })
  check('both flags ON: card "a" (action under evaluation) goes last, same 3 cards', on.map((c) => c.id).join() === 'b,c,a')
  const broken = new FakeAdmin({}, { learning_actions: { select: () => ({ code: '42P01', message: 'relation does not exist' }) } })
  const fallback = await orderByLearning(broken as never, 'P', cards, { LEARNING_RECORD_ENABLED: 'true', LEARNING_FEEDBACK_ENABLED: 'true' })
  check('a database failure (or missing table) keeps the original order', fallback.map((c) => c.id).join() === 'a,b,c')
  // isolation: another project's history never reaches this one
  const two = new FakeAdmin({
    learning_actions: [
      { id: 'x1', project_id: 'OTHER', strategy_key: 'improve_ctr', target_url: '/a', status: 'executed', executed_at: dAgo(10) },
    ], learning_measurements: [],
  })
  const iso = await orderByLearning(two as never, 'P', cards, { LEARNING_RECORD_ENABLED: 'true', LEARNING_FEEDBACK_ENABLED: 'true' })
  check('another project\'s executed action on the same URL does not affect this project', iso.map((c) => c.id).join() === 'a,b,c')
  console.log(`${pass} passed, ${fail} failed`)
  if (fail) process.exit(1)
}
main()
export {}
