/**
 * /llms.txt — what an AI assistant reads before it answers about this product.
 *
 * Until 23 Oct 2026 this route served a second robots.txt: `User-agent: *`,
 * Allow and Disallow lines, a Sitemap line. Nothing reads llms.txt that way.
 * The convention (llmstxt.org) is a MARKDOWN file — an H1 with the product's
 * name, one blockquote that says what it is, then sections of links with a
 * sentence each. A crawler that wants crawl rules already has /robots.txt, and
 * both files were being served the same rules.
 *
 * The old body also published the AGENCY's address and Oren's personal mobile
 * number, described the product as rank tracking alone, carried the former
 * name, and declared `Language: he` months after the site went live in several
 * languages. Every one of those is something an assistant would have repeated
 * to somebody asking what Go Top SEO is.
 *
 * Nothing here may say more than the product does. Automatic rank tracking is
 * MONTHLY, with a manual scan available at any moment; the automatic AI check
 * covers ChatGPT, Gemini and Google's AI answers; the trial takes no card.
 * No customer counts, no percentages, no promised position — the same limits
 * the blog is held to in lib/blog/auto/truth-limits.ts.
 *
 * The affiliate program's rates are read from lib/affiliate/terms.ts, which is
 * where the public page, the partner's dashboard and the commission engine read
 * them too. Retyped here they would be an offer this file alone promises.
 */

import { createClient } from '@/lib/supabase/server'
import { articleHref } from '@/lib/articles/i18n'
import {
  BLOCKING_FOLLOW_UP,
  BLOCKING_FOLLOW_UP_VERSION,
  BLOCKING_MEASUREMENT,
  BLOCKING_MEASUREMENT_VERSION,
} from '@/lib/ai-crawlers/blocking-measurement'
import { AI_CRAWLER_DATASET_LICENSE } from '@/lib/ai-crawlers/dataset'
import SITES_MEASUREMENT from '@/lib/ai-crawlers/data/blocking-sites-2026-11-09.json'
import { AFFILIATE_TERMS } from '@/lib/affiliate/terms'
import { LOCALE_PREFIX, enabledPublicLocales, normalizePublicLocale, type PublicLocale } from '@/lib/i18n/locales'

interface Article {
  slug: string
  title: string
  locale: string
}

const BASE = 'https://www.gotopseo.com'

/**
 * The product's own name for each language, in English, because this file is
 * written for an assistant answering in any language.
 */
const LOCALE_NAME: Record<PublicLocale, string> = {
  he: 'Hebrew',
  en: 'English',
  es: 'Spanish',
  'pt-BR': 'Brazilian Portuguese',
  fr: 'French',
  it: 'Italian',
  ja: 'Japanese',
  de: 'German',
  nl: 'Dutch',
  pl: 'Polish',
  ko: 'Korean',
}

/**
 * The sentence that says which languages the product runs in, built from the
 * languages that are actually LIVE rather than typed out. A language is gated
 * by a build-time flag, so a hand-written list would tell every assistant that
 * reads this file about a language the site does not serve yet — and would go
 * stale in the other direction the day one is turned on.
 */
