/**
 * MEASURING WHAT HAPPENED AFTER AN ACTION — pure, deterministic, conservative.
 *
 * An outcome here is an ASSOCIATION between a change and a later movement, never
 * proof that the change caused it. Every rule below exists to make "inconclusive"
 * the answer whenever the data cannot support more:
 *
 *   not yet evaluable   the window has not passed, or no snapshot ending inside
 *                       [executed + W, executed + W + SNAPSHOT_SLACK_DAYS] exists yet.
 *                       It is a state computed on read, not a stored conclusion.
 *   no baseline         none, or one that ended > BASELINE_MAX_AGE_DAYS before the action.
 *   thin data           fewer than MIN_MATCHED_IMPRESSIONS impressions on rows present in
 *                       BOTH snapshots (the history keeps only position 1-30 with 5+
 *                       impressions, so a row that vanished is censored, not "worse").
 *   overlap             another action on the same page or the same queries inside the
 *                       observation span: the effect cannot be attributed.
 *   control             the rest of the same website over the same two snapshots is the
 *                       control group: its movement is subtracted (difference in
 *                       differences), which absorbs seasonality and site-wide shifts. A
 *                       control with fewer than MIN_CONTROL_IMPRESSIONS cannot neutralise
 *                       anything, so confidence is capped at low.
 *   short window        a 14-day measurement is read from a trailing 28-day snapshot that still
 *                       contains pre-action days: it can say success or inconclusive, never
 *                       failure, and its confidence is low.
 *   disruptions         KNOWN_DISRUPTIONS: algorithm-update spans, maintained by hand.
 *
 * The noise floor is a heuristic, not a significance test: position of a query is
 * noisy roughly like 1/sqrt(impressions), so the bar for "moved" grows as data thins.
 */
import type { Confidence, LearningAction, MeasurementWindow, Outcome, SnapRow, Snapshot } from './types'

export const BASELINE_MAX_AGE_DAYS = 10
export const SNAPSHOT_SLACK_DAYS = 6
/** After this many days past the window with no snapshot, the answer becomes inconclusive (no_data). */
export const GIVE_UP_AFTER_DAYS = 14
export const MIN_MATCHED_IMPRESSIONS = 30
export const MIN_CONTROL_IMPRESSIONS = 100
export const HIGH_CONFIDENCE_IMPRESSIONS = 200
export const MIN_POSITION_EFFECT = 1.5
export const MIN_IMPRESSION_RETENTION = 0.8
/** Known search-algorithm update spans (YYYY-MM-DD..YYYY-MM-DD). Empty until a person adds one. */
export const KNOWN_DISRUPTIONS: readonly { from: string; to: string; label: string }[] = []

const DAY = 24 * 60 * 60 * 1000
export const dayOf = (iso: string): number => Math.floor(Date.parse(iso.length <= 10 ? `${iso}T00:00:00Z` : iso) / DAY)
const addDays = (iso: string, n: number): string => new Date((dayOf(iso) + n) * DAY).toISOString().slice(0, 10)

export type Measurable =
  | { state: 'not_yet_evaluable'; reason: string }
  | { state: 'ready'; after: Snapshot }
  | { state: 'no_data' }

/** The span in which a snapshot may answer window W for an action executed at `executedAt`. */
export function afterRange(executedAt: string, windowDays: number): { from: string; to: string } {
  const from = addDays(executedAt.slice(0, 10), windowDays)
  return { from, to: addDays(from, SNAPSHOT_SLACK_DAYS) }
}

/** With no snapshot in the span: wait, or (after GIVE_UP_AFTER_DAYS) conclude there is no data. */
export function missingSnapshotState(range: { from: string; to: string }, now: number): 'window_not_over' | 'snapshot_not_available_yet' | 'no_data' {
  const today = new Date(now).toISOString().slice(0, 10)
  if (today < range.from) return 'window_not_over'
  if (dayOf(today) - dayOf(range.to) >= GIVE_UP_AFTER_DAYS) return 'no_data'
  return 'snapshot_not_available_yet'
}

/** Which snapshot (if any) answers window W. Pure form of the same decision the job makes against the database. */
export function pickAfterSnapshot(executedAt: string, windowDays: number, snapshots: readonly Snapshot[], now: number): Measurable {
  const range = afterRange(executedAt, windowDays)
  const hit = snapshots
    .filter((s) => s.windowEnd >= range.from && s.windowEnd <= range.to)
    .sort((a, b) => (a.windowEnd < b.windowEnd ? -1 : 1))[0]
  if (hit) return { state: 'ready', after: hit }
  const state = missingSnapshotState(range, now)
  return state === 'no_data' ? { state: 'no_data' } : { state: 'not_yet_evaluable', reason: state }
}

