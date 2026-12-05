/**
 * HOW MEASURED OUTCOMES CHANGE THE ORDER OF FUTURE RECOMMENDATIONS.
 *
 * Reorders; never removes, never filters, never adds. The set of items that goes in
 * is exactly the set that comes out (a quantity guard in the QA suite proves it),
 * and any failure upstream means the original order.
 *
 * Evidence used: measurements of THIS website only, window >= 28 days, confidence
 * medium or high, outcome success or failure. Inconclusive and low-confidence results
 * are kept in the log but never count as evidence for or against a strategy.
 *
 *   under_evaluation   an executed action on the same page whose first >=28-day window
 *                      has not concluded (and is younger than EVALUATION_GIVE_UP_DAYS):
 *                      the item goes last, so nothing is changed twice before the first
 *                      change has been read.
 *   already_tried      the same (page, strategy) was measured failure or inconclusive at
 *                      a window >= 28 days in the last REPEAT_BLOCK_DAYS: goes last.
 *   demoted            >= MIN_EVIDENCE counted results for the strategy on this website
 *                      and failure share >= DEMOTE_FAILURE_SHARE: weight x0.5.
 *   boosted            >= MIN_EVIDENCE counted results, success share >= BOOST_SUCCESS_SHARE
 *                      and the Wilson lower bound >= 0.5: weight x1.25.
 *   insufficient_evidence  fewer than MIN_EVIDENCE counted results: NO change.
 */
import type { Confidence, Outcome } from './types'

export const MIN_EVIDENCE = 3
export const DEMOTE_FAILURE_SHARE = 0.75
export const BOOST_SUCCESS_SHARE = 0.67
export const BOOST_WEIGHT = 1.25
export const DEMOTE_WEIGHT = 0.5
export const REPEAT_BLOCK_DAYS = 90
export const EVALUATION_GIVE_UP_DAYS = 56
export const COUNTED_MIN_WINDOW = 28

export interface FeedbackAction {
  strategyKey: string
  targetUrl: string
  status: 'proposed' | 'executed' | 'cancelled'
  executedAt: string | null
}
export interface FeedbackMeasurement {
  strategyKey: string
  targetUrl: string
  windowDays: number
  outcome: Outcome
  confidence: Confidence
  measuredAt: string
}
export interface FeedbackHistory { actions: FeedbackAction[]; measurements: FeedbackMeasurement[] }

export type FeedbackVerdict = 'neutral' | 'boosted' | 'demoted' | 'under_evaluation' | 'already_tried' | 'insufficient_evidence'

const DAY = 24 * 60 * 60 * 1000
const norm = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase()
const counted = (m: FeedbackMeasurement) =>
  m.windowDays >= COUNTED_MIN_WINDOW && m.confidence !== 'low' && (m.outcome === 'success' || m.outcome === 'failure')

/** Wilson score lower bound at ~95%. */
export function wilsonLower(successes: number, n: number): number {
  if (n === 0) return 0
  const z = 1.96, p = successes / n
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n)
}

export function strategyStats(history: FeedbackHistory, strategyKey: string): { success: number; failure: number } {
  let success = 0, failure = 0
  for (const m of history.measurements) {
    if (m.strategyKey !== strategyKey || !counted(m)) continue
    if (m.outcome === 'success') success++; else failure++
  }
  return { success, failure }
}

export function judge(history: FeedbackHistory, item: { strategyKey: string; targetUrl: string | null }, now: number): FeedbackVerdict {
  const url = item.targetUrl ? norm(item.targetUrl) : null
  if (url) {
    const open = history.actions.some((a) => a.status === 'executed' && a.executedAt && norm(a.targetUrl) === url
      && now - Date.parse(a.executedAt) < EVALUATION_GIVE_UP_DAYS * DAY
      && !history.measurements.some((m) => norm(m.targetUrl) === url && m.windowDays >= COUNTED_MIN_WINDOW && Date.parse(m.measuredAt) >= Date.parse(a.executedAt!)))
    if (open) return 'under_evaluation'
    const tried = history.measurements.some((m) => m.strategyKey === item.strategyKey && norm(m.targetUrl) === url
      && m.windowDays >= COUNTED_MIN_WINDOW && m.outcome !== 'success' && now - Date.parse(m.measuredAt) < REPEAT_BLOCK_DAYS * DAY)
    if (tried) return 'already_tried'
  }
  const { success, failure } = strategyStats(history, item.strategyKey)
  const n = success + failure
  if (n < MIN_EVIDENCE) return 'insufficient_evidence'
  if (failure / n >= DEMOTE_FAILURE_SHARE) return 'demoted'
  if (success / n >= BOOST_SUCCESS_SHARE && wilsonLower(success, n) >= 0.5) return 'boosted'
  return 'neutral'
}

export interface Rankable { strategyKey: string; targetUrl: string | null; tier: number }

/**
 * Stable reorder. `tier` is the item's existing priority tier (lower = first) and is never crossed,
 * except by under_evaluation/already_tried, which go after everything. Inside a tier an item's weight
 * is its place in the ORIGINAL list (earlier = heavier), multiplied by the boost/demote factor; with no
 * evidence every factor is 1, so the original order comes out unchanged.
 */
export function reorder<T>(items: readonly T[], describe: (t: T) => Rankable, history: FeedbackHistory | null, now: number): { items: T[]; verdicts: FeedbackVerdict[] } {
  if (!history) return { items: [...items], verdicts: items.map(() => 'neutral' as const) }
  const scored = items.map((item, index) => {
    const d = describe(item)
    const verdict = judge(history, d, now)
    const mult = verdict === 'boosted' ? BOOST_WEIGHT : verdict === 'demoted' ? DEMOTE_WEIGHT : 1
    const last = verdict === 'under_evaluation' || verdict === 'already_tried'
    return { item, index, verdict, tier: last ? Number.MAX_SAFE_INTEGER : d.tier, weight: (items.length - index) * mult }
  })
  scored.sort((a, b) => a.tier - b.tier || b.weight - a.weight || a.index - b.index)
  return { items: scored.map((s) => s.item), verdicts: scored.map((s) => s.verdict) }
}
