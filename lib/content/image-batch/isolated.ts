/**
 * The image batch lane's collect pass as a passenger on the 15-minute cron.
 *
 * Collect only: images are ORDERED at generation time, where their prompts are
 * known (./inline-image-batch.ts, submitInlineImageBatch). This pass asks Google
 * which jobs finished and stores what came back.
 *
 * Production only, because Preview shares the Production database and a preview
 * deployment must not collect (and store) images on its own schedule. Off unless
 * IMAGE_BATCH_ENABLED is exactly "true" — and note that turning it off still
 * lets nothing be abandoned: ordering stops, while whatever is already in flight
 * is no longer collected, so flip it off only together with the deploy that
 * turns ordering off, or leave it on until the open jobs have drained.
 *
 * Isolated like the cron's other passengers: its own try/catch, it never throws,
 * and it cannot change, delay or fail the runner.
 */
import { isInlineImageBatchEnabled, isHeroImageBatchEnabled } from './flag'
import type { CollectImagesResult } from './inline-image-batch'

export type IsolatedImageBatchOutcome =
  | ({ status: 'ran' } & CollectImagesResult)
  | { status: 'not_production' | 'feature_off' | 'error' }

export async function runIsolatedInlineImageBatch(
  run: () => Promise<CollectImagesResult> = async () => {
    const { createAdminClient } = await import('@/lib/supabase/admin')
    const admin = createAdminClient()
    // Nothing in flight, nothing to collect. This is the usual state (about
    // seven jobs a day against 24 passes), and the pass below is expensive to
    // merely START: loading ./inline-image-batch pulls in the Gemini client and
    // its dependency tree (0.8-2.0 s of CPU on a cold instance, measured in the
    // per-step laps on 30 Dec 2026). A failed or odd answer falls through to the
    // full pass, so this can only skip work that would have found no job.
    const { data, error } = await admin
      .from('inline_image_batch_requests').select('id').eq('status', 'submitted').limit(1)
    if (!error && Array.isArray(data) && data.length === 0) {
      return { jobsChecked: 0, stored: 0, failed: 0, stillRunning: 0 }
    }
    const { runInlineImageBatchPass } = await import('./inline-image-batch')
    return runInlineImageBatchPass(admin)
  },
  opts: { env?: Record<string, string | undefined>; enabled?: (env: NodeJS.ProcessEnv) => boolean } = {},
): Promise<IsolatedImageBatchOutcome> {
  const env = opts.env ?? process.env
  if (env.VERCEL_ENV !== 'production') return { status: 'not_production' }
  // Either lane being on is a reason to collect: a hero ordered by the hero
  // switch must be stored even if the body images' ordering was turned off
  // while its job was in flight.
  const on = opts.enabled ?? ((e: NodeJS.ProcessEnv) => isInlineImageBatchEnabled(e) || isHeroImageBatchEnabled(e))
  if (!on(env as NodeJS.ProcessEnv)) return { status: 'feature_off' }
  try {
    return { status: 'ran', ...(await run()) }
  } catch (e) {
    console.error('[image-batch] isolated pass failed', { message: e instanceof Error ? e.message : String(e) })
    return { status: 'error' }
  }
}
