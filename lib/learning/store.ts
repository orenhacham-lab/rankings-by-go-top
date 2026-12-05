/**
 * THE ONLY DATABASE ACCESS OF THE LEARNING LOOP. Service-role client, so EVERY query here filters by
 * project_id explicitly (createAdminClient bypasses RLS). There is no function that takes two projects.
 *
 * When the tables are not deployed yet (migration not applied) every call degrades to "nothing":
 * reads return empty, writes report `notDeployed`, nothing throws into the caller.
 */
import type { createAdminClient } from '@/lib/supabase/admin'
import type { Confidence, LearningAction, Outcome, SnapRow, Snapshot } from './types'

type Admin = ReturnType<typeof createAdminClient>
export const ACTIONS = 'learning_actions'
export const MEASUREMENTS = 'learning_measurements'
const PAGE = 1000

export const notDeployed = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''))

export interface ActionRow {
  id: string; project_id: string; engine: string; source: string; strategy_key: string; target_url: string
  target_queries: string[]; hypothesis: string; status: 'proposed' | 'executed' | 'cancelled'
  executed_via: string | null; executed_at: string | null; baseline: Snapshot | null; baseline_window_end: string | null
  dedupe_key: string; created_at: string
}
export const toAction = (r: ActionRow): LearningAction => ({
  id: r.id, projectId: r.project_id, engine: r.engine as LearningAction['engine'], source: r.source, strategyKey: r.strategy_key,
  targetUrl: r.target_url, targetQueries: r.target_queries ?? [], hypothesis: r.hypothesis, status: r.status,
  executedVia: r.executed_via as LearningAction['executedVia'], executedAt: r.executed_at, baseline: r.baseline,
})

export interface NewAction {
  projectId: string; source: string; strategyKey: string; targetUrl: string; targetQueries: string[]; hypothesis: string
  status: 'proposed' | 'executed'; executedVia: 'recorded' | 'detected_update' | null; executedAt: string | null
  baseline: Snapshot | null; dedupeKey: string; engine?: 'seo' | 'geo'
}

/** Insert once. A second call with the same (project, dedupe key) changes nothing and reports `duplicate`. */
export async function insertAction(admin: Admin, a: NewAction): Promise<'inserted' | 'duplicate' | 'not_deployed' | 'error'> {
  const { data, error } = await admin.from(ACTIONS).upsert({
    project_id: a.projectId, engine: a.engine ?? 'seo', source: a.source, strategy_key: a.strategyKey, target_url: a.targetUrl,
    target_queries: a.targetQueries.slice(0, 10), hypothesis: a.hypothesis.slice(0, 500), status: a.status,
    executed_via: a.executedVia, executed_at: a.executedAt, baseline: a.baseline, baseline_window_end: a.baseline?.windowEnd ?? null,
    dedupe_key: a.dedupeKey,
  }, { onConflict: 'project_id,dedupe_key', ignoreDuplicates: true }).select('id')
  if (error) return notDeployed(error) ? 'not_deployed' : 'error'
  return (data ?? []).length ? 'inserted' : 'duplicate'
}

export async function listActions(admin: Admin, projectId: string, statuses: string[]): Promise<ActionRow[] | null> {
  const { data, error } = await admin.from(ACTIONS).select('*').eq('project_id', projectId).in('status', statuses)
    .order('created_at', { ascending: true }).limit(500)
  return error ? null : ((data ?? []) as ActionRow[])
}

/** Projects that have at least one action worth looking at (executed, or proposed from the blog). */
export async function openProjectIds(admin: Admin, limit = 100): Promise<string[] | null> {
  const { data, error } = await admin.from(ACTIONS).select('project_id').in('status', ['executed', 'proposed'])
    .order('created_at', { ascending: true }).limit(limit * 5)
  if (error) return null
  return [...new Set(((data ?? []) as { project_id: string }[]).map((r) => r.project_id))].slice(0, limit)
}

export interface MeasurementRow {
  action_id: string; project_id: string; window_days: number; outcome: Outcome; confidence: Confidence
  measured_at: string; reasons: string[]; result: unknown; after_window_end: string | null
}
export async function listMeasurements(admin: Admin, projectId: string): Promise<MeasurementRow[] | null> {
  const { data, error } = await admin.from(MEASUREMENTS).select('*').eq('project_id', projectId).limit(2000)
  return error ? null : ((data ?? []) as MeasurementRow[])
}