export interface MeasureInput {
  action: Pick<LearningAction, 'targetUrl' | 'targetQueries' | 'executedAt' | 'baseline'>
  windowDays: MeasurementWindow
  after: Snapshot
  /** The whole website's baseline snapshot (the control group's "before"); absent = no control. */
  baselineSite?: Snapshot | null
  /** Other actions of the SAME project (never another project's). */
  others: readonly Pick<LearningAction, 'id' | 'targetUrl' | 'targetQueries' | 'executedAt'>[]
  selfId?: string
}

export interface MeasureResult {
  outcome: Outcome
  confidence: Confidence
  reasons: string[]
  numbers: {
    matchedRows: number; matchedImpressions: number
    positionBefore: number | null; positionAfter: number | null
    positionDelta: number | null; controlDelta: number | null; adjustedDelta: number | null
    impressionRatio: number | null; controlImpressionRatio: number | null
    noiseFloor: number | null
  }
}

const key = (r: SnapRow) => `${r.query}\u0000${r.page}`
const norm = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase()
const wavg = (rows: { w: number; v: number }[]) => {
  const w = rows.reduce((n, r) => n + r.w, 0)
  return w > 0 ? rows.reduce((n, r) => n + r.w * r.v, 0) / w : null
}

function inTarget(r: SnapRow, url: string, queries: readonly string[]): boolean {
  if (norm(r.page) !== norm(url)) return false
  return queries.length === 0 || queries.some((q) => q.toLowerCase() === r.query.toLowerCase())
}

/** Pair rows present in both snapshots (key -> [before, after]). */
function pairs(before: readonly SnapRow[], after: readonly SnapRow[]): [SnapRow, SnapRow][] {
  const a = new Map(after.map((r) => [key(r), r]))
  const out: [SnapRow, SnapRow][] = []
  for (const b of before) { const m = a.get(key(b)); if (m) out.push([b, m]) }
  return out
}

function spanOverlapsDisruption(from: string, to: string): string | null {
  for (const d of KNOWN_DISRUPTIONS) if (from <= d.to && to >= d.from) return d.label
  return null
}

const EMPTY: MeasureResult['numbers'] = {
  matchedRows: 0, matchedImpressions: 0, positionBefore: null, positionAfter: null, positionDelta: null,
  controlDelta: null, adjustedDelta: null, impressionRatio: null, controlImpressionRatio: null, noiseFloor: null,
}
const inconclusive = (reasons: string[], numbers = EMPTY): MeasureResult => ({ outcome: 'inconclusive', confidence: 'low', reasons, numbers })

