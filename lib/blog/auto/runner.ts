/**
 * ONE ARTICLE A DAY, IN EVERY LANGUAGE, ON gotopseo.com.
 *
 * The run, in order:
 *   1. free rows whose previous run died mid-generation;
 *   2. top the queue up with researched keywords when it is running low;
 *   3. take the highest-volume planned row of TODAY'S language, write it, make
 *      its cover, and publish it.
 *
 * At most one article per run, and nothing is published twice: the plan row is
 * claimed atomically and the slug is checked against the blog before the insert.
 *
 * Three gates stand between the model and the blog, and any one of them means
 * no article today:
 *   * the generator's own SEO/GEO audit, which only returns an article with no
 *     blockers (lib/content/gemini-article.ts);
 *   * the structural quality gate shared with the customer engine
 *     (lib/content/automation/quality-gate.ts);
 *   * the truth limits (lib/blog/auto/truth-limits.ts).
 * A day without an article costs nothing. A sentence we cannot stand behind,
 * under Oren's name and with his photograph, costs the blog.
 */

import type { createAdminClient } from '@/lib/supabase/admin'
import { generateValidatedArticle } from '@/lib/content/gemini-article'
import { placeholderContext, runQualityGate } from '@/lib/content/automation/quality-gate'
import { BLOG_AUTO_LOCALES, localesForDay, type BlogAutoLocale } from '@/lib/blog/auto/rotation'
import { DAILY_TARGET_PER_LANGUAGE, QUEUE_BATCH_DAYS, QUEUE_FLOOR_DAYS } from '@/lib/blog/auto/pace'
import { buildBlogBrief, RETRY_RULES } from '@/lib/blog/auto/brief'
import {
  MAX_REPAIR_ROUNDS, REWRITE_MIN_REMAINING_MS, repairRefusedSentences, type RewriteBlock,
} from '@/lib/blog/auto/sentence-repair'
import { geminiRewriteBlock } from '@/lib/blog/auto/sentence-rewrite'
import { checkTruthLimits, encodeGateReason } from '@/lib/blog/auto/truth-limits'
import { researchKeywords, selectKeywords } from '@/lib/blog/auto/keyword-plan'
import { createBlogCover } from '@/lib/blog/auto/cover'
import {
  addPlanRows, claimNextPlanRow, countPlanned, publishPlanArticle, readInternalTargets,
  readTakenKeywords, recoverStaleLocks, releasePlanRow, resolveFreeSlug, MAX_ATTEMPTS,
} from '@/lib/blog/auto/store'
import { withArticleWidgets } from '@/lib/blog/auto/widgets'
import { withBodyLinks, checkBodyLinks } from '@/lib/blog/auto/body-links'
import type { ArticleBrief, ValidatedArticle, ValidatedArticleError } from '@/lib/content/gemini-article'
import type { CoverResult } from '@/lib/blog/auto/cover'

type Admin = ReturnType<typeof createAdminClient>

/**
 * The two calls that cost money and leave the process. Injected so the whole
 * run — every gate, every status transition, the widgets, the publish — is
 * exercisable in a QA suite without Gemini.
 */
export interface BlogAutoDeps {
  generate: (brief: ArticleBrief) => Promise<ValidatedArticle | ValidatedArticleError>
  cover: typeof createBlogCover
  /** Rewrites a block the truth gate refused a sentence in. Absent: sentences are only cut. */
  rewrite?: RewriteBlock
}

export const REAL_BLOG_AUTO_DEPS: BlogAutoDeps = {
  generate: generateValidatedArticle,
  cover: createBlogCover,
  rewrite: geminiRewriteBlock,
}

/**
 * Below this many planned rows for a language, research runs for it. A week's
 * worth: every language publishes every day, so a queue of four used to be a
 * rotation's fortnight and is now three days.
 */
export const TOPUP_FLOOR = Math.max(7, QUEUE_FLOOR_DAYS * DAILY_TARGET_PER_LANGUAGE)
/** How many rows one research run may add.  */
export const TOPUP_BATCH = Math.max(8, QUEUE_BATCH_DAYS * DAILY_TARGET_PER_LANGUAGE)

export interface BlogAutoSummary {
  locale: BlogAutoLocale
  staleRecovered: number
  topUpAdded: number
  topUpError: string | null
  planned: number
  published: { slug: string; title: string } | null
  skipped: string | null
  failure: string | null
  durationMs: number
  dryRun: boolean
}

/**
 * The queries a page of ours already holds, for the research ordering.
 *
 * IT MAY NEVER STOP THE TOP-UP. The queue growing is what keeps every
 * language publishing every day; an ordering hint is not worth a language
 * running out of topics, so every failure here — no sync, no rows, a database
 * error — answers with an empty list and the selection is ordered exactly as
 * it was before this existed.
 */
