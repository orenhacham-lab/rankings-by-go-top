/**
 * THE LEAN LEARNING LOOP — shared types.
 *
 * Deterministic and per website. Nothing in lib/learning calls an AI model, a
 * network, or any write path to a customer's site; it remembers actions and
 * compares Search Console snapshots, and it can only change the ORDER of a list.
 */

/** Measurement windows, in days after the action. Configurable; a measurement exists per (action, window). */
export const MEASUREMENT_WINDOWS = [14, 28, 56, 90] as const
export type MeasurementWindow = (typeof MEASUREMENT_WINDOWS)[number]

export type ActionStatus = 'proposed' | 'executed' | 'cancelled'
export type LearningEngine = 'seo' | 'geo'
export type ExecutedVia = 'recorded' | 'detected_update'

/** The only conclusions a measurement may reach. "Not yet evaluable" is a state, not a stored row. */
export type Outcome = 'success' | 'failure' | 'inconclusive'
export type Confidence = 'low' | 'medium' | 'high'
export type EvaluationState = 'not_yet_evaluable' | Outcome

/** One query-page pair of a Search Console snapshot. */
export interface SnapRow { query: string; page: string; impressions: number; clicks: number; position: number }

export interface Snapshot {
  /** The last day the (trailing 28-day) window covers, YYYY-MM-DD. */
  windowEnd: string
  rows: SnapRow[]
}

export interface LearningAction {
  id: string
  projectId: string
  engine: LearningEngine
  source: string
  strategyKey: string
  targetUrl: string
  targetQueries: string[]
  hypothesis: string
  status: ActionStatus
  executedVia: ExecutedVia | null
  executedAt: string | null
  baseline: Snapshot | null
}

export interface StoredMeasurement {
  actionId: string
  windowDays: number
  outcome: Outcome
  confidence: Confidence
  measuredAt: string
}