/** Pure: the conclusion for one action in one window. */
export function measureAction(input: MeasureInput): MeasureResult {
  const { action, windowDays, after, others } = input
  const base = action.baseline
  if (!action.executedAt) return inconclusive(['not_executed'])
  if (!base || !base.rows.length) return inconclusive(['no_baseline'])
  const age = dayOf(action.executedAt) - dayOf(base.windowEnd)
  if (age > BASELINE_MAX_AGE_DAYS) return inconclusive(['baseline_too_old'])
  if (age < 0) return inconclusive(['baseline_after_action'])

  // Overlap: any other action on this page or on one of these queries between the baseline and the end of the span.
  const spanEnd = after.windowEnd
  const overlapping = others.filter((o) => {
    if (o.id === input.selfId || !o.executedAt) return false
    const d = o.executedAt.slice(0, 10)
    if (d < base.windowEnd || d > spanEnd) return false
    const samePage = norm(o.targetUrl) === norm(action.targetUrl)
    const sharesQuery = action.targetQueries.length > 0 && o.targetQueries.some((q) => action.targetQueries.some((t) => t.toLowerCase() === q.toLowerCase()))
    return samePage || sharesQuery
  })
  if (overlapping.length) return inconclusive(['overlapping_change'])

  const tBefore = base.rows.filter((r) => inTarget(r, action.targetUrl, action.targetQueries))
  const tPairs = pairs(tBefore, after.rows.filter((r) => inTarget(r, action.targetUrl, action.targetQueries)))
  const matchedImpr = tPairs.reduce((n, [b, a]) => n + Math.min(b.impressions, a.impressions), 0)
  const numbers = { ...EMPTY, matchedRows: tPairs.length, matchedImpressions: matchedImpr }
  if (matchedImpr < MIN_MATCHED_IMPRESSIONS) return inconclusive(['insufficient_impressions'], numbers)

  const posBefore = wavg(tPairs.map(([b]) => ({ w: b.impressions, v: b.position })))!
  const posAfter = wavg(tPairs.map(([b, a]) => ({ w: b.impressions, v: a.position })))!
  const imprBefore = tPairs.reduce((n, [b]) => n + b.impressions, 0)
  const imprAfter = tPairs.reduce((n, [, a]) => n + a.impressions, 0)
  const delta = posAfter - posBefore // negative = improved
  const ratio = imprBefore > 0 ? imprAfter / imprBefore : null

  // Control: every matched row of this website that is NOT the target page and NOT touched by any recorded action.
  const touched = (r: SnapRow) => others.some((o) => o.executedAt && norm(o.targetUrl) === norm(r.page)) || norm(r.page) === norm(action.targetUrl)
  const cPairs = pairs((input.baselineSite?.rows ?? []).filter((r) => !touched(r)), after.rows.filter((r) => !touched(r)))
  const cImpr = cPairs.reduce((n, [b, a]) => n + Math.min(b.impressions, a.impressions), 0)
  const controlOk = cImpr >= MIN_CONTROL_IMPRESSIONS
  const cDelta = controlOk ? wavg(cPairs.map(([b, a]) => ({ w: b.impressions, v: a.position - b.position }))) : null
  const cBefore = cPairs.reduce((n, [b]) => n + b.impressions, 0)
  const cRatio = controlOk && cBefore > 0 ? cPairs.reduce((n, [, a]) => n + a.impressions, 0) / cBefore : null
  const adjusted = delta - (cDelta ?? 0)
  const adjRatio = ratio === null ? null : ratio / (cRatio && cRatio > 0 ? cRatio : 1)
  const floor = Math.max(MIN_POSITION_EFFECT, 30 / Math.sqrt(matchedImpr))

  const full = {
    ...numbers, positionBefore: posBefore, positionAfter: posAfter, positionDelta: delta, controlDelta: cDelta,
    adjustedDelta: adjusted, impressionRatio: ratio, controlImpressionRatio: cRatio, noiseFloor: floor,
  }
  const reasons: string[] = []
  let confidence: Confidence = 'medium'
  if (!controlOk) { reasons.push('no_reliable_control'); confidence = 'low' }
  const disruption = spanOverlapsDisruption(base.windowEnd, spanEnd)
  if (disruption) { reasons.push(`known_disruption:${disruption}`); confidence = 'low' }
  const short = windowDays < 28
  if (short) { reasons.push('window_includes_pre_action_days'); confidence = 'low' }

  let outcome: Outcome
  if (adjusted <= -floor && (adjRatio ?? 1) >= MIN_IMPRESSION_RETENTION) outcome = 'success'
  else if (adjusted >= floor && !short) outcome = 'failure'
  else { outcome = 'inconclusive'; reasons.push('within_noise') }

  if (outcome !== 'inconclusive' && confidence === 'medium'
    && windowDays >= 28 && matchedImpr >= HIGH_CONFIDENCE_IMPRESSIONS && Math.abs(adjusted) >= 2 * floor) confidence = 'high'
  return { outcome, confidence, reasons, numbers: full }
}

/** The snapshot the baseline should come from: the newest ending on or before the action (YYYY-MM-DD). */
export function pickBaselineSnapshot(executedAt: string, snapshots: readonly Snapshot[]): Snapshot | null {
  const day = executedAt.slice(0, 10)
  const prior = snapshots.filter((s) => s.windowEnd <= day).sort((a, b) => (a.windowEnd < b.windowEnd ? 1 : -1))[0]
  return prior ?? null
}

/** Narrow a snapshot to what a baseline needs: the target page's rows only (small, bounded). */
export function baselineFor(snapshot: Snapshot | null, url: string, queries: readonly string[]): Snapshot | null {
  if (!snapshot) return null
  const rows = snapshot.rows.filter((r) => inTarget(r, url, queries)).slice(0, 200)
  return { windowEnd: snapshot.windowEnd, rows }
}
