/**
 * THE MONTHLY TOPIC TOP-UP: topics never run out.
 *
 * WHY. Topics were created only when the merchant asked: approving ideas, "add a
 * keyword", the brief form. Nothing refilled them. A pool publishing twice a week
 * drains its queue in weeks, and then publishes nothing (the runner's
 * "due_but_no_queued_items"). In Production on 29 Sep 2026, www.matalon.co.il's
 * active pool had 0 queued topics and 4dogsoriginal.co.il 2, while 143 and 117 ideas
 * sat pending in their plans; 10 of 21 automated projects had no new topic in 60 days.
 *
 * WHAT. Once a day, in the automation cron's window, every ACTIVE project of an
 * ENTITLED owner gets enough unused topics for its next month:
 *   target   a project with an active pool: what the pool publishes in 30 days,
 *            never more than the plan's articles a month; without a pool: its share
 *            of the plan's articles a month. At most PER_PROJECT_TARGET_CAP.
 *   supply   an active pool: its items still waiting (queued / scheduled /
 *            generated); without a pool: approved and suggested topics.
 *   refill   first from the ideas ALREADY in its plan (pending content_topic_ideas:
 *            free, no model; the ideas saved within STALE_IDEA_DAYS first as a group,
 *            then the plan's best score); only when those run out, one batch of
 *            the SAME engine the strategy tab uses (generateFromBriefs → the same
 *            finalization guards), for ONE project per run, whose leftovers stay in
 *            the plan as ideas for the next months. When no plan has run dry, that
 *            batch goes to a project whose plan is old stock only (no pending idea
 *            newer than STALE_IDEA_DAYS), so the next months are planned from
 *            research that knows the site as it is today; its old ideas are left
 *            where they are and are still used, so no queue runs dry for this.
 *   guard    every candidate passes the cannibalization check (lib/content/
 *            cannibalization): a subject already on the site, ranking in Search
 *            Console, or planned, is SKIPPED (an automatic path never warns).
 *   mark     the idea it came from is marked approved with source_context
 *            'auto_topup', which is how the strategy tab shows "new topics we
 *            prepared for you this month".
 *   queue    a new topic joins the project's ACTIVE pool, as the merchant's own
 *            approved topics do; the pool's own schedule publishes it. Without an
 *            active pool the topic is only planned: nothing is generated.
 *
 * WHAT IT NEVER DOES. It generates no article, publishes nothing, reserves or
 * consumes no article quota, and never changes a plan, a quota, billing, a pool's
 * settings or the merchant's own topics. It reads the entitlement with the existing
 * checks (getUserEntitlement, and assertContentGenerationAllowedForUser before a
 * model call) and changes neither. Trial and unpaid owners are skipped.
 *
 * BOUNDED AND IDEMPOTENT.
 *   - Production only (VERCEL_ENV), in the UTC hours WINDOW_HOURS_UTC; outside,
 *     it returns at once without reading anything. CONTENT_TOPUP_DISABLED=1 stops it.
 *   - A project with enough supply is skipped after one count.
 *   - At most MAX_PROJECTS_PER_RUN projects a run, projects with an active pool
 *     first; with more, each quarter hour starts further along the list.
 *   - An idea becomes a topic only through a conditional claim (pending → approved),
 *     so two overlapping runs never make one idea twice; the supply is counted again
 *     before every claim, so they do not overshoot the target either.
 *   - The model: never in the window's first quarter hour (when the Vercel cron and
 *     cron-job.org fire together), one project per run, rotating by the quarter hour
 *     so a project that yields nothing cannot starve the others, and only with
 *     MIN_MS_FOR_MODEL left before the cron's deadline.
 *   - One log line, only when it did something.
 */
import { randomUUID } from 'crypto'
import type { createAdminClient, ServiceRoleClient } from '@/lib/supabase/admin'
import { getUserEntitlement } from '@/lib/subscription'
import { assertContentGenerationAllowedForUser } from '@/lib/content/entitlement-guard'
import { articlesPerMonthForShare, articlesPerMonthPerSite, monthlyForSite, resolveIntervalDays, type Cadence } from '@/lib/content/automation/schedule'
import { isPlanCode, PLAN_CATALOG } from '@/lib/plans/catalog'
import { encodeBriefSections } from '@/lib/content/brief-notes'
import { topicKeywordFrom } from '@/lib/content/keyword-shape'
import { insertPendingIdeas } from '@/lib/content/recommendations/topic-idea-store'
import { buildKeywordGuard } from '@/lib/content/recommendations/keyword-guard'
import { finalizeRecommendationAttempt } from '@/lib/content/recommendations/finalize-attempt'
import { generateFromBriefs } from '@/lib/content/recommendations/generate-from-briefs'
import { newRunCostController } from '@/lib/content/recommendations/run-cost-controller'
import type { TopicSuggestion } from '@/lib/content/recommendations/types'
import { isGscReadOnlyEnabled } from '@/lib/gsc/config'
import { loadOverlapIndex } from '@/lib/content/cannibalization/load'
import { measureCpu, startCpuJob } from '@/lib/observability/cpu-measure'
import { checkOverlap, skipOverlapping, SITE_AND_PLAN_KINDS, type OverlapIndex, type OverlapKind } from '@/lib/content/cannibalization/check'
import { mainPhrase, subjectWords } from '@/lib/content/cannibalization/normalize'
import { buildSiteVocabulary } from '@/lib/content/recommendations/engine'
import { readMerchantTrackedKeywords } from '@/lib/content/recommendations/site-subject'
import { MIN_SITE_VOCAB_TOKENS, researchKeywordIssue } from '@/lib/content/recommendations/keyword-research'
import { TOPUP_SOURCE_CONTEXT } from './topup-provenance'