async function readOwnedQueries(admin: Admin): Promise<string[]> {
  try {
    const [{ readOwnSearchRows }, { cannibalTable, ownedQueries }] = await Promise.all([
      import('@/lib/blog/auto/own-search'), import('@/lib/blog/auto/cannibal'),
    ])
    const reading = await readOwnSearchRows(admin)
    if (!reading?.rows.length) return []
    return ownedQueries(cannibalTable(reading.rows))
  } catch {
    return []
  }
}

/** Research + queue top-up for one language, when it is running low. */
async function topUp(admin: Admin, locale: BlogAutoLocale, summary: BlogAutoSummary): Promise<void> {
  if (summary.planned >= TOPUP_FLOOR) return
  const { ideas, error } = await researchKeywords(locale)
  summary.topUpError = error
  if (!ideas.length) return
  const [taken, owned] = await Promise.all([readTakenKeywords(admin, locale), readOwnedQueries(admin)])
  const chosen = selectKeywords({ locale, ideas, taken, limit: TOPUP_BATCH, owned })
  summary.topUpAdded = await addPlanRows(admin, locale, chosen)
  summary.planned = await countPlanned(admin, locale)
}

export async function runBlogAutoPublish(
  admin: Admin,
  opts: { now?: number; dryRun?: boolean; locale?: BlogAutoLocale; deadlineAt?: number } = {},
  deps: BlogAutoDeps = REAL_BLOG_AUTO_DEPS,
): Promise<BlogAutoSummary> {
  const started = Date.now()
  const now = opts.now ?? started
  const locale = opts.locale ?? BLOG_AUTO_LOCALES[0]
  const summary: BlogAutoSummary = {
    locale, staleRecovered: 0, topUpAdded: 0, topUpError: null, planned: 0,
    published: null, skipped: null, failure: null, durationMs: 0, dryRun: !!opts.dryRun,
  }

  summary.staleRecovered = await recoverStaleLocks(admin)
  summary.planned = await countPlanned(admin, locale)
  await topUp(admin, locale, summary)

  if (opts.dryRun) {
    summary.skipped = 'dry_run'
    summary.durationMs = Date.now() - started
    return summary
  }

  const row = await claimNextPlanRow(admin, locale)
  if (!row) {
    summary.skipped = summary.planned > 0 ? 'claim_lost' : 'queue_empty'
    summary.durationMs = Date.now() - started
    return summary
  }

  // `park` ends the row at once instead of handing it back for another try: for
  // a refusal that a retry would only repeat, such as a topic already written.
  const fail = async (reason: string, park = false): Promise<BlogAutoSummary> => {
    await releasePlanRow(admin, row.id, reason, park ? MAX_ATTEMPTS : row.attempts ?? MAX_ATTEMPTS)
    summary.failure = reason
    summary.durationMs = Date.now() - started
    return summary
  }

  const internalTargets = await readInternalTargets(admin, locale)
  const brief = buildBlogBrief({
    locale,
    topic: row.topic,
    primaryKeyword: row.primary_keyword,
    secondaryKeywords: row.secondary_keywords ?? [],
    internalTargets,
    // What the previous attempt at this row was refused for. Without it the
    // retries are blind re-rolls of the brief that just failed.
    previousFailure: row.last_error,
  })

  const generated = await deps.generate(brief)
  if ('error' in generated) return fail(`generate:${generated.reason || generated.error}`)

  const gate = runQualityGate({
    title: generated.article.title,
    content_html: generated.safeHtml,
    slug: generated.slug,
  })
  if (!gate.ok) {
    // The article is thrown away with the run, so whatever tripped the gate is
    // gone unless it is logged here.
    if (gate.failures.includes('placeholder_found')) {
      console.warn('[blog-auto] placeholder in generated article', {
        locale,
        slug: generated.slug,
        inTitle: placeholderContext(generated.article.title),
        inBody: placeholderContext(generated.safeHtml),
      })
    }
    return fail(`quality:${gate.failures.join(',')}`)
  }

  // THE TRUTH GATE REPAIRS BEFORE IT REFUSES (lib/blog/auto/sentence-repair.ts).
  // A word pattern refuses a true sentence in a new shape every week, and a
  // refused article costs the language its whole day. So the one sentence is
  // rewritten (or cut) and the SAME gates run again on what would be published.
  let html = generated.safeHtml
  const truthOf = (h: string) => checkTruthLimits({
    title: generated.article.title,
    metaDescription: generated.article.metaDescription,
    html: h,
  })
  let truth = truthOf(html)
  const repairs: { code: string; how: string; sentence: string }[] = []
  for (let round = 0; !truth.ok && round < MAX_REPAIR_ROUNDS; round++) {
    const roomToRewrite = opts.deadlineAt === undefined || opts.deadlineAt - Date.now() >= REWRITE_MIN_REMAINING_MS
    const fixed = await repairRefusedSentences({
      html, locale, failures: truth.failures, offenders: truth.offenders, rules: RETRY_RULES,
      round, rewrite: roomToRewrite ? deps.rewrite ?? null : null,
    })
    if (!fixed.ok) break
    html = fixed.html
    repairs.push(...fixed.actions)
    truth = truthOf(html)
  }
  if (!truth.ok) {
    // The sentence travels with the codes, so the next attempt is told what it
    // wrote and not only which rule it broke (17 Nov 2026: Italian spent all
    // three attempts on one rule and the window closed with nothing published).
    console.warn('[blog-auto] refused by the truth gate', {
      locale, planId: row.id, failures: truth.failures, samples: truth.samples,
    })
    return fail(encodeGateReason(`truth:${truth.failures.join(',')}`, truth.samples))
  }
  if (repairs.length > 0) {
    console.warn('[blog-auto] truth gate repaired the article', { locale, planId: row.id, repairs })
    // What was cut must not have taken the article under the structural floor.
    const again = runQualityGate({ title: generated.article.title, content_html: html, slug: generated.slug })
    if (!again.ok) return fail(`quality:${again.failures.join(',')}`)
  }

  // The body's links: a bare URL becomes clickable, the product's first mention
  // becomes a link into the trial, and our other articles of this language are
  // offered at the end. The gate then refuses an article that never named the
  // system or carries no way into it.
  const linked = withBodyLinks(html, { locale, internalTargets })
  const links = checkBodyLinks(linked)
  if (!links.ok) return fail(`links:${links.failures.join(',')}`)

  // Settled BEFORE the cover, which is the expensive half (lib/blog/auto/store.ts).
  const free = await resolveFreeSlug(admin, generated.slug, locale)
  if (!free.ok) return fail(`publish:${free.reason}`, true)
  const slug = free.slug
  if (free.renamed) console.warn('[blog-auto] slug taken, published with a suffix', { locale, planId: row.id, from: generated.slug, to: slug })

  const cover: CoverResult = await deps.cover(admin, {
    slug,
    title: generated.article.title,
    topic: row.topic,
    imagePrompt: generated.article.imagePrompt || null,
    locale,
  })
  if (!cover.ok) return fail(`cover:${cover.reason}`)

  const published = await publishPlanArticle(admin, row.id, {
    locale,
    title: generated.article.title,
    slug,
    excerpt: generated.article.excerpt,
    metaTitle: generated.article.metaTitle,
    metaDescription: generated.article.metaDescription,
    // The plan cards and the trial band are appended here, not asked of the
    // model: a widget the article forgot is a page that ends on prose with no
    // way to act on it.
    html: withArticleWidgets(linked),
    featuredImageUrl: cover.url,
    featuredImageAlt: generated.article.title,
  })
  if (!published.ok) return fail(`publish:${published.reason}`)

  summary.published = { slug: published.slug, title: generated.article.title }
  summary.durationMs = Date.now() - started
  return summary
}