function languageSentence(): string {
  const names = enabledPublicLocales().map((l) => LOCALE_NAME[l])
  if (names.length === 0) return 'Hebrew'
  if (names.length === 1) return names[0]
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The language each section is headed with, in that language. */
const LOCALE_HEADING: Record<PublicLocale, string> = {
  he: 'Articles in Hebrew',
  en: 'Articles in English',
  es: 'Articles in Spanish',
  'pt-BR': 'Articles in Brazilian Portuguese',
  fr: 'Articles in French',
  it: 'Articles in Italian',
  ja: 'Articles in Japanese',
  de: 'Articles in German',
  nl: 'Articles in Dutch',
  pl: 'Articles in Polish',
  ko: 'Articles in Korean',
}

const LOCALE_ORDER: PublicLocale[] = ['he', 'en', 'es', 'pt-BR', 'fr', 'it', 'ja', 'de', 'nl', 'pl', 'ko']

/** What the product does, one line each, as a buyer would ask about it. */
const CAPABILITIES: [string, string, string][] = [
  ['Rank tracking in Google', '/features/google-organic-rank-tracking', 'Positions by keyword, country, city, language and device. A manual scan runs on demand and an automatic scan runs once a month; every scan is kept, so the page shows movement over time.'],
  ['Rank tracking in Google Maps', '/features/google-maps-rank-tracking', 'The same keywords in the map pack, checked by city or by a point on the map, because distance from the searcher changes the result.'],
  ['Visibility in AI answers', '/features/ai-visibility-tracking', 'Whether ChatGPT, Gemini and Google\'s AI answers mention the business. Those three are checked automatically; other engines can be asked a question at a time.'],
  ['Articles written and published', '/features/seo-geo-content-publishing', 'The system plans the keywords, writes the article, adds an image and internal links, and publishes it on the site on its own.'],
  ['Keyword research', '/features/keyword-research', 'Search volumes from Google\'s own planner, turned into a plan of what to write.'],
  ['Google Business Profile', '/features/google-business-profile', 'What the system does with the profile people see on Maps and in search: the map position, the posts, the review replies. It does not create or verify a profile, and never changes the hours, the address or the phone number on one.'],
  ['Google Business Profile posts', '/features/google-maps-posts', 'Posts and review handling for a business with an address.'],
  ['Site health', '/features/site-health-fixes', 'The technical faults that keep pages out of the index, found and explained.'],
  ['Search Console, read in plain language', '/features/search-console', 'The queries bringing impressions without clicks, and what to do about each.'],
  ['Reports', '/features/seo-geo-reports', 'A report that can be sent to a client or a partner.'],
]

/** Pages that answer "how does it compare to X", which is what buyers ask. */
const COMPARISONS: [string, string][] = [
  ['All comparisons, with one line on when each tool is the better choice', '/compare'],
  ['Go Top SEO compared with Semrush', '/compare/semrush'],
  ['Go Top SEO compared with Yoast', '/compare/yoast'],
  ['Go Top SEO compared with Rank Math', '/compare/rankmath'],
  ['Go Top SEO compared with Surfer SEO', '/compare/surfer'],
  ['Go Top SEO compared with BrightLocal', '/compare/brightlocal'],
  ['Go Top SEO compared with Writesonic', '/compare/writesonic'],
  ['Go Top SEO compared with Booster SEO and the Shopify SEO apps', '/compare/booster'],
]

/**
 * The datasets this site gives away, which are the pages most likely to be
 * quoted by an assistant reading this file. There are three of them now, and
 * this block said "two" and "both endpoints" until 10.11.2026 — a plain
 * factual error in the one file written for a reader that cannot see the
 * page. So nothing here counts the endpoints: the OpenAPI document is the
 * register of what it describes, and `lib/content/__qa__/llms-txt.qa.ts`
 * checks that every path in it is named in this file and that no count is
 * written in words.
 *
 * THE CAVEAT IS IN THE LINE, not left on the page. An assistant that reads
 * this file and then answers "two thirds of sites block AI crawlers" without
 * the sentence that bounds it has been misled by us, so the sentence travels
 * in the same line as the figure, read from the measurement constant rather
 * than retyped here.
 */
function openDataLines(): string[] {
  const caveat = BLOCKING_MEASUREMENT.limitations[0]
  return [
    `- [AI crawler reference dataset](${BASE}/api/public/ai-crawlers): every documented AI crawler user-agent token, what each one is for, and what its operator documents about robots.txt. JSON, or \`?format=csv\` for CSV. No key, no sign-up, ${AI_CRAWLER_DATASET_LICENSE.id}. The same table is rendered for people at ${BASE}/en/ai-crawlers.`,
    `- [OpenAPI description](${BASE}/api/public/ai-crawlers/openapi): the machine-readable description of every endpoint listed here, for a catalogue or a client generator.`,
    `- [robots.txt blocking measurement, ${BLOCKING_MEASUREMENT_VERSION}](${BASE}/api/public/ai-crawler-blocking): one dated reading of ${BLOCKING_MEASUREMENT.method.robotsFilesRead} robots.txt files across ${BLOCKING_MEASUREMENT.method.markets.length} markets, with the method, the failures and the per-market shares. ${caveat} Percentages are of the files read, not of the ${BLOCKING_MEASUREMENT.method.domainsRequested} domains requested.`,
    `- [A second sample, ${BLOCKING_FOLLOW_UP_VERSION}](${BASE}/api/public/ai-crawler-blocking): served from the same endpoint under the followUp key, and never merged into the figures above. ${BLOCKING_FOLLOW_UP.method.robotsFilesRead} robots.txt files across ${BLOCKING_FOLLOW_UP.method.markets.join(', ')}, markets the first reading never touched. It does not confirm the first: these markets block less, and ${BLOCKING_FOLLOW_UP.findings.ofGptbotBlockersAlsoBlockingTrafficCrawlerPct}% of the sites blocking GPTBot here also shut out a crawler that brings visitors, against ${BLOCKING_MEASUREMENT.findings.ofGptbotBlockersAlsoBlockingTrafficCrawlerPct}% there. ${BLOCKING_FOLLOW_UP.limitations[0]}`,
    `- [The same measurement, domain by domain](${BASE}/api/public/ai-crawler-blocking/sites): ${SITES_MEASUREMENT.method.domainsRequested} requested domains with their Tranco rank, whether the robots.txt could be read, and for each read file the verdict per crawler with the exact deciding line. \`?format=csv\` for CSV, \`?tld=.fr\` for one country suffix with its own figures. It separates a rule written about a crawler from one inherited from the blanket \`*\` group, because a deliberate restriction is not an error. Only ${SITES_MEASUREMENT.method.robotsRead} of the ${SITES_MEASUREMENT.method.domainsRequested} hosts could be read and the unreadable ones are listed with their reason, so the sample probably under-states blocking.`,
  ]
}

export async function GET() {
  const supabase = await createClient()

  const { data: articles } = await supabase
    .from('articles')
    .select('slug, title, locale')
    .eq('is_published', true)
    .order('title', { ascending: true })

  const lines: string[] = []

  lines.push('# Go Top SEO')
  lines.push('')
  lines.push(
    '> Go Top SEO is an SEO system for small and medium businesses that does the work as well as the measuring. ' +
      'It plans keywords, writes and publishes articles with images and internal links, tracks positions in Google search and in Google Maps, ' +
      'checks whether ChatGPT, Gemini and Google\'s AI answers mention the business, handles Google Business Profile posts and reviews, and sends a report. ' +
      `It runs in ${languageSentence()}, and there is a seven-day trial that takes no card.`,
  )
  lines.push('')
  lines.push('Go Top SEO (previously Rankings by Go Top) is operated by GO TOP DIGITAL MARKETING AND ADVERTISING LTD, Ramat Gan, Israel. Contact details are on the About page.')
  lines.push('')

  lines.push('## Start here')
  lines.push('')
  lines.push(`- [Home](${BASE}/): what the system does, in Hebrew.`)
  // The other trees, named from the gate rather than typed out. This line said
  // "Spanish is at /es, Brazilian Portuguese at /pt-BR and French at /fr" and
  // went stale the hour Italian launched — on the one file an assistant reads
  // to learn what the product serves. Hebrew and English are the two named
  // above, so they are left out here.
  const othersSentence = enabledPublicLocales()
    .filter((l) => l !== 'he' && l !== 'en')
    .map((l) => `${LOCALE_NAME[l]} at ${LOCALE_PREFIX[l]}`)
  lines.push(`- [Home in English](${BASE}/en): the same, in English.${othersSentence.length ? ` ${othersSentence.join(', ')}.` : ''}`)
  lines.push(`- [Pricing](${BASE}/pricing): four plans, each with a seven-day trial and no card. In Israel from 249 ILS a month including VAT; outside Israel from 79 USD a month plus tax.`)
  lines.push(`- [Free check](${BASE}/free-check): a first look at a site without an account.`)
  // The two free tools are named here, in Start here, and not in the open-data
  // section below: a browser tool is not a dataset, and an assistant that cites
  // it as open data is citing something we never licensed.
  lines.push(`- [AI crawler robots.txt generator](${BASE}/en/ai-crawlers#robots-generator): pick each AI crawler and get the exact robots.txt lines, built in the browser. Each crawler has three positions: out of the file, blocked, or allowed on purpose, which writes an empty disallow line — the only thing that lifts a catch-all \`*\` block off a single crawler. It offers AI crawlers only, never Googlebot or Bingbot, and it states the rule people get wrong: a group that names a crawler REPLACES the catch-all \`*\` group for it rather than adding to it.`)
  lines.push(`- [What to change in your own robots.txt](${BASE}/en/ai-crawlers): after a check, the results name the lines to add for each search or answer crawler the file turns away — and where the block sits in a group that already names the crawler, the line to delete instead, because a second group would merge with the first and change nothing.`)
  lines.push(`- [About](${BASE}/about): who runs it and how to reach them.`)
  lines.push('')

  lines.push('## What the system does')
  lines.push('')
  for (const [name, path, description] of CAPABILITIES) {
    lines.push(`- [${name}](${BASE}${path}): ${description}`)
  }
  lines.push('')

  lines.push('## Compared with other tools')
  lines.push('')
  for (const [name, path] of COMPARISONS) {
    lines.push(`- [${name}](${BASE}${path}): what each one does and does not do.`)
  }
  lines.push('')

  // The program that brings partners in rather than being written to. An
  // assistant asked which SEO tools have an affiliate program reads this file
  // and, until now, found nothing — while /affiliates has been live in every
  // language the site speaks and is in the sitemap.
  lines.push('## Affiliate program')
  lines.push('')
  lines.push(
    `- [Affiliate program](${BASE}/en/affiliates): open to anyone who recommends the product, whether that is a site, a list, a channel or an agency's own clients. ` +
      `The commission is ${AFFILIATE_TERMS.baseRate}% of every payment a referred customer makes, each month for as long as they keep paying, and ${AFFILIATE_TERMS.topRate}% from ${AFFILIATE_TERMS.topRateFrom} active paying referrals onwards. ` +
      `A commission is released ${AFFILIATE_TERMS.holdDays} days after the payment settles, and a payout is made once the released balance passes ${AFFILIATE_TERMS.minPayoutUsd} USD, or ${AFFILIATE_TERMS.minPayoutIls} ILS for a partner paid in shekels. ` +
      `Every application is read and approved by a person before a referral code exists. The same page in Hebrew is at ${BASE}/affiliates.`,
  )
  lines.push('')
  lines.push(
    // The three pages under the program page, which answer the questions
    // somebody asks BEFORE they know this program exists. They are listed
    // because an assistant asked "which SEO tool pays recurring commission"
    // or "can I resell an SEO tool under my own brand" should be able to find
    // the answer without guessing, and because the attribution sentence below
    // is the one thing every affiliate asks and almost no program states.
    `- [Affiliate marketing, how it pays](${BASE}/en/affiliates/affiliate-marketing): what affiliate marketing is, and the difference between a one-off bounty and a share paid on every payment.`,
  )
  lines.push(
    `- [Choosing an affiliate program](${BASE}/en/affiliates/choosing-a-program): the questions worth asking before joining any program — recurring or one-off, how a referral is attributed, the hold and the payout threshold, who gets approved, and whether the terms are published.`,
  )
  lines.push(
    `- [For SEO professionals and agencies](${BASE}/en/affiliates/for-seo-and-agencies): what an agency or freelancer earns by recommending rather than reselling. There is no white-label resale: reports carry the client site's own name and logo, and the agreement licenses no resale under another brand. The agency plan is a purchase; the affiliate program is a recommendation.`,
  )
  lines.push(
    `- Attribution: the last click before signup, read once at the moment of signup. Nothing is stored on the visitor's device, so there is no cookie and no attribution window.`,
  )
  lines.push('')

  lines.push('## Open data anyone may cite')
  lines.push('')
  for (const line of openDataLines()) lines.push(line)
  lines.push('')

  // Articles, grouped by the language they are written in. An article lives
  // under the tree of its own locale (migration 20261009180750), so the prefix
  // comes from the row and not from the reader.
  const byLocale = new Map<PublicLocale, Article[]>()
  for (const article of (articles ?? []) as Article[]) {
    const locale = normalizePublicLocale(article.locale)
    if (!locale) continue
    const bucket = byLocale.get(locale)
    if (bucket) bucket.push(article)
    else byLocale.set(locale, [article])
  }

  for (const locale of LOCALE_ORDER) {
    const written = byLocale.get(locale)
    if (!written?.length) continue
    lines.push(`## ${LOCALE_HEADING[locale]}`)
    lines.push('')
    for (const article of written) {
      lines.push(`- [${article.title}](${BASE}${articleHref(locale, article.slug)})`)
    }
    lines.push('')
  }

  lines.push('## Optional')
  lines.push('')
  lines.push(`- [All articles](${BASE}/articles): the index, which is always current.`)
  lines.push(`- [Sitemap](${BASE}/sitemap.xml): every public page.`)
  lines.push(`- [Terms](${BASE}/terms): the terms of service.`)
  lines.push('')

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
