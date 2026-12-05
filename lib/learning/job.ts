/**
 * THE WEEKLY MEASUREMENT PASS — a passenger on the hourly cron, like lib/blog/auto/weekly-review-isolated.ts.
 *
 * It reads the action log and the Search Console history we already store, and writes ONLY measurements
 * (and the executed-flag of a blog proposal whose article was updated). It touches no website, publishes
 * nothing, calls no AI and no network. It never throws.
 *
 * Duplicate and concurrent runs are harmless by construction: a measurement is unique per (action, window),
 * written with ON CONFLICT DO NOTHING, and the result is a pure function of the stored data, so two racing
 * runs compute the same row and one of them is silently ignored.
 *
 * Bounded: at most MAX_PROJECTS projects, MAX_ACTIONS_PER_PROJECT actions each, and BUDGET_MS of wall clock.
 */
import type { createAdminClient } from '@/lib/supabase/admin'
import { isLearningRecordEnabled } from './config'
import { afterRange, baselineFor, measureAction, missingSnapshotState, pickBaselineSnapshot } from './measure'
import {
  findWindowEnd, insertMeasurement, listActions, listMeasurements, loadSnapshot, markExecuted, openProjectIds, toAction, windowEndOnOrBefore,
  type ActionRow,
} from './store'
import { MEASUREMENT_WINDOWS, type Snapshot } from './types'

type Admin = ReturnType<typeof createAdminClient>
export const JOB_DAY = 0
export const JOB_HOUR = 6
export const BUDGET_MS = 20_000
export const MAX_PROJECTS = 50
export const MAX_ACTIONS_PER_PROJECT = 100
const DAY = 24 * 60 * 60 * 1000

export interface JobDeps {
  /** When did the page behind this URL last change? null = unknown. Used only to see a blog proposal executed. */
  pageUpdatedAt?: (projectId: string, url: string) => Promise<string | null>
  now?: Date
  env?: Record<string, string | undefined>
  startedAtMs?: number
  maxDurationMs?: number
}
export type JobOutcome =
  | { status: 'off' | 'not_production' | 'not_due' | 'no_time' | 'nothing_open' | 'error' }
  | { status: 'ran'; projects: number; measured: number; duplicates: number; waiting: number; detectedExecutions: number }

export const jobDue = (now: Date): boolean => now.getUTCDay() === JOB_DAY && now.getUTCHours() === JOB_HOUR

export async function runLearningJob(admin: Admin, deps: JobDeps = {}): Promise<JobOutcome> {
  const env = deps.env ?? process.env
  if (!isLearningRecordEnabled(env)) return { status: 'off' }
  if (env.VERCEL_ENV !== 'production') return { status: 'not_production' }
  const clock = deps.now ?? new Date()
  if (!jobDue(clock)) return { status: 'not_due' }
  const t0 = Date.now()
  const end = (deps.startedAtMs ?? t0) + (deps.maxDurationMs ?? 0)
  if (Math.min(BUDGET_MS, end - t0) < 5_000) return { status: 'no_time' }
  const deadline = t0 + Math.min(BUDGET_MS, end - t0)
  return runLearningPass(admin, clock, deadline, deps)
}

/** The pass itself, without the gates (they are tested separately). */
export async function runLearningPass(admin: Admin, clock: Date, deadline: number, deps: JobDeps = {}): Promise<JobOutcome> {
  try {
    const projectIds = await openProjectIds(admin, MAX_PROJECTS)
    if (!projectIds) return { status: 'error' }
    if (!projectIds.length) return { status: 'nothing_open' }
    const total = { projects: 0, measured: 0, duplicates: 0, waiting: 0, detectedExecutions: 0 }
    for (const projectId of projectIds) {
      if (Date.now() > deadline) break
      total.projects++
      const rows = await listActions(admin, projectId, ['proposed', 'executed'])
      const existing = await listMeasurements(admin, projectId)
      if (!rows || !existing) continue
      const have = new Set(existing.map((m) => `${m.action_id}:${m.window_days}`))

      // A blog proposal whose page changed afterwards counts as executed, with weaker evidence.
      const actions: ActionRow[] = rows.slice(0, MAX_ACTIONS_PER_PROJECT)
      for (const a of actions) {
        if (a.status !== 'proposed' || !deps.pageUpdatedAt) continue
        const updated = await deps.pageUpdatedAt(projectId, a.target_url)
        if (!updated || Date.parse(updated) <= Date.parse(a.created_at) + DAY) continue
        const we = await windowEndOnOrBefore(admin, projectId, updated.slice(0, 10))
        const base = we ? baselineFor(await loadSnapshot(admin, projectId, we), a.target_url, a.target_queries ?? []) : null
        if (await markExecuted(admin, projectId, a.id, updated, base)) {
          a.status = 'executed'; a.executed_at = updated; a.executed_via = 'detected_update'; a.baseline = base; a.baseline_window_end = base?.windowEnd ?? null
          total.detectedExecutions++
        }
      }

      const executed = actions.filter((a) => a.status === 'executed' && a.executed_at)
      const others = executed.map(toAction).map((x) => ({ id: x.id, targetUrl: x.targetUrl, targetQueries: x.targetQueries, executedAt: x.executedAt }))
      const cache = new Map<string, Snapshot>()
      const snap = async (we: string) => cache.get(we) ?? (cache.set(we, await loadSnapshot(admin, projectId, we)), cache.get(we)!)

      for (const row of executed) {
        const action = toAction(row)
        for (const w of MEASUREMENT_WINDOWS) {
          if (Date.now() > deadline) break
          if (have.has(`${row.id}:${w}`)) continue
          const range = afterRange(row.executed_at!, w)
          if (clock.toISOString().slice(0, 10) < range.from) break // later windows are later still
          const afterEnd = await findWindowEnd(admin, projectId, range.from, range.to)
          if (!afterEnd) {
            if (missingSnapshotState(range, clock.getTime()) !== 'no_data') { total.waiting++; continue }
            const r = await insertMeasurement(admin, { actionId: row.id, projectId, windowDays: w, afterWindowEnd: range.from, outcome: 'inconclusive', confidence: 'low', reasons: ['no_data'], result: {} })
            if (r === 'inserted') total.measured++; else if (r === 'duplicate') total.duplicates++
            continue
          }
          const after = await snap(afterEnd)
          const site = row.baseline_window_end ? await snap(row.baseline_window_end) : null
          const res = measureAction({ action, windowDays: w, after, baselineSite: site, others, selfId: row.id })
          // Evidence that the change happened, and when, is weaker for a page that merely changed and for a customer's
          // own word, so neither can reach high confidence.
          const weak = row.executed_via === 'detected_update' || row.source === 'customer_marked_handled'
          const confidence = weak && res.confidence === 'high' ? 'medium' : res.confidence
          const r = await insertMeasurement(admin, { actionId: row.id, projectId, windowDays: w, afterWindowEnd: afterEnd, outcome: res.outcome, confidence, reasons: res.reasons, result: res.numbers })
          if (r === 'inserted') total.measured++; else if (r === 'duplicate') total.duplicates++
        }
      }
    }
    if (total.measured || total.detectedExecutions) console.log('[learning-job]', total)
    return { status: 'ran', ...total }
  } catch (e) {
    console.error('[learning-job] failed', { message: e instanceof Error ? e.message : String(e) })
    return { status: 'error' }
  }
}

export { pickBaselineSnapshot }
