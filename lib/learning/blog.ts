/**
 * THE BLOG'S SIDE OF THE LOOP — the existing outcome engine (lib/blog/auto/outcomes.ts) is reused as it is;
 * this only turns its actionable verdicts into proposals and reads an article's last-change time.
 *
 * A proposal is not an execution: nothing changes on any page. It becomes `executed` only when the article is
 * later seen to have changed (lib/learning/job.ts), and then with `detected_update`, which caps its confidence.
 */
import type { createAdminClient } from '@/lib/supabase/admin'
import type { ArticleOutcome } from '@/lib/blog/auto/outcomes'
import { isLearningRecordEnabled } from './config'
import { recordLearningAction } from './record'

type Admin = ReturnType<typeof createAdminClient>
export const BLOG_SOURCE = 'blog_review'
export const BLOG_STRATEGY: Partial<Record<ArticleOutcome['verdict'], string>> = { improve: 'article_improve', retarget: 'article_retarget' }
const MAX_PROPOSALS_PER_WEEK = 25

/** Pure: the proposals a weekly table contains (most actionable first, bounded). */
export function proposalsOf(table: readonly ArticleOutcome[]) {
  return table
    .filter((o) => BLOG_STRATEGY[o.verdict] && o.target)
    .slice(0, MAX_PROPOSALS_PER_WEEK)
    .map((o) => ({
      strategyKey: BLOG_STRATEGY[o.verdict]!,
      targetUrl: o.target!.page,
      targetQueries: [o.target!.query],
      hypothesis: `${o.verdict}: ${o.reason}`,
    }))
}

export async function recordBlogProposals(admin: Admin, projectId: string | null | undefined, table: readonly ArticleOutcome[], env: Record<string, string | undefined> = process.env): Promise<number> {
  if (!projectId || !isLearningRecordEnabled(env)) return 0
  let inserted = 0
  for (const p of proposalsOf(table)) {
    const r = await recordLearningAction(admin, { projectId, source: BLOG_SOURCE, ...p }, env)
    if (r === 'inserted') inserted++
    if (r === 'not_deployed' || r === 'error') break
  }
  return inserted
}

/** The last time the article behind this URL changed, or null. Locale comes from the first path segment when it is one. */
export async function articleUpdatedAt(admin: Admin, url: string): Promise<string | null> {
  const m = /\/(?:([a-zA-Z-]{2,5})\/)?articles\/([^/?#]+)/.exec(url)
  if (!m) return null
  const slug = decodeURIComponent(m[2])
  let q = admin.from('articles').select('updated_at').eq('slug', slug)
  if (m[1]) q = q.eq('locale', m[1])
  const { data } = await q.order('updated_at', { ascending: false }).limit(1)
  return ((data ?? []) as { updated_at: string | null }[])[0]?.updated_at ?? null
}
