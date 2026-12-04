/**
 * blog_plan reads and writes, and the one insert into the public `articles`
 * table that publishes an auto-written article.
 *
 * Every claim is atomic in the same way the customer engine's are: the update
 * carries the status it expects in its WHERE, so two overlapping runs cannot
 * both take the same row (the 15-minute cron-job.org call and the daily Vercel
 * cron can overlap).
 */

import type { createAdminClient } from '@/lib/supabase/admin'
import { sanitizePublicArticleHtml } from '@/lib/content/public-article-html'
import { articlePublishBlockReason } from '@/lib/articles/publish-rules'
import { BLOG_AUTO_LOCALES, type BlogAutoLocale } from '@/lib/blog/auto/rotation'
import { keywordDifficulty, type SelectedKeyword } from '@/lib/blog/auto/keyword-plan'
import type { InternalLinkTarget } from '@/lib/blog/auto/brief'
import { BLOG_AUTHOR } from '@/lib/blog/auto/brief'

type Admin = ReturnType<typeof createAdminClient>

export const PLAN_TABLE = 'blog_plan'
/** A row claimed longer than this had its run killed mid-flight. */
export const STALE_LOCK_MS = 45 * 60 * 1000
export const MAX_ATTEMPTS = 3

const nowIso = () => new Date().toISOString()

export interface PlanRow {
  id: string
  locale: BlogAutoLocale
  topic: string
  primary_keyword: string
  secondary_keywords: string[] | null
  monthly_searches: number | null
  /** Advertiser competition as Keyword Planner bucketed it: LOW/MEDIUM/HIGH. */
  competition: string | null
  status: string
  attempts: number
  /**
   * Why the PREVIOUS attempt at this row was refused. The claim below clears
   * the column (the new attempt has not failed yet), so the value returned here
   * is the one read before the clear: it is what the next brief is built from
   * (lib/blog/auto/brief.ts, `retryBriefNotes`).
   */
  last_error: string | null
}

const PLAN_FIELDS = 'id, locale, topic, primary_keyword, secondary_keywords, monthly_searches, competition, status, attempts, last_error'

/** Keywords already spoken for in this language: planned, in flight, or published. */
export async function readTakenKeywords(admin: Admin, locale: BlogAutoLocale): Promise<string[]> {
  const [{ data: plan }, { data: articles }] = await Promise.all([
    admin.from(PLAN_TABLE).select('primary_keyword, topic').eq('locale', locale).neq('status', 'rejected'),
    admin.from('articles').select('title').eq('locale', locale),
  ])
  const taken: string[] = []
  for (const row of (plan ?? []) as { primary_keyword: string; topic: string }[]) {
    taken.push(row.primary_keyword, row.topic)
  }
  for (const row of (articles ?? []) as { title: string | null }[]) {
    if (row.title) taken.push(row.title)
  }
  return taken.filter(Boolean)
}

/**
 * Add researched keywords to the queue. The unique (locale, primary_keyword)
 * constraint is the real guard, so a row that is already there is ignored
 * rather than updated: its topic may have been edited by hand.
 */
export async function addPlanRows(admin: Admin, locale: BlogAutoLocale, keywords: SelectedKeyword[]): Promise<number> {
  if (!keywords.length) return 0
  const rows = keywords.map((k) => ({
    locale,
    topic: k.keyword,
    primary_keyword: k.keyword,
    monthly_searches: k.monthlySearches,
    competition: k.competition,
    source: 'keyword_planner',
  }))
  const { data, error } = await admin
    .from(PLAN_TABLE)
    .upsert(rows, { onConflict: 'locale,primary_keyword', ignoreDuplicates: true })
    .select('id')
  if (error) return 0
  return (data ?? []).length
}

