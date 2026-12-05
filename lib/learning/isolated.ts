/** The cron's entry: flag off, wrong day, or any failure = nothing happens and nothing throws. */
import { isLearningRecordEnabled } from './config'
import { runLearningJob } from './job'
import { articleUpdatedAt } from './blog'

export async function runIsolatedLearning(opts: { startedAtMs?: number; maxDurationMs?: number } = {}): Promise<void> {
  if (!isLearningRecordEnabled()) return
  try {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const admin = createAdminClient()
    await runLearningJob(admin, { ...opts, pageUpdatedAt: (_p, url) => articleUpdatedAt(admin, url) })
  } catch (e) {
    console.error('[learning-job] failed', { message: e instanceof Error ? e.message : String(e) })
  }
}