type Admin = ReturnType<typeof createAdminClient>

export { TOPUP_SOURCE_CONTEXT }
/**
 * THE WINDOW IS THE DAILY BUDGET. One project gets the model per run
 * (MODEL_PROJECTS_PER_RUN), the cron fires every SLOT_MINUTES, and the window's
 * first quarter hour never asks, so the number of batches a day is exactly the
 * number of slots in this window minus one. No counter is needed and none can
 * drift: widening the window is how the budget is raised.
 *
 * 27 October 2026, measured in Production, after Oren's requirement that a
 * paying account always hold at least a month of topics to approve. Two hours
 * gave 7 batches a day. There are 47 active projects, 29 of them below a
 * month's target and 21 holding nothing at all, and one batch yields 1 to 3
 * ideas, so filling a project from empty takes about six batches. At 7 a day a
 * given project was reached roughly every four days and the backlog could not
 * close at all: the arithmetic, not an opinion. Eight hours give 31 a day,
 * which closes those 29 projects within a week and then runs well above the
 * steady state (~12 a day: each project consumes only what it publishes).
 *
 * 15 November 2026 — MEASURED AGAIN AND LEFT AT EIGHT HOURS. The Production log
 * that morning read `projectsChecked: 46, notEntitled: 23, enough: 22, thinPlans: 1`
 * on every run, so the whole fleet came down to ONE candidate and the 31 batches
 * were going almost entirely unused. Both of those numbers were defects (see
 * trialIdeaTarget below). Widening the window was the obvious reflex and it was WRONG:
 * counted over the real Production rows, fixing them leaves 4 projects under their
 * idea target and 7 whose queue is refilled for free, i.e. about 5 candidates for
 * the model rather than 1 — and 31 batches a day already give each of them about
 * six. Widening would have bought model calls nobody consumes.
 * THE WINDOW REMAINS THE WHOLE BUDGET: widening it is how the daily number of
 * batches is raised and narrowing it is how the spend is cut, and it is the only
 * thing to move when the candidate count really does grow.
 */
export const WINDOW_HOURS_UTC: readonly number[] = [5, 6, 7, 8, 9, 10, 11, 12]
export const SLOT_MINUTES = 15
export const PER_PROJECT_TARGET_CAP = 12
export const PER_RUN_ADD_CAP = 12
export const MAX_PROJECTS_PER_RUN = 60
/** The active projects listed per run (ids and owners only). */
export const MAX_PROJECT_ROWS = 2000
export const MODEL_PROJECTS_PER_RUN = 1
/** How many of the neediest candidates the one model batch rotates over (15 Nov 2026). */
export const MODEL_PICK_POOL = 8
/**
 * 18 October 2026 — AN IDEA OLDER THAN THIS IS OLD STOCK.
 *
 * The refill reads the plan's ideas first because they are free, and only asks the
 * model when they run out. A plan that holds hundreds of ideas never runs out, so on
 * 18 Oct 2026 fourteen active projects had no idea newer than 10 July while topics
 * were still being prepared for them every day, all of them from that July batch —
 * written before the relevance rules, the business profile and the site mapping
 * improved, and before the merchant's own catalogue moved on. A plan whose newest
 * idea is older than this gets the model's batch too, so the next months are planned
 * from fresh research; its old ideas stay exactly where they are and are still used
 * when nothing fresher covers the target, so no queue ever runs dry for this.
 */
export const STALE_IDEA_DAYS = 90
export const MODEL_TARGET_COUNT = 12
/**
 * A FREE WEEK GETS A MONTH OF TOPICS TO APPROVE, AND NOT ONE BATCH MORE
 * (Oren, 27 October 2026: "on a free week there is no need to fill another
 * batch beyond the month, but it is obvious there must be at least a month's
 * worth of topics").
 *
 * The trial's own article allowance is one article for its whole lifetime, so
 * the existing target worked out at one topic and the account was skipped as
 * not entitled before even that. Measured the same day: every project created
 * in October got its ideas on the day it was created and never again, 3 to 7 of
 * them, because the top-up asks for an active paid plan. What a trial should
 * hold is what the entry plan publishes in a month, so the merchant sees the
 * product rather than the trial's one-article cap.
 */
export const TRIAL_IDEA_TARGET = PLAN_CATALOG.regular.maxArticlesPerPeriodAccountWide
export const MIN_MS_FOR_MODEL = 150_000
export const MIN_MS_FOR_PROJECT = 15_000
/** Pool items that will still publish. */
export const WAITING_ITEM_STATUSES: readonly string[] = ['queued', 'scheduled', 'generated']
/** Topics not written yet. */
export const UNUSED_TOPIC_STATUSES: readonly string[] = ['approved', 'suggested']
/** The idea sources article_topics accepts as they are; any other is 'project_data'. */
const TOPIC_SOURCES = new Set(['keyword', 'project_data', 'keyword_research_url'])
/** What the top-up skips: the site and the planned topics, and, for new model ideas, the plan's other ideas. */
const SKIP_KINDS: readonly OverlapKind[] = SITE_AND_PLAN_KINDS
const SKIP_KINDS_NEW: readonly OverlapKind[] = [...SITE_AND_PLAN_KINDS, 'idea']

export interface PoolLite { id: string; cadence: string | null; interval_days: number | null; publish_days: number[] | null }

