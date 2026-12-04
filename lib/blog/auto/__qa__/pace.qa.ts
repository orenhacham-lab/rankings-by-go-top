/**
 * THE BLOG'S PACE: several articles a language a day.
 *
 *   A) the day's target per language and the breadth-first order;
 *   B) the second article in one invocation, and when it must not start;
 *   C) the blog-only pass: its gate, and that it never walks the pools;
 *   D) the queue floor and batch that follow the target.
 * Mutation controls are run by hand and listed in the pull request.
 */
process.env.NEXT_PUBLIC_SPANISH_SITE_ENABLED = 'true'
process.env.NEXT_PUBLIC_PORTUGUESE_SITE_ENABLED = 'true'
process.env.NEXT_PUBLIC_FRENCH_SITE_ENABLED = 'true'
process.env.NEXT_PUBLIC_ITALIAN_SITE_ENABLED = 'true'
process.env.NEXT_PUBLIC_JAPANESE_SITE_ENABLED = 'true'
process.env.NEXT_PUBLIC_GERMAN_SITE_ENABLED = 'true'
process.env.BLOG_AUTO_PUBLISH_ENABLED = 'true'

import { readFileSync } from 'node:fs'
import { FakeAdmin } from '@/lib/__qa__/_fake-admin'
import { PLAN_TABLE } from '@/lib/blog/auto/store'
import { localesToWrite, runBlogDailyWindow, starvationOrder } from '@/lib/blog/auto/daily-window'
import { BLOG_AUTO_LOCALES, localesForDay } from '@/lib/blog/auto/rotation'
import {
  BLOG_PASS_INTERVAL_MS, BLOG_PASS_KEY, DAILY_TARGET_PER_LANGUAGE, SECOND_ARTICLE_MIN_REMAINING_MS,
  setDailyTargetForTests,
} from '@/lib/blog/auto/pace'
import { claimBlogOnlyPass } from '@/lib/blog/auto/blog-pass'
import { TOPUP_BATCH, TOPUP_FLOOR, type BlogAutoDeps } from '@/lib/blog/auto/runner'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { ValidatedArticle } from '@/lib/content/gemini-article'

type Admin = ReturnType<typeof createAdminClient>
let passed = 0
let failed = 0
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) passed++
  else { failed++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)) }
}
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const DAY = '2026-12-05'
const IN_WINDOW = Date.parse(`${DAY}T09:30:00Z`)
const article = (locale: string, at: string) => ({ locale, is_published: true, published_at: at, slug: `old-${locale}-${at}`, title: 'x', author: 'a' })
const rows = (n: number, locale: string) => Array.from({ length: n }, (_, i) => ({
  id: `${locale}-${i}`, locale, topic: `topic ${locale} ${i}`, primary_keyword: `keyword ${locale} ${i}`,
  secondary_keywords: [], monthly_searches: 900 - i, status: 'planned', attempts: 0,
  last_error: null, locked_at: null, article_id: null, article_slug: null,
}))

