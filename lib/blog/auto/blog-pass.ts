/**
 * A BLOG-ONLY PASS, FOR THE QUARTER HOURS THE AUTOMATION GATE REFUSES.
 *
 * The automation route is called every fifteen minutes, and since PR 472 only one
 * call an hour gets past the gate (lib/content/automation/pass-gate.ts) because a
 * full pass walks every project's pools and costs about ten seconds of CPU. The
 * blog rode that one pass, so it had one chance an hour, which is all it needed
 * while it wrote one article a language a day.
 *
 * At several articles a language a day it needs a chance every quarter hour, and
 * it must not buy them with the pool walk. So a call the automation gate refuses
 * may still start the blog window ALONE, through a gate of its own
 * (lib/blog/auto/pace.ts). That pass reads a few rows, and when every language is
 * at its day's target it answers `all_done` having written nothing.
 *
 * Nothing here changes what the automation gate does: the full pass is still one
 * an hour, and a blog pass is never started outside the window, in a Preview, or
 * with the blog switched off, so those cost no database write at all.
 */
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { runBlogDailyWindow, startIsolatedBlogWindow } from '@/lib/blog/auto/daily-window'
import { claimAutomationPass } from '@/lib/content/automation/pass-gate'
import { isBlogAutoPublishEnabled } from '@/lib/blog/auto/cron-run'
import { isInWindow } from '@/lib/blog/auto/window-hours'
import { BLOG_PASS_INTERVAL_MS, BLOG_PASS_KEY } from '@/lib/blog/auto/pace'

type Admin = ReturnType<typeof createAdminClient>

/** True when a blog-only pass should run now. Never throws. */
export async function claimBlogOnlyPass(
  admin: Admin,
  opts: { env?: NodeJS.ProcessEnv; nowMs?: number } = {},
): Promise<boolean> {
  const env = opts.env ?? process.env
  const nowMs = opts.nowMs ?? Date.now()
  if (!isBlogAutoPublishEnabled()) return false
  if (env.VERCEL_ENV !== 'production') return false
  if (!isInWindow(nowMs)) return false
  const claim = await claimAutomationPass(admin, { key: BLOG_PASS_KEY, intervalMs: BLOG_PASS_INTERVAL_MS, nowMs })
  return claim.granted
}

/**
 * Runs the blog window alone, after the response is sent. The only work a refused
 * call does; isolated like the full pass's, so nothing it does can fail the call.
 */
export function startBlogOnlyWindow(window: { startedAtMs: number; maxDurationMs: number }): void {
  after(async () => {
    await startIsolatedBlogWindow(
      (deadlineAt) => runBlogDailyWindow(createAdminClient(), { env: process.env, deadlineAt }),
      window,
    )
  })
}