export async function countPlanned(admin: Admin, locale: BlogAutoLocale): Promise<number> {
  const { count } = await admin
    .from(PLAN_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('locale', locale)
    .eq('status', 'planned')
  return count ?? 0
}

/** Our own published articles of this language, newest first — the link targets. */
export async function readInternalTargets(admin: Admin, locale: BlogAutoLocale, limit = 6): Promise<InternalLinkTarget[]> {
  const { data } = await admin
    .from('articles')
    .select('title, slug')
    .eq('locale', locale)
    .eq('is_published', true)
    .order('published_at', { ascending: false })
    .limit(limit)
  const rows = ((data ?? []) as { title: string | null; slug: string | null }[])
    .filter((r): r is { title: string; slug: string } => !!r.title && !!r.slug)
  if (!rows.length) return []

  // The keyword each of those articles was written for, which is the anchor
  // text the brief offers for it (`anchorTextFor`). It lives on the plan row,
  // keyed on the slug the publish wrote back; 213 of the 221 published
  // articles have one, and the eight that do not are the hand-written Hebrew
  // articles, which fall back to their title.
  const { data: plans } = await admin
    .from(PLAN_TABLE)
    .select('article_slug, primary_keyword')
    .eq('locale', locale)
    .in('article_slug', rows.map((r) => r.slug))
  const keywordOf = new Map<string, string>()
  for (const row of (plans ?? []) as { article_slug: string | null; primary_keyword: string | null }[]) {
    if (row.article_slug && row.primary_keyword) keywordOf.set(row.article_slug, row.primary_keyword)
  }
  return rows.map((r) => ({ ...r, keyword: keywordOf.get(r.slug) ?? null }))
}

/** How winnable a queued row is, by the same measure the research uses. */
export function planRowDifficulty(row: PlanRow): number {
  return keywordDifficulty({
    keyword: row.primary_keyword,
    competition: (row.competition as 'LOW' | 'MEDIUM' | 'HIGH' | null) ?? null,
    competitionIndex: null,
    avgMonthlySearches: row.monthly_searches,
  }, row.locale)
}

/** How many queued rows are weighed before one is claimed. */
export const CLAIM_CANDIDATES = 200

/**
 * TAKE THE MOST WINNABLE PLANNED ROW OF THIS LANGUAGE, ATOMICALLY.
 *
 * It used to take the highest-VOLUME one, and that single ORDER BY quietly
 * undid the whole selection policy. `selectKeywords` ranks the research by
 * what this site can win — least advertiser competition first, a specific
 * keyword before a head term, volume only as the tie-breaker — and then this
 * function reached past all of it for the biggest number in the table.
 *
 * Measured in blog_plan on 21 Nov 2026, and it is not a subtle effect: the 213
 * rows PUBLISHED average 7,868 monthly searches, up to 450,000. The 121 rows
 * still sitting as `planned` average 136, and never exceed 590. Every head
 * term has been written and the entire winnable tail is still waiting — in
 * every language (English published 28,752 on average against 470 waiting,
 * German 19,231 against 163, Japanese 8,685 against 99). The audit's finding
 * that the blog "still picks unwinnable heads" is this line, not the research.
 *
 * Two other things the old shape got wrong, both latent rather than live:
 *
 *   * A row whose attempts were spent while its status was `planned` — which
 *     `recoverStaleLocks` can produce, since it returns a row to `planned`
 *     without looking at its attempts — sat at the top of the volume order and
 *     made this function return null for that language FOREVER. Rows with
 *     spent attempts are now excluded in the query.
 *   * Losing the race for one row returned null, and the language went without
 *     an article although other rows were free. It now tries the next
 *     candidate, which is what makes the 15-minute call and the daily cron
 *     safe to overlap.
 */
export async function claimNextPlanRow(admin: Admin, locale: BlogAutoLocale): Promise<PlanRow | null> {
  const { data } = await admin
    .from(PLAN_TABLE)
    .select(PLAN_FIELDS)
    .eq('locale', locale)
    .eq('status', 'planned')
    .lt('attempts', MAX_ATTEMPTS)
    .order('created_at', { ascending: true })
    .limit(CLAIM_CANDIDATES)
  const rows = (data ?? []) as PlanRow[]
  if (!rows.length) return null

  const ranked = [...rows].sort((a, b) => {
    const d = planRowDifficulty(a) - planRowDifficulty(b)
    if (d !== 0) return d
    return (b.monthly_searches ?? 0) - (a.monthly_searches ?? 0)
  })

  for (const row of ranked) {
    const { data: claimed } = await admin
      .from(PLAN_TABLE)
      .update({ status: 'generating', locked_at: nowIso(), attempts: (row.attempts ?? 0) + 1, last_error: null })
      .eq('id', row.id)
      .eq('status', 'planned')
      .select(PLAN_FIELDS)
      .maybeSingle()
    const taken = claimed as PlanRow | null
    // Another run took this one between the read and the update. The next
    // candidate is still ours to try.
    if (!taken) continue
    // The update wiped last_error; hand back the one the previous attempt left,
    // which is the whole point of reading it.
    return { ...taken, last_error: row.last_error ?? null }
  }
  return null
}

/** Put a row back after a failure, or park it once the attempts are spent. */
export async function releasePlanRow(admin: Admin, id: string, reason: string, attempts: number): Promise<void> {
  await admin
    .from(PLAN_TABLE)
    .update({
      status: attempts >= MAX_ATTEMPTS ? 'failed' : 'planned',
      last_error: reason,
      locked_at: null,
    })
    .eq('id', id)
}

/** A run that died mid-generation leaves a row claimed; this frees it. */
export async function recoverStaleLocks(admin: Admin): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_LOCK_MS).toISOString()
  const { data } = await admin
    .from(PLAN_TABLE)
    .update({ status: 'planned', locked_at: null, last_error: 'stale_lock_recovered' })
    .eq('status', 'generating')
    .lt('locked_at', cutoff)
    .select('id')
  return (data ?? []).length
}