/**
 * HOW LONG ONE RUN MAY KEEP WRITING, when it covers every language itself.
 *
 * The route's `maxDuration` is 300s and one article — generation, audit, cover —
 * took 108s on the first real run, so three languages do not reliably fit in
 * one invocation. The scheduler therefore calls the route once per language
 * (see vercel.json), and this budget is the safety net for a call that was
 * given no language: it starts a language only while there is plausibly time
 * for it, and reports the rest as skipped rather than being killed mid-publish.
 */
export const ALL_LOCALES_BUDGET_MS = 200_000

/**
 * One article per language, in order. Used by a call that names no language:
 * each language gets its own run, its own gates and its own summary, so one
 * language's failure never costs another its article.
 */
export async function runBlogAutoPublishAllLocales(
  admin: Admin,
  opts: { now?: number; dryRun?: boolean; budgetMs?: number } = {},
  deps: BlogAutoDeps = REAL_BLOG_AUTO_DEPS,
): Promise<BlogAutoSummary[]> {
  const started = Date.now()
  const budget = opts.budgetMs ?? ALL_LOCALES_BUDGET_MS
  const summaries: BlogAutoSummary[] = []
  for (const locale of localesForDay()) {
    if (summaries.length > 0 && Date.now() - started >= budget) {
      summaries.push({
        locale, staleRecovered: 0, topUpAdded: 0, topUpError: null, planned: 0,
        published: null, skipped: 'time_budget', failure: null, durationMs: 0,
        dryRun: !!opts.dryRun,
      })
      continue
    }
    summaries.push(await runBlogAutoPublish(admin, { ...opts, locale }, deps))
  }
  return summaries
}
