/**
 * RECORDING AN ACTION. Best effort by design: a recording that fails is logged and swallowed, because the
 * thing being recorded (a customer's decision, a blog review) must behave exactly as it did before.
 * With LEARNING_RECORD_ENABLED off this returns at once and touches nothing.
 */
import type { createAdminClient } from '@/lib/supabase/admin'
import { isLearningRecordEnabled } from './config'
import { baselineFor } from './measure'
import { insertAction, loadSnapshot, notDeployed, windowEndOnOrBefore } from './store'

type Admin = ReturnType<typeof createAdminClient>
const norm = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase()

export interface RecordParams {
  projectId: string; source: string; strategyKey: string; targetUrl: string; targetQueries: string[]; hypothesis: string
  /** When the change happened. Omit for a proposal that has not been carried out. */
  executedAt?: string | null
  executedVia?: 'recorded' | 'detected_update'
}

export async function recordLearningAction(admin: Admin, p: RecordParams, env: Record<string, string | undefined> = process.env): Promise<'off' | 'inserted' | 'duplicate' | 'not_deployed' | 'error'> {
  if (!isLearningRecordEnabled(env)) return 'off'
  try {
    const executed = !!p.executedAt
    let baseline = null
    if (executed) {
      const we = await windowEndOnOrBefore(admin, p.projectId, p.executedAt!.slice(0, 10))
      baseline = we ? baselineFor(await loadSnapshot(admin, p.projectId, we), p.targetUrl, p.targetQueries) : null
    }
    // One action per (source, strategy, page) per day for executed ones; one per (source, strategy, page) while only proposed.
    const dedupeKey = `${p.source}:${p.strategyKey}:${norm(p.targetUrl)}:${executed ? p.executedAt!.slice(0, 10) : 'proposed'}`
    const res = await insertAction(admin, {
      projectId: p.projectId, source: p.source, strategyKey: p.strategyKey, targetUrl: p.targetUrl, targetQueries: p.targetQueries,
      hypothesis: p.hypothesis, status: executed ? 'executed' : 'proposed', executedVia: executed ? (p.executedVia ?? 'recorded') : null,
      executedAt: p.executedAt ?? null, baseline, dedupeKey,
    })
    if (res === 'error') console.error('[learning] record failed', { source: p.source })
    return res
  } catch (e) {
    console.error('[learning] record failed', { message: e instanceof Error ? e.message : String(e), notDeployed: notDeployed(e as { message?: string }) })
    return 'error'
  }
}