/** Articles a pool publishes in 30 days. */
export function poolMonthlyRate(pool: PoolLite): number {
  const days = Array.isArray(pool.publish_days) ? pool.publish_days.filter((d) => Number.isInteger(d)) : []
  if (days.length > 0) return Math.ceil((days.length * 30) / 7)
  return Math.ceil(30 / resolveIntervalDays((pool.cadence ?? 'weekly') as Cadence, pool.interval_days))
}

/**
 * How many unused topics cover the project's next month. The plan's articles a month
 * are account-wide: a project with a pool needs what the pool publishes (the plan caps
 * it anyway); a project without one gets its share of the plan.
 */
export function topUpTarget(input: {
  monthlyArticles: number; ownerProjects: number; pool: PoolLite | null
  /**
   * A paid plan sets the pool's rhythm. `activeQueues` is the even split;
   * `monthlyForThisSite` is this website's actual monthly count when its owner
   * gave it a share of its own, and takes precedence — a website given a bigger
   * share needs the topics to fill it, or the queue runs dry at the old rate.
   */
  planRhythm?: { activeQueues: number; monthlyForThisSite?: number } | null
}): number {
  const monthly = Math.max(0, Math.floor(input.monthlyArticles))
  if (monthly === 0) return 0
  const poolRate = input.pool && input.planRhythm
    ? typeof input.planRhythm.monthlyForThisSite === 'number'
      ? articlesPerMonthForShare(input.planRhythm.monthlyForThisSite)
      : articlesPerMonthPerSite(monthly, input.planRhythm.activeQueues)
    : input.pool ? poolMonthlyRate(input.pool) : 0
  const raw = input.pool
    ? Math.min(poolRate, monthly)
    : Math.ceil(monthly / Math.max(1, input.ownerProjects))
  return Math.max(1, Math.min(PER_PROJECT_TARGET_CAP, raw))
}

/**
 * 15 November 2026 — A TRIAL'S IDEA TARGET WAS FOUR, WHATEVER ITS QUEUE PUBLISHES.
 *
 * Measured in Production that morning, from the top-up's own log line, identical on
 * every run: `projectsChecked: 46, notEntitled: 23, enough: 22, thinPlans: 1`. The
 * whole fleet came down to one model candidate a run — about five new ideas a day
 * for 46 projects, with 20 of them holding no idea at all.
 *
 * `enough: 22`. A project owned by an account still IN TRIAL took this branch, and
 * its idea target was the flat TRIAL_IDEA_TARGET: what the ENTRY plan publishes in a
 * month (4). A project holding 4 ideas was therefore counted full and never asked
 * again — nowhere near a month for a queue that publishes several times a week. The
 * target is now what ITS OWN QUEUE really publishes in 30 days (poolMonthlyRate),
 * never below the entry plan's month and never above PER_PROJECT_TARGET_CAP. With no
 * active queue the entry plan's month is the whole target, as before.
 *
 * `notEntitled: 23` — 23 of the trials have EXPIRED, and those projects are skipped
 * here before anything is read. That is Oren's explicit rule of 15 November 2026: an
 * expired trial does not get publishing. Their plans keep whatever they hold, the
 * queue is not refilled, nothing is promoted, and they come back into the top-up the
 * moment the account is paying or in trial again.
 *
 * WHAT THIS DOES NOT DO: it changes no plan, price, quota, subscription or billing
 * state, and it does not let an account GENERATE anything it could not generate
 * before. Every model call still passes `modelAllowed`
 * (assertContentGenerationAllowedForUser) and every article still passes the same
 * gate at generation time. This decides only how many ideas a project in trial is
 * kept stocked with.
 */
export function trialIdeaTarget(pool: PoolLite | null): number {
  if (!pool) return TRIAL_IDEA_TARGET
  return Math.max(1, Math.min(PER_PROJECT_TARGET_CAP, Math.max(TRIAL_IDEA_TARGET, poolMonthlyRate(pool))))
}

/** The quarter hour of the window this run is in (0 = the window's first). -1 outside. */
export function windowSlot(nowMs: number): number {
  const d = new Date(nowMs)
  const idx = WINDOW_HOURS_UTC.indexOf(d.getUTCHours())
  if (idx < 0) return -1
  return idx * (60 / SLOT_MINUTES) + Math.floor(d.getUTCMinutes() / SLOT_MINUTES)
}

export interface GeneratedIdeas { suggestions: TopicSuggestion[]; modelUsed: string | null }

export interface TopUpDeps {
  now: () => number
  /** The existing entitlement, read only. Entitled = an admin or an active paid plan. */
  entitlement: (userId: string) => Promise<{ entitled: boolean; monthlyArticles: number; planRhythm?: boolean; trialActive?: boolean; resolved?: boolean }>
  /** The existing AI-generation gate, asked before any model call. */
  modelAllowed: (userId: string) => Promise<boolean>
  loadIndex: (scope: { projectId: string; userId: string }) => Promise<OverlapIndex>
  /** One batch of the strategy engine, finalized by its own guards. */
  generate: (scope: { projectId: string; userId: string }) => Promise<GeneratedIdeas>
  /**
   * The site's OWN vocabulary (the merchant's pages and the tracked keywords
   * that are not ours). An idea whose keyword these words say is off the site's
   * subject is left in the plan instead of being queued.
   */
  siteVocab: (scope: { projectId: string; userId: string }) => Promise<Set<string>>
}

