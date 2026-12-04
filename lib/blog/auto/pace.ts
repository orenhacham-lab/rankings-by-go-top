/**
 * HOW FAST THE BLOG WRITES, in one place.
 *
 * Until 4 Dec 2026 the blog wrote ONE article a language a day, and every number
 * around it (the pass gate, the window, the queue floor) was sized for that.
 * Oren asked for about five a day in every language, so the rate is a number here
 * and the rest follows it.
 *
 * THE PACE IS RAISED IN STEPS, NOT IN ONE JUMP. Each step is a change of
 * DAILY_TARGET_PER_LANGUAGE merged after the previous day's numbers were read:
 * how many articles each language actually published, how many the gates
 * refused, how many keywords the research still found. A jump to 55 articles a
 * day that turned out to run the queue dry, or to refuse half of what it wrote,
 * would be paid for in Gemini calls before anyone saw it.
 */

/** Articles one language may publish in a UTC day. */
export const DAILY_TARGET_PER_LANGUAGE = 2

let targetOverride: number | null = null
/** What the window reads. The override exists for the QA suites that pin one pace; nothing in the app sets it. */
export const dailyTarget = (): number => targetOverride ?? DAILY_TARGET_PER_LANGUAGE
export function setDailyTargetForTests(n: number | null): void { targetOverride = n }

/**
 * The blog's own pass gate, apart from the automation gate. The automation pass
 * walks every project's pools and is held to one an hour (pass-gate.ts); the
 * blog needs a pass every quarter hour, and a blog-only pass does none of that
 * walk. The cron calls every fifteen minutes, so twelve minutes lets each of
 * those calls through while still refusing a second caller of the same minute.
 */
export const BLOG_PASS_KEY = 'blog'
export const BLOG_PASS_INTERVAL_MS = 12 * 60_000

/**
 * A pass that finished an article with this much of its budget left starts the
 * next language's article in the same invocation. One article took 78-170 s
 * (daily-window.ts), so less than this is left for the next quarter hour rather
 * than killed mid-publish.
 */
export const SECOND_ARTICLE_MIN_REMAINING_MS = 175_000

/** The plan queue a language must hold, in days of writing, before research runs for it. */
export const QUEUE_FLOOR_DAYS = 4
/** How many rows one research run may add, in days of writing. */
export const QUEUE_BATCH_DAYS = 6