async function main() {
  // ---------------- A) target and order ----------------
  check('A0: the shipped pace is at least two a day', DAILY_TARGET_PER_LANGUAGE >= 2, DAILY_TARGET_PER_LANGUAGE)
  setDailyTargetForTests(2)
  {
    const done1 = new FakeAdmin({ [PLAN_TABLE]: [], articles: [article('he', `${DAY}T04:10:00Z`)] })
    const r1 = await localesToWrite(done1 as unknown as Admin, IN_WINDOW)
    check('A1: with a target of two, a language that published once is still owed one', r1.locales.includes('he'), r1.locales)
    const done2 = new FakeAdmin({ [PLAN_TABLE]: [], articles: [article('he', `${DAY}T04:10:00Z`), article('he', `${DAY}T05:10:00Z`)] })
    const r2 = await localesToWrite(done2 as unknown as Admin, IN_WINDOW)
    check('A2: and one that published twice is not', !r2.locales.includes('he'), r2.locales)
    check('A3: breadth first: the language with none yet leads the one with one, however hungry the second is',
      r1.locales[0] !== 'he' && r1.locales.indexOf('he') === r1.locales.length - 1, r1.locales)
  }
  {
    const order = starvationOrder(['he', 'en', 'es'], { he: '2026-12-04T01:00:00Z', en: '2026-12-05T01:00:00Z', es: '2026-12-05T02:00:00Z' }, {}, { he: 1 })
    check('A4: starvationOrder puts the language with fewer today first, before hunger', order[0] === 'en' && order[2] === 'he', order)
    const same = starvationOrder(['he', 'en'], { he: '2026-12-05T02:00:00Z', en: '2026-12-05T01:00:00Z' })
    check('A5: with no counts the order is the old one (hunger)', same[0] === 'en', same)
  }

  // ---------------- B) the second article ----------------
  const mkDeps = (made: string[]): BlogAutoDeps => ({
    generate: async (brief) => {
      const slug = `pace-${brief.language}-${made.length}`
      made.push(slug)
      const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ')
      return {
        article: { title: `Pace ${slug}`, slug, metaTitle: 'Pace test title', metaDescription: 'A description long enough to be a description for this pace test article', excerpt: 'x', contentHtml: '', contentMarkdown: '', faq: [], imagePrompt: 'desk', warnings: [] },
        safeHtml: `<h2>Guide</h2><p>${words}. Go Top SEO helps.</p><ul><li>a</li></ul>`,
        slug, usage: null,
        audit: { score: 90, blockers: [], warnings: [], passes: [], counts: {} } as unknown as ValidatedArticle['audit'],
        model: 'test',
      } as ValidatedArticle
    },
    cover: async () => ({ ok: true, url: 'https://x.supabase.co/storage/v1/object/public/article-images/auto/a.jpg' }),
  })
  const env = { VERCEL_ENV: 'production' } as unknown as NodeJS.ProcessEnv
  const plans = () => [...rows(8, 'he'), ...rows(8, 'en'), ...rows(8, 'es')]
  const quiet = console.warn; const quietLog = console.log
  console.warn = () => undefined; console.log = () => undefined
  try {
    {
      const made: string[] = []
      const admin = new FakeAdmin({ [PLAN_TABLE]: plans(), articles: [] })
      await runBlogDailyWindow(admin as unknown as Admin, { env, now: IN_WINDOW, deadlineAt: Date.now() + SECOND_ARTICLE_MIN_REMAINING_MS + 60_000, deps: mkDeps(made) })
      check('B1: with time to spare one invocation writes more than one article', made.length >= 2, made)
      const langs = (admin.tables.articles as { locale: string }[]).map((a) => a.locale)
      check('B1b: and in different languages (breadth first)', new Set(langs).size === langs.length, langs)
    }
    {
      const made: string[] = []
      const admin = new FakeAdmin({ [PLAN_TABLE]: plans(), articles: [] })
      await runBlogDailyWindow(admin as unknown as Admin, { env, now: IN_WINDOW, deadlineAt: Date.now() + SECOND_ARTICLE_MIN_REMAINING_MS - 20_000, deps: mkDeps(made) })
      check('B2: with less than the margin left the pass ends on the first article', made.length === 1, made)
    }
  } finally {
    console.warn = quiet; console.log = quietLog
  }

  // ---------------- C) the blog-only pass ----------------
  const gateAdmin = (iso = '1970-01-01T00:00:00.000Z') => new FakeAdmin({ cron_pass_gate: [{ key: BLOG_PASS_KEY, last_started_at: iso }] })
  {
    const a = gateAdmin()
    const first = await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: IN_WINDOW })
    const soon = await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: IN_WINDOW + 5 * 60_000 })
    const next = await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: IN_WINDOW + 15 * 60_000 })
    check('C1: a blog pass is granted, a second caller minutes later is refused, the next quarter hour is granted', first && !soon && next, { first, soon, next })
  }
  {
    const quarter = [0, 15, 30, 45, 60].map((m) => IN_WINDOW + m * 60_000)
    const a = gateAdmin()
    const grants: boolean[] = []
    for (const t of quarter) grants.push(await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: t }))
    check('C2: a quarter-hour caller gets a blog pass every time (4 an hour, not 1)', grants.every(Boolean), grants)
    check('C2b: the interval is shorter than a quarter hour and longer than a minute', BLOG_PASS_INTERVAL_MS < 15 * 60_000 && BLOG_PASS_INTERVAL_MS > 60_000)
  }
  {
    const a = gateAdmin()
    const outside = await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: Date.parse(`${DAY}T20:30:00Z`) })
    const preview = await claimBlogOnlyPass(a as unknown as Admin, { env: { VERCEL_ENV: 'preview' } as unknown as NodeJS.ProcessEnv, nowMs: IN_WINDOW })
    process.env.BLOG_AUTO_PUBLISH_ENABLED = 'false'
    const off = await claimBlogOnlyPass(a as unknown as Admin, { env, nowMs: IN_WINDOW })
    process.env.BLOG_AUTO_PUBLISH_ENABLED = 'true'
    const row = a.tables.cron_pass_gate[0] as { last_started_at: string }
    check('C3: outside the window, in a preview, or switched off: no pass and no database write', !outside && !preview && !off && row.last_started_at.startsWith('1970'), { outside, preview, off, row })
  }
  {
    const route = strip(readFileSync('app/api/content/automation/cron/route.ts', 'utf8'))
    const refusedAt = route.indexOf('!claim.granted')
    const blogAt = route.indexOf('claimBlogOnlyPass(', refusedAt)
    const returnAt = route.indexOf('return Response.json', blogAt)
    const walkAt = route.indexOf('runAutomation(createAdminClient()')
    check('C4: the route asks for a blog-only pass inside the refused branch, before it returns', refusedAt > 0 && blogAt > refusedAt && returnAt > blogAt && returnAt < walkAt, { refusedAt, blogAt, returnAt, walkAt })
    const between = route.slice(refusedAt, returnAt)
    check('C5: a refused call never walks the pools or sends emails', !/runAutomation|runIsolated|runMapUpkeep|startIsolatedSeedResume|startIsolatedTopUp/.test(between), between.slice(0, 200))
    check('C6: and answers without the word that belongs to the full pass', !/accepted/.test(between))
  }

  // ---------------- D) the queue follows the target ----------------
  setDailyTargetForTests(null)
  check('D1: the queue floor holds at least four days of writing', TOPUP_FLOOR >= 4 * DAILY_TARGET_PER_LANGUAGE && TOPUP_FLOOR >= 7, TOPUP_FLOOR)
  check('D2: and one research run adds at least six days', TOPUP_BATCH >= 6 * DAILY_TARGET_PER_LANGUAGE && TOPUP_BATCH >= 8, TOPUP_BATCH)
  check('D3: all eleven languages are on the day\'s list', BLOG_AUTO_LOCALES.length === 11 && localesForDay().length >= 6)

  console.log(`${passed} passed, ${failed} failed`)
  if (failed > 0) process.exit(1)
}
main()
export {}