export interface TopUpSummary {
  state: 'disabled' | 'not_production' | 'outside_window' | 'ran' | 'failed'
  projectsChecked: number
  notEntitled: number
  enough: number
  promoted: number
  queued: number
  skippedOverlap: number
  /** Ideas left in the plan because the site's own words say they are off its subject. */
  skippedOffSubject: number
  modelProjects: number
  modelIdeas: number
  /** Projects whose plan holds only ideas older than STALE_IDEA_DAYS. */
  stalePlans: number
  /** Projects whose PUBLISH queue is full but whose plan holds less than a month of
   *  ideas for the merchant to approve (26 October 2026 — see thinPlans below). */
  thinPlans: number
  /** Projects of a non-paying owner whose own active queue was kept stocked (15 Nov 2026). */
  failures: number
  /**
   * PROJECTS WHOSE PUBLISH QUEUE IS AT ZERO — the number this log line exists for.
   *
   * A project below its target still publishes tomorrow; a project at zero does not
   * publish at all, and the merchant is owed a count of articles a month. Measured in
   * Production on 21 Nov 2026: three active pools were sitting at zero (their last
   * queue item added 25 Sep, 3 Oct and 29 Oct) with 10 and 7 approved ideas waiting
   * in two of them, and NOTHING in 24 hours of logs said so — the run line was
   * printed only when something was promoted, a model batch ran, or a project threw,
   * so the one state that needs an alarm was the one state that was silent.
   */
  dryQueues: number
}

const EMPTY = (state: TopUpSummary['state']): TopUpSummary =>
  ({ state, projectsChecked: 0, notEntitled: 0, enough: 0, promoted: 0, queued: 0, skippedOverlap: 0, skippedOffSubject: 0, modelProjects: 0, modelIdeas: 0, stalePlans: 0, thinPlans: 0, failures: 0, dryQueues: 0 })

function defaultDeps(admin: Admin): TopUpDeps {
  return {
    now: () => Date.now(),
    entitlement: async (userId) => {
      const e = await getUserEntitlement(userId, admin as ServiceRoleClient)
      return {
        entitled: e.isAdmin || e.hasActiveSubscription, monthlyArticles: e.limits.maxArticlesPerPeriodAccountWide,
        planRhythm: !e.isAdmin && isPlanCode(e.plan) && e.limits.maxArticlesPerPeriodAccountWide > 0,
        trialActive: e.trialActive,
      }
    },
    modelAllowed: async (userId) => (await assertContentGenerationAllowedForUser(admin, userId)).allowed,
    loadIndex: (scope) => loadOverlapIndex(admin, scope, { gsc: isGscReadOnlyEnabled() }),
    siteVocab: async (scope) => buildSiteVocabulary(admin, scope.projectId, await readMerchantTrackedKeywords(admin, scope.projectId), scope.userId),
    generate: async (scope) => {
      const controller = newRunCostController('standard', randomUUID(), MODEL_TARGET_COUNT)
      const run = await measureCpu('topup-generateFromBriefs', () => generateFromBriefs(admin, { projectId: scope.projectId, targetCount: MODEL_TARGET_COUNT, qualityMode: 'standard', userId: scope.userId }, controller))
      const guard = await measureCpu('topup-keywordGuard', () => buildKeywordGuard(admin, scope.projectId))
      const existingPages = Array.from(guard.entityOwners).map((n) => ({ name: n, pageType: 'unknown' as const }))
      const finalized = finalizeRecommendationAttempt({ guard, existingPages }, run.suggestions)
      // An article queue takes articles only (the approve-and-queue route's rule).
      const articles = finalized.finalSuggestions.filter((s) => !s.recommendedPageType || s.recommendedPageType === 'article')
      return { suggestions: articles, modelUsed: run.diagnostics.modelPath?.model ?? null }
    },
  }
}

interface ProjectRow { id: string; user_id: string; language: string | null }
interface PoolRow extends PoolLite { project_id: string; user_id: string }
interface IdeaRow {
  id: string; title: string; primary_keyword: string | null; secondary_keywords: unknown; search_intent: string | null
  angle: string | null; recommended_word_count: number | null; suggestion_reason: string | null; score: number | null
  source: string | null; link_plan: unknown
}

type Scope = { projectId: string; userId: string }

async function countSupply(admin: Admin, scope: Scope, pool: PoolRow | null): Promise<number> {
  if (pool) {
    const { count, error } = await admin.from('article_pool_items').select('id', { count: 'exact', head: true })
      .eq('pool_id', pool.id).eq('project_id', scope.projectId).eq('user_id', scope.userId).in('status', [...WAITING_ITEM_STATUSES])
    if (error) throw new Error('supply_read_failed')
    return count ?? 0
  }
  const { count, error } = await admin.from('article_topics').select('id', { count: 'exact', head: true })
    .eq('project_id', scope.projectId).eq('user_id', scope.userId).in('status', [...UNUSED_TOPIC_STATUSES])
  if (error) throw new Error('supply_read_failed')
  return count ?? 0
}

/**
 * IDEAS WAITING FOR THE MERCHANT'S APPROVAL, however old.
 *
 * (26 October 2026, Oren: "if topics were created and the customer does not approve
 * them, it must create enough topics for approval to cover the month at least".)
 * Until now the only thing measured was the PUBLISH queue, and the plan's pending
 * ideas were the refill's source, never a target of their own. A merchant who
 * rejected every idea while the queue was still full was therefore skipped after one
 * count — the queue looked healthy — and the strategy tab had nothing to approve.
 */