export interface ArticleToPublish {
  locale: BlogAutoLocale
  title: string
  slug: string
  excerpt: string
  metaTitle: string
  metaDescription: string
  /** Raw generated HTML; sanitized here, never stored as received. */
  html: string
  featuredImageUrl: string
  featuredImageAlt: string
}

export type PublishOutcome =
  | { ok: true; articleId: string; slug: string }
  | { ok: false; reason: string }

/**
 * A FREE SLUG, BEFORE THE COVER IS PAID FOR.
 *
 * Measured 22 November 2026: Hebrew and Spanish each lost a pass of the day to
 * `publish:slug_taken`, at attempt 1, and went back to `planned`. The model
 * chooses the slug, in English, and `articles.slug` is unique ACROSS locales, so:
 *
 *   es "webmaster tools google" -> `webmaster-tools-google-guide`, which the
 *        Portuguese article already owns. A different language, a different
 *        article, the same English words.
 *   he "קידום חנות אינטרנטית" -> `ecommerce-seo-guide`, which a Hebrew article
 *        already owns. The same topic, already written.
 *
 * And the check ran LAST, inside publishPlanArticle, after the article and its
 * cover image had both been generated. Each collision threw away a Gemini
 * article and a Gemini image, and since the row returned to `planned` with the
 * same keyword the model would say the same slug again, twice more.
 *
 * So the slug is settled first. Another language holds it: this article takes
 * the language as a suffix (`webmaster-tools-google-guide-es`). The same
 * language holds it: the same suffix applies. Until 24 Nov 2026 this parked the
 * row, and every parked row was an hour in which the language published nothing
 * (he and ko on 23 Nov); an article on a close topic is better than a day with
 * none, and the runner logs the rename so a cannibalising pair can be seen.
 */
export type SlugResolution =
  | { ok: true; slug: string; renamed: boolean }
  | { ok: false; reason: 'slug_taken' }

export async function resolveFreeSlug(admin: Admin, slug: string, locale: string): Promise<SlugResolution> {
  const tag = locale.toLowerCase()
  const candidates = [slug, `${slug}-${tag}`, `${slug}-${tag}-2`, `${slug}-${tag}-3`]
  const { data } = await admin.from('articles').select('slug, locale').in('slug', candidates)
  const taken = new Map<string, string | null>()
  for (const row of (data ?? []) as { slug: string; locale: string | null }[]) taken.set(row.slug, row.locale)
  if (!taken.has(slug)) return { ok: true, slug, renamed: false }
  const free = candidates.find((c) => !taken.has(c))
  return free ? { ok: true, slug: free, renamed: true } : { ok: false, reason: 'slug_taken' }
}

/**
 * Insert the article and mark its plan row published, in that order: a row
 * marked published without an article would silently drop the keyword, while an
 * article whose row is still 'generating' is recovered by the stale-lock sweep
 * and then seen as already published by the duplicate-slug check.
 */
export async function publishPlanArticle(admin: Admin, planId: string, article: ArticleToPublish): Promise<PublishOutcome> {
  // The same rule the admin API and the internal endpoint enforce: nothing
  // reaches the blog published without a cover.
  const blocked = articlePublishBlockReason({ is_published: true, featured_image_url: article.featuredImageUrl })
  if (blocked) return { ok: false, reason: 'missing_featured_image' }

  const { data: existing } = await admin.from('articles').select('id').eq('slug', article.slug).maybeSingle()
  if (existing) return { ok: false, reason: 'slug_taken' }

  const { data, error } = await admin
    .from('articles')
    .insert([{
      locale: article.locale,
      title: article.title,
      slug: article.slug,
      excerpt: article.excerpt || null,
      content: sanitizePublicArticleHtml(article.html),
      meta_title: article.metaTitle || null,
      meta_description: article.metaDescription || null,
      featured_image_url: article.featuredImageUrl,
      featured_image_alt: article.featuredImageAlt || null,
      author: BLOG_AUTHOR,
      is_published: true,
      published_at: nowIso(),
    }])
    .select('id')
    .single()

  if (error || !data) return { ok: false, reason: 'insert_failed' }
  const articleId = (data as { id: string }).id

  await admin
    .from(PLAN_TABLE)
    .update({ status: 'published', article_id: articleId, article_slug: article.slug, locked_at: null, last_error: null })
    .eq('id', planId)

  return { ok: true, articleId, slug: article.slug }
}