export async function insertMeasurement(admin: Admin, m: {
  actionId: string; projectId: string; windowDays: number; afterWindowEnd: string; outcome: Outcome; confidence: Confidence; reasons: string[]; result: unknown
}): Promise<'inserted' | 'duplicate' | 'error'> {
  const { data, error } = await admin.from(MEASUREMENTS).upsert({
    action_id: m.actionId, project_id: m.projectId, window_days: m.windowDays, after_window_end: m.afterWindowEnd,
    outcome: m.outcome, confidence: m.confidence, reasons: m.reasons, result: m.result,
  }, { onConflict: 'action_id,window_days', ignoreDuplicates: true }).select('id')
  if (error) return 'error'
  return (data ?? []).length ? 'inserted' : 'duplicate'
}

export async function markExecuted(admin: Admin, projectId: string, id: string, executedAt: string, baseline: Snapshot | null): Promise<boolean> {
  const { error } = await admin.from(ACTIONS).update({
    status: 'executed', executed_via: 'detected_update', executed_at: executedAt, baseline, baseline_window_end: baseline?.windowEnd ?? null,
  }).eq('project_id', projectId).eq('id', id).eq('status', 'proposed')
  return !error
}

// ── reading the Search Console history (gsc_page_query_history) ─────────────

type HistRow = { query: string; page: string; impressions: number; clicks: number; position: number }

/** The first 28-day window end inside [from, to], or null. */
export async function findWindowEnd(admin: Admin, projectId: string, from: string, to: string): Promise<string | null> {
  const { data } = await admin.from('gsc_page_query_history').select('window_end').eq('project_id', projectId).eq('window_days', 28)
    .gte('window_end', from).lte('window_end', to).order('window_end', { ascending: true }).limit(1)
  return ((data ?? []) as { window_end: string }[])[0]?.window_end ?? null
}
/** The newest 28-day window end on or before `day`, or null. */
export async function windowEndOnOrBefore(admin: Admin, projectId: string, day: string): Promise<string | null> {
  const { data } = await admin.from('gsc_page_query_history').select('window_end').eq('project_id', projectId).eq('window_days', 28)
    .lte('window_end', day).order('window_end', { ascending: false }).limit(1)
  return ((data ?? []) as { window_end: string }[])[0]?.window_end ?? null
}
export async function loadSnapshot(admin: Admin, projectId: string, windowEnd: string): Promise<Snapshot> {
  const rows: SnapRow[] = []
  for (let from = 0; from < 4000; from += PAGE) {
    const { data, error } = await admin.from('gsc_page_query_history').select('query, page, impressions, clicks, position')
      .eq('project_id', projectId).eq('window_days', 28).eq('window_end', windowEnd).range(from, from + PAGE - 1)
    if (error) break
    const chunk = (data ?? []) as HistRow[]
    for (const r of chunk) rows.push({ query: r.query, page: r.page, impressions: Number(r.impressions), clicks: Number(r.clicks), position: Number(r.position) })
    if (chunk.length < PAGE) break
  }
  return { windowEnd, rows }
}

/** The evidence the feedback reads, for ONE project. null on any failure (the caller then keeps the original order). */
export async function loadFeedbackHistory(admin: Admin, projectId: string): Promise<import('./feedback').FeedbackHistory | null> {
  const actions = await listActions(admin, projectId, ['executed'])
  const measurements = await listMeasurements(admin, projectId)
  if (!actions || !measurements) return null
  const byId = new Map(actions.map((a) => [a.id, a]))
  return {
    actions: actions.map((a) => ({ strategyKey: a.strategy_key, targetUrl: a.target_url, status: a.status, executedAt: a.executed_at })),
    measurements: measurements.flatMap((m) => {
      const a = byId.get(m.action_id)
      return a ? [{ strategyKey: a.strategy_key, targetUrl: a.target_url, windowDays: m.window_days, outcome: m.outcome, confidence: m.confidence, measuredAt: m.measured_at }] : []
    }),
  }
}