async function countPendingIdeas(admin: Admin, scope: Scope): Promise<number> {
  const { count, error } = await admin.from('content_topic_ideas').select('id', { count: 'exact', head: true })
    .eq('project_id', scope.projectId).eq('user_id', scope.userId).eq('status', 'pending')
  if (error) return Number.MAX_SAFE_INTEGER // unreadable: never ask the model on a guess.
  return count ?? 0
}

/** Pending ideas of this plan saved within STALE_IDEA_DAYS. 0 = the plan is old stock only. */
async function countFreshIdeas(admin: Admin, scope: Scope, nowMs: number): Promise<number> {
  const cutoff = new Date(nowMs - STALE_IDEA_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await admin.from('content_topic_ideas').select('id', { count: 'exact', head: true })
    .eq('project_id', scope.projectId).eq('user_id', scope.userId).eq('status', 'pending').gte('created_at', cutoff)
  if (error) return 1 // unreadable: behave exactly as before.
  return count ?? 0
}

const IDEA_COLUMNS = 'id, title, primary_keyword, secondary_keywords, search_intent, angle, recommended_word_count, suggestion_reason, score, source, link_plan'

/**
 * The plan's ideas to promote from, best score first — but the ideas saved within
 * STALE_IDEA_DAYS come first as a group, because the research behind a fresh idea
 * knows the site as it is today, and a plan with hundreds of old ideas would
 * otherwise never reach them. Two reads: the newest ideas, then the plan's best, so
 * a high score from before is still used once the fresh ones are taken.
 */
async function loadPendingIdeas(admin: Admin, scope: Scope, nowMs: number): Promise<IdeaRow[]> {
  const base = () => admin.from('content_topic_ideas').select(IDEA_COLUMNS)
    .eq('project_id', scope.projectId).eq('user_id', scope.userId).eq('status', 'pending')
  const cutoff = new Date(nowMs - STALE_IDEA_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const [freshRes, bestRes] = await Promise.all([
    base().gte('created_at', cutoff).order('score', { ascending: false }).order('created_at', { ascending: false }).limit(80),
    base().order('score', { ascending: false }).order('created_at', { ascending: false }).limit(80),
  ])
  const fresh = (freshRes.error ? [] : (freshRes.data ?? [])) as IdeaRow[]
  const best = (bestRes.error ? [] : (bestRes.data ?? [])) as IdeaRow[]
  const seen = new Set(fresh.map((r) => r.id))
  return [...fresh, ...best.filter((r) => !seen.has(r.id))]
}

const isArticleIdea = (r: IdeaRow) => {
  const pt = r.link_plan && typeof r.link_plan === 'object' ? (r.link_plan as { recommendedPageType?: unknown }).recommendedPageType : undefined
  return typeof pt !== 'string' || pt === 'article'
}

/** Claim one pending idea and turn it into an approved topic (queued when the pool is active). */
async function promoteIdea(admin: Admin, scope: Scope, project: ProjectRow, pool: PoolRow | null, idea: IdeaRow, position: { next: number }): Promise<'promoted' | 'queued' | 'lost' | 'failed'> {
  const nowIso = new Date().toISOString()
  const { data: claimed, error: claimErr } = await admin.from('content_topic_ideas')
    .update({ status: 'approved', approved_at: nowIso, source_context: TOPUP_SOURCE_CONTEXT, updated_at: nowIso })
    .eq('id', idea.id).eq('project_id', scope.projectId).eq('user_id', scope.userId).eq('status', 'pending')
    .select('id')
  if (claimErr) return 'failed'
  if (!Array.isArray(claimed) || claimed.length === 0) return 'lost'

  const secondary = Array.isArray(idea.secondary_keywords) ? (idea.secondary_keywords as unknown[]).map((s) => String(s).trim()).filter(Boolean).slice(0, 10) : []
  const angle = (idea.angle ?? '').trim()
  const { data: topic, error: topicErr } = await admin.from('article_topics').insert({
    user_id: scope.userId,
    project_id: scope.projectId,
    source: TOPIC_SOURCES.has(idea.source ?? '') ? idea.source : 'project_data',
    status: 'approved',
    topic: idea.title,
    // 15 November 2026 — NEVER the title. This column is the article generator's
    // focus keyword, the WordPress focus keyword and the first internal-link anchor
    // candidate, so a title stored here is used as a keyword by all three. An idea
    // with no usable phrase of its own leaves the column empty, which every one of
    // those three handles (lib/content/keyword-shape.ts). The subject gate below
    // deliberately keeps judging `keyword || title`: it needs TEXT to measure
    // relevance against the site's vocabulary, and an empty keyword would make it
    // judge nothing.
    primary_keyword: topicKeywordFrom(idea.primary_keyword),
    secondary_keywords: secondary,
    search_intent: idea.search_intent || null,
    target_audience: null,
    language: project.language,
    desired_word_count: typeof idea.recommended_word_count === 'number' && idea.recommended_word_count > 0 ? idea.recommended_word_count : null,
    brief_notes: angle ? encodeBriefSections({ articleAngle: angle, mustInclude: '', mustAvoid: '' }) : null,
    anchors_json: [],
    suggestion_reason: idea.suggestion_reason || null,
    suggestion_score: typeof idea.score === 'number' && Number.isFinite(idea.score) ? idea.score : null,
    updated_at: nowIso,
  }).select('id').single()
  const topicId = (topic as { id?: string } | null)?.id
  if (topicErr || !topicId) {
    // Give the idea back to the plan, exactly as it was.
    await admin.from('content_topic_ideas')
      .update({ status: 'pending', approved_at: null, source_context: null, updated_at: nowIso })
      .eq('id', idea.id).eq('project_id', scope.projectId).eq('user_id', scope.userId).eq('status', 'approved').is('approved_topic_id', null)
    return 'failed'
  }
  await admin.from('content_topic_ideas').update({ approved_topic_id: topicId, updated_at: nowIso })
    .eq('id', idea.id).eq('project_id', scope.projectId).eq('user_id', scope.userId)

  if (!pool) return 'promoted'
  position.next += 1
  const { error: queueErr } = await admin.from('article_pool_items').insert({
    user_id: scope.userId, project_id: scope.projectId, pool_id: pool.id, topic_id: topicId, article_id: null,
    position: position.next, status: 'queued', updated_at: nowIso,
  })
  return queueErr ? 'promoted' : 'queued'
}

/** Promote pending ideas until the supply meets the target. Returns how many are still missing. */
async function refillFromIdeas(
  admin: Admin, deps: TopUpDeps, scope: Scope, project: ProjectRow, pool: PoolRow | null, target: number,
  index: OverlapIndex, summary: TopUpSummary, opts: { deadlineAt: number; onlyIds?: Set<string> },
): Promise<number> {
  const ideas = (await loadPendingIdeas(admin, scope, deps.now())).filter((r) => isArticleIdea(r) && (!opts.onlyIds || opts.onlyIds.has(r.id)))
  // 18 October 2026 — THE SUBJECT GATE ON THE WAY INTO THE QUEUE. A plan keeps
  // its ideas for months, so ideas saved before the relevance rules improved
  // were still promoted and queued automatically: on one dog-products store the
  // plan held adoption, dogs-for-sale and children's-toy keywords. The gate is
  // the engine's own (researchKeywordIssue) with the site's own words, and it
  // only ever LEAVES an idea in the plan — it deletes nothing and rejects
  // nothing when the vocabulary is too small to judge.
  const vocab = await deps.siteVocab(scope)
  const subjectGate = vocab.size >= MIN_SITE_VOCAB_TOKENS ? vocab : null
  const position = { next: -1 }
  if (pool) {
    const { data } = await admin.from('article_pool_items').select('position').eq('pool_id', pool.id).eq('project_id', scope.projectId).eq('user_id', scope.userId)
      .order('position', { ascending: false }).limit(1)
    position.next = Number((data as { position?: number }[] | null)?.[0]?.position ?? -1)
  }
  // What this run already planned counts as planned for the next idea.
  const planned: OverlapIndex = { entries: [], counts: index.counts }
  let added = 0
  for (const idea of ideas) {
    if (added >= PER_RUN_ADD_CAP || deps.now() > opts.deadlineAt) break
    const supply = await countSupply(admin, scope, pool)
    if (supply >= target) return 0
    if (subjectGate && researchKeywordIssue((idea.primary_keyword ?? '').trim() || idea.title, { brandTokens: new Set<string>(), vocab: subjectGate })) {
      summary.skippedOffSubject++
      continue
    }
    const candidate = { title: idea.title, keyword: idea.primary_keyword }
    if (checkOverlap(index, candidate, { kinds: SKIP_KINDS, excludeIdeaIds: [idea.id] }) || checkOverlap(planned, candidate)) { summary.skippedOverlap++; continue }
    const outcome = await promoteIdea(admin, scope, project, pool, idea, position)
    if (outcome === 'failed') { summary.failures++; continue }
    if (outcome === 'lost') continue
    added++
    summary.promoted++
    if (outcome === 'queued') summary.queued++
    for (const phrase of [idea.primary_keyword ?? '', mainPhrase(idea.title)]) {
      const words = subjectWords(phrase)
      if (words.length) planned.entries.push({ kind: 'topic', label: idea.title, url: null, articleId: null, topicId: null, ideaId: idea.id, words } as OverlapIndex['entries'][number])
    }
  }
  return Math.max(0, target - (await countSupply(admin, scope, pool)))
}

export async function runTopicTopUp(
  admin: Admin,
  options: { env: Record<string, string | undefined>; deadlineAt: number; deps?: Partial<TopUpDeps> },
): Promise<TopUpSummary> {
  if (options.env.CONTENT_TOPUP_DISABLED === '1') return EMPTY('disabled')
  if (options.env.VERCEL_ENV !== 'production') return EMPTY('not_production')
  const deps: TopUpDeps = { ...defaultDeps(admin), ...options.deps }
  const slot = windowSlot(deps.now())
  if (slot < 0) return EMPTY('outside_window')

  const summary = EMPTY('ran')
  // Measurement only (22 Dec 2026): one pass of this run measured 110 s of CPU against 2-4 s for the others;
  // the laps below say which phase it is. A lap prints only when it took 500 ms or more.
  const cpuJob = startCpuJob('topic-topup')
  // The keys of the active projects and pools: the only owner-less reads, ids only.
  const { data: projectRows, error: projErr } = await admin.from('projects').select('id, user_id, language, is_active')
    .eq('is_active', true).order('created_at', { ascending: true }).limit(MAX_PROJECT_ROWS)
  if (projErr) return { ...summary, state: 'failed' }
  const projects = ((projectRows ?? []) as (ProjectRow & { is_active?: boolean | null })[]).filter((p) => p.id && p.user_id)
  const { data: poolRows } = await admin.from('article_pools').select('id, project_id, user_id, cadence, interval_days, publish_days, monthly_share').eq('is_active', true)
  const poolByProject = new Map<string, PoolRow>()
  for (const p of (poolRows ?? []) as PoolRow[]) if (!poolByProject.has(p.project_id)) poolByProject.set(p.project_id, p)

  const ownerProjects = new Map<string, number>()
  for (const p of projects) ownerProjects.set(p.user_id, (ownerProjects.get(p.user_id) ?? 0) + 1)
  const activeQueues = new Map<string, number>()
  for (const p of (poolRows ?? []) as PoolRow[]) activeQueues.set(p.user_id, (activeQueues.get(p.user_id) ?? 0) + 1)
  // Every active queue's declared share, per owner, so each project's own
  // monthly count can be worked out the same way the scheduler works it out.
  const sharesByOwner = new Map<string, { projectId: string; share: number | null }[]>()
  for (const p of (poolRows ?? []) as (PoolRow & { monthly_share?: number | null })[]) {
    const list = sharesByOwner.get(p.user_id) ?? []
    list.push({ projectId: p.project_id, share: p.monthly_share ?? null })
    sharesByOwner.set(p.user_id, list)
  }
  const entitlement = new Map<string, { entitled: boolean; monthlyArticles: number; planRhythm?: boolean; trialActive?: boolean; resolved?: boolean }>()
  /** `gap` is how many topics or ideas this project is still missing: the model is
   *  given the neediest candidates first (15 Nov 2026). */
  type Candidate = { project: ProjectRow; pool: PoolRow | null; target: number; gap: number; index: OverlapIndex | null }
  const stillShort: Candidate[] = []
  /** Plans that filled the target from old stock only: fresh research for their next months. */
  const stalePlans: Candidate[] = []
  /** Queue full, plan thin: nothing for the merchant to approve this month. */
  const thinPlans: Candidate[] = []

  // Projects with an active pool first: an empty queue stops publishing.
  // More than a run's share: each quarter hour starts further along, so all are reached in the day.
  const ordered = [...projects].sort((a, b) => Number(poolByProject.has(b.id)) - Number(poolByProject.has(a.id)))
  const start = ordered.length > MAX_PROJECTS_PER_RUN ? (slot * MAX_PROJECTS_PER_RUN) % ordered.length : 0
  const share = [...ordered.slice(start), ...ordered.slice(0, start)].slice(0, MAX_PROJECTS_PER_RUN)
  for (const project of share) {
    if (deps.now() > options.deadlineAt - MIN_MS_FOR_PROJECT) break
    const scope = { projectId: project.id, userId: project.user_id }
    try {
      summary.projectsChecked++
      let ent = entitlement.get(project.user_id)
      // `resolved: false` is an UNREADABLE entitlement, not an answer about billing:
      // it must stay fail-closed, so the trial path below is not taken either.
      if (!ent) { ent = await deps.entitlement(project.user_id).catch(() => ({ entitled: false, monthlyArticles: 0, resolved: false })); entitlement.set(project.user_id, ent) }
      if (!ent.entitled) {
        // An EXPIRED trial is skipped here, untouched — Oren's rule, 15 Nov 2026.
        // An unreadable entitlement is treated the same way (fail closed).
        if (!ent.trialActive || ent.resolved === false) { summary.notEntitled++; continue }
        // Still in trial: a month of ideas to approve, measured by what this
        // project's own queue publishes rather than the entry plan's flat 4.
        const trialPool = (() => { const p = poolByProject.get(project.id); return p && p.user_id === project.user_id ? p : null })()
        const trialTarget = trialIdeaTarget(trialPool)
        const trialPending = await countPendingIdeas(admin, scope)
        if (trialPending < trialTarget) {
          summary.thinPlans++
          // `pool: null`, exactly as before this change: the queue's cadence SIZES the
          // idea stock, and nothing in this branch feeds the publish queue.
          thinPlans.push({ project, pool: null, target: trialTarget, gap: trialTarget - trialPending, index: null })
        } else summary.enough++
        continue
      }
      const pool = poolByProject.get(project.id) ?? null
      if (pool && pool.user_id !== project.user_id) continue // a pool must be its project owner's
      const owned = sharesByOwner.get(project.user_id) ?? []
      const monthlyForThisSite = monthlyForSite({
        monthlyAllowance: ent.monthlyArticles,
        otherShares: owned.filter((x) => x.projectId !== project.id).map((x) => x.share),
        mine: (pool as (PoolRow & { monthly_share?: number | null }) | null)?.monthly_share ?? null,
      })
      const target = topUpTarget({
        monthlyArticles: ent.monthlyArticles, ownerProjects: ownerProjects.get(project.user_id) ?? 1, pool,
        planRhythm: ent.planRhythm ? { activeQueues: activeQueues.get(project.user_id) ?? 1, monthlyForThisSite } : null,
      })
      if (target === 0) { summary.enough++; continue }
      const supply = await countSupply(admin, scope, pool)
      // Counted BEFORE the refill is attempted, so the number says how many queues
      // were found empty, not how many were still empty when the pass gave up.
      if (pool && supply === 0) summary.dryQueues++
      if (supply >= target) {
        // The publish queue is covered. The IDEAS waiting for approval are a second,
        // independent target: a merchant who rejects what we prepared must still find
        // a month's worth to choose from. A rejected idea is never re-suggested (the
        // keyword guard blocks its phrase), so the model is asked for other subjects.
        const pendingCovered = await countPendingIdeas(admin, scope)
        if (pendingCovered < target) {
          summary.thinPlans++
          thinPlans.push({ project, pool, target, gap: target - pendingCovered, index: null })
        } else summary.enough++
        continue
      }
      const index = await deps.loadIndex(scope)
      const missing = await refillFromIdeas(admin, deps, scope, project, pool, target, index, summary, { deadlineAt: options.deadlineAt - MIN_MS_FOR_PROJECT })
      if (missing > 0) { stillShort.push({ project, pool, target, gap: missing, index: await deps.loadIndex(scope) }); continue }
      // The target was met, but from a plan whose newest idea is old stock
      // (STALE_IDEA_DAYS): the next months are planned from July research unless the
      // model is asked. The index is read only for the one project that is picked.
      const pendingAfter = await countPendingIdeas(admin, scope)
      if (pendingAfter < target) {
        summary.thinPlans++
        thinPlans.push({ project, pool, target, gap: target - pendingAfter, index: null })
      } else if ((await countFreshIdeas(admin, scope, deps.now())) === 0) {
        summary.stalePlans++
        stalePlans.push({ project, pool, target, gap: 0, index: null })
      }
    } catch {
      summary.failures++
    }
  }

  // The model, for one project whose plan has run dry, or, when none has, one whose
  // plan is old stock only. Never in the first quarter hour.
  // An empty queue first, then a plan with nothing left to approve, then a plan that
  // is only old stock: each is a month the merchant would otherwise see nothing new in.
  const candidates = stillShort.length > 0 ? stillShort : thinPlans.length > 0 ? thinPlans : stalePlans
  cpuJob.lap('projectsLoop')
  if (slot > 0 && candidates.length > 0) {
    // 15 November 2026 — THE NEEDIEST PROJECT FIRST, STILL ROTATING. `slot % length`
    // alone treats a project missing twelve ideas and one missing a single idea as
    // equals, which is why a project could sit at zero while others were topped off.
    // The candidates are ordered by how much they are missing and the rotation runs
    // inside the neediest MODEL_PICK_POOL of them, so the emptiest plans get the
    // batches AND a project whose batch yields nothing still cannot starve the rest.
    const pickFrom = [...candidates].sort((a, b) => b.gap - a.gap).slice(0, MODEL_PICK_POOL)
    const pick = pickFrom[slot % pickFrom.length]
    const scope = { projectId: pick.project.id, userId: pick.project.user_id }
    const timeLeft = options.deadlineAt - deps.now()
    if (timeLeft >= MIN_MS_FOR_MODEL && summary.modelProjects < MODEL_PROJECTS_PER_RUN) {
      try {
        if (await deps.modelAllowed(scope.userId)) {
          summary.modelProjects++
          const generated = await deps.generate(scope)
          cpuJob.lap('generate')
          const index = pick.index ?? await deps.loadIndex(scope)
          cpuJob.lap('loadIndex')
          const fresh = skipOverlapping(index, generated.suggestions, SKIP_KINDS_NEW)
          cpuJob.lap('skipOverlapping')
          summary.skippedOverlap += generated.suggestions.length - fresh.length
          if (fresh.length > 0) {
            const persisted = await insertPendingIdeas(admin, { projectId: scope.projectId, userId: scope.userId, batchId: randomUUID(), source: 'hybrid', suggestions: fresh, requestedTier: 'standard', modelUsed: generated.modelUsed })
            summary.modelIdeas += persisted?.inserted ?? 0
            cpuJob.lap('insertPendingIdeas')
            await refillFromIdeas(admin, deps, scope, pick.project, pick.pool, pick.target, index, summary, { deadlineAt: options.deadlineAt })
            cpuJob.lap('refillFromIdeas')
          }
        }
      } catch {
        summary.failures++
      }
    }
  }

  // ONE LINE PER PASS THAT READ ANYTHING, whatever it decided.
  //
  // It used to print only when something was promoted, a model batch ran, or a
  // project threw. That hid the only outcome worth an alarm: a pass that looked at
  // every project, found publish queues at zero, and promoted nothing. On 21 Nov
  // 2026 Production had three such queues and 24 hours of logs held not one
  // `[topic-topup]` line, so there was no way to tell a healthy fleet from a stuck
  // one. The cron's hourly pass gate makes this about eight lines a day.
  if (summary.projectsChecked > 0) {
    const { projectsChecked, notEntitled, enough, promoted, queued, skippedOverlap, skippedOffSubject, modelProjects, modelIdeas, stalePlans, thinPlans, failures, dryQueues } = summary
    console.log('[topic-topup] run', { slot, projectsChecked, notEntitled, enough, promoted, queued, skippedOverlap, skippedOffSubject, modelProjects, modelIdeas, stalePlans, thinPlans, failures, dryQueues })
  }
  return summary
}

/**
 * The cron's way in: after the runner and the seed resume, never before or around
 * them, within what is left of the cron's maxDuration less a margin. It never throws
 * and never rejects: whatever the top-up does, the cron's own work is already done
 * and logged.
 */
export const TOPUP_MARGIN_MS = 10_000
export async function startIsolatedTopUp(
  task: (deadlineAt: number) => Promise<unknown>,
  window: { startedAtMs: number; maxDurationMs: number },
): Promise<void> {
  const deadlineAt = window.startedAtMs + window.maxDurationMs - TOPUP_MARGIN_MS
  if (Date.now() >= deadlineAt) return
  try {
    await task(deadlineAt)
  } catch (e) {
    console.error('[topic-topup] failed', { error: e instanceof Error ? e.name : 'unknown' })
  }
}