/**
 * Which languages already have an article published today (UTC), so a run that
 * fires every fifteen minutes writes one article a language a day and no more.
 */
export async function localesPublishedSince(admin: Admin, sinceIso: string): Promise<BlogAutoLocale[]> {
  const { data } = await admin
    .from('articles')
    .select('locale')
    .eq('is_published', true)
    .gte('published_at', sinceIso)
  return ((data ?? []) as { locale: string | null }[])
    .map((r) => r.locale)
    .filter((l): l is BlogAutoLocale => !!l && (BLOG_AUTO_LOCALES as readonly string[]).includes(l))
}

/** How many articles each language has published since `sinceIso`. */
export async function publishedCountsSince(admin: Admin, sinceIso: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const locale of await localesPublishedSince(admin, sinceIso)) out[locale] = (out[locale] ?? 0) + 1
  return out
}

/**
 * WHEN EACH LANGUAGE LAST GOT AN ARTICLE, so the morning can serve the hungriest
 * one first. Walking lib/blog/auto/rotation.ts in order alone is what left
 * Italian and Japanese without a page: the languages ahead of them retried and
 * spent the window. Never published reads as the empty string, which sorts
 * before every date — a brand-new language goes first.
 */
export async function lastPublishedByLocale(admin: Admin): Promise<Record<string, string>> {
  const { data } = await admin
    .from('articles')
    .select('locale, published_at')
    .eq('is_published', true)
    .order('published_at', { ascending: false })
    .limit(500)
  const out: Record<string, string> = {}
  for (const row of (data ?? []) as { locale: string | null; published_at: string | null }[]) {
    if (!row.locale || !row.published_at) continue
    if (!(row.locale in out)) out[row.locale] = row.published_at
  }
  return out
}

/**
 * HOW MANY ROWS OF EACH LANGUAGE WERE REFUSED TODAY, so the morning stops
 * handing every pass to a language that cannot get past the gates.
 *
 * 12 Nov 2026: Spanish and Portuguese published, and then French took the
 * 07:46, 08:01, 08:17 and 08:32 passes in a row and ended each one with
 * nothing — three `truth:percentage_claim` and one `publish:slug_taken`. It
 * took them because it had gone longest without an article and so sorted first
 * every time, and a gate failure ends the pass (the Gemini call is already
 * spent). Eight languages that had never been tried waited behind it. The same
 * head-of-line block as 10-11 Nov, with a failure in place of an empty queue.
 *
 * A row released after a refusal keeps `last_error` until its next claim, so a
 * row carrying one and touched today is a refusal of today. This undercounts a
 * row that failed and then published later the same day, because the publish
 * clears the column — which is the right direction to be wrong in: a language
 * that published is out of the queue anyway.
 */
export async function gateFailuresTodayByLocale(admin: Admin, sinceIso: string): Promise<Record<string, number>> {
  const { data } = await admin
    .from(PLAN_TABLE)
    .select('locale')
    .not('last_error', 'is', null)
    .gte('updated_at', sinceIso)
  const out: Record<string, number> = {}
  for (const row of (data ?? []) as { locale: string | null }[]) {
    if (!row.locale) continue
    out[row.locale] = (out[row.locale] ?? 0) + 1
  }
  return out
}

/**
 * Is a run of this language in flight? A claimed row means another invocation
 * is generating right now, and a second one would publish a second article.
 * A row claimed longer than STALE_LOCK_MS is not counted: recoverStaleLocks
 * frees it, and until it does, the language is not blocked for the day.
 */
export async function isLocaleGenerating(admin: Admin, locale: BlogAutoLocale): Promise<boolean> {
  const cutoff = new Date(Date.now() - STALE_LOCK_MS).toISOString()
  const { data } = await admin
    .from(PLAN_TABLE)
    .select('id')
    .eq('locale', locale)
    .eq('status', 'generating')
    .gte('locked_at', cutoff)
    .limit(1)
  return (data ?? []).length > 0
}
