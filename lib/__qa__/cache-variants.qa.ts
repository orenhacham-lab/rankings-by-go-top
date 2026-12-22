/**
 * QA — country-keyed CDN copy (lib/cache-variants.ts, wired in next.config.ts).
 * Legal conditions (21.12.2026 ruling) are numbered in the check names.
 * NOT proved here: that Vercel's CDN keeps a separate entry per country for
 * `Vary: x-vercel-ip-country`. That is measured on a deployment (x-vercel-cache
 * from two countries), not assumed.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { marketForCountry } from '@/lib/billing/market'
import { inGdprTerritory } from '@/lib/compliance/gdpr-territory'
import { beaconSuppressedForCountry } from '@/lib/consent/eprivacy-territory'
import {
  VARIANT_ARTICLE_LOCALES, VARIANT_CDN_CACHE, VARIANT_CDN_HEADER, VARIANT_COUNTRIES, VARIANT_COUNTRY_HEADER, VARIANT_EXCLUDED_QUERY,
  VARIANT_ROLLOUT_PATHS, VARIANT_VARY, articlePaths, countryCacheRules, fetchRolloutPaths, ruleSources, sessionCookieNames,
} from '@/lib/cache-variants'
import { tryToParsePath } from 'next/dist/lib/try-to-parse-path'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log(`  PASS ${name}`) }
  else { failed++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`) }
}
const strip = (s: string) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const URL = 'https://pmzicbtulloeynsosseh.supabase.co'

async function main() {
  console.log('A. Who can be served from the cache')
  const rules = countryCacheRules(VARIANT_ROLLOUT_PATHS, VARIANT_COUNTRIES, URL)
  check('A1 shipped stage 1: every listed country is OUTSIDE the GDPR territory (condition: stage 1 serves no territory visitor)',
    VARIANT_COUNTRIES.length > 0 && VARIANT_COUNTRIES.every((c) => !inGdprTerritory(c)))
  check('A2 and none of them is a suppressed-beacon or unplaceable country', VARIANT_COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c) && !beaconSuppressedForCountry(c)))
  check('A3 the listed countries are real two-letter codes, never XX or T1', VARIANT_COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c) && c !== 'XX'))
  check('A4 mutation control: putting DE on the list is caught by A1', !(['IL', 'US', 'DE'].every((c) => !inGdprTerritory(c))))
  check('A5 IL and US are different markets, so they must not share an entry (they do not: the key carries the country)', marketForCountry('IL') !== marketForCountry('US'))

  console.log('B. The rules next.config emits')
  check('B1 one rule per rollout path, exact paths only (no wildcard)', rules.length === VARIANT_ROLLOUT_PATHS.length && rules.every((r) => !/[*:()]/.test(r.source)))
  check('B1b the fallback canary is a single exact path, so a failed list read never widens anything', VARIANT_ROLLOUT_PATHS.length === 1)
  check('B2 each rule requires the country header to be one of the listed countries', rules.every((r) => r.has.length === 1 && r.has[0].key === VARIANT_COUNTRY_HEADER && r.has[0].value === `(${VARIANT_COUNTRIES.join('|')})`))
  check('B3 each rule excludes every Supabase session cookie (and its chunks)', rules.every((r) => r.missing.filter((m) => m.type === 'cookie').length === 5 && r.missing.filter((m) => m.type === 'cookie').every((m) => m.key.startsWith('sb-pmzicbtulloeynsosseh-auth-token'))))
  check('B3b the language query parameter and attribution parameters are excluded (condition 4: ?lang= makes the proxy Set-Cookie)',
    rules.every((r) => ['lang', 'ref', 'utm_source', 'gclid', 'fbclid'].every((k) => r.missing.some((m) => m.type === 'query' && m.key === k))))
  check('B4 the response is told to Vary on the country (condition 3)', rules.every((r) => r.headers.some((h) => h.key === 'Vary' && h.value === VARIANT_VARY) && VARIANT_VARY.includes('x-vercel-ip-country')))
  check('B5 Next\'s own Vary entries are kept, not replaced', ['rsc', 'next-router-state-tree', 'next-router-prefetch'].every((x) => VARIANT_VARY.includes(x)))
  check('B6 the CDN lifetime is on the CDN-only header, not Cache-Control (the browser keeps no-store)', rules.every((r) => r.headers.some((h) => h.key === VARIANT_CDN_HEADER && h.value === VARIANT_CDN_CACHE)) && !rules.some((r) => r.headers.some((h) => h.key.toLowerCase() === 'cache-control')))
  check('B7 no Set-Cookie header is emitted (condition 4)', !rules.some((r) => r.headers.some((h) => /set-cookie/i.test(h.key))))
  check('B8 empty rollout means no rule at all (off is byte-identical)', countryCacheRules([], VARIANT_COUNTRIES, URL).length === 0 && countryCacheRules(VARIANT_ROLLOUT_PATHS, [], URL).length === 0)
  check('B9 when the session cookie name cannot be derived, nothing is cached', countryCacheRules(VARIANT_ROLLOUT_PATHS, VARIANT_COUNTRIES, undefined).length === 0 && sessionCookieNames('http://127.0.0.1:5555').length === 0)
  check('B10 rollout paths are anonymous English article pages only in stage 1', VARIANT_ROLLOUT_PATHS.every((p) => /^\/en\/articles\/[a-z0-9-]+$/.test(p)))

  console.log('D. Stage 2: published articles read at build time')
  const rows = [
    ...Array.from({ length: 120 }, (_, i) => ({ locale: 'en', slug: `a-fairly-long-article-slug-for-testing-number-${i}-about-seo-headings` })),
    { locale: 'de', slug: 'ein-artikel' }, { locale: 'pt-BR', slug: 'um-artigo' },
    { locale: 'he', slug: 'hebrew-locale-has-no-prefix' },       // he excluded
    { locale: 'en', slug: 'Has-Capitals' }, { locale: 'en', slug: 'ünïcode' }, { locale: 'en', slug: 'a/b' },
    { locale: 'en', slug: '../x' }, { locale: 'en', slug: 'a|b' }, { locale: 'en', slug: '' },
    { locale: 'xx', slug: 'unknown-locale' }, { locale: 'en' } as never, null as never,
  ]
  const paths = articlePaths(rows)
  check('D1 only well-formed slugs of the listed languages become paths', paths.length === 122 && paths.every((p) => /^\/(en|de|pt-BR)\/articles\/[a-z0-9][a-z0-9-]*$/.test(p)), String(paths.length))
  check('D2 Hebrew (no language in its URL) is never part of stage 2', !VARIANT_ARTICLE_LOCALES.includes('he') && !paths.some((p) => p.includes('hebrew-locale')))
  check('D3 unsafe slugs (capitals, unicode, slashes, regex characters, empty) are dropped', !paths.some((p) => /Has-Capitals|nic|a\/b|\.\.|a\|b/.test(p)))
  const sources = ruleSources(paths)
  check('D4 many slugs are grouped into a few rules per language', sources.length < 12 && sources.length >= 3, String(sources.length))
  const compiled = sources.map((src) => tryToParsePath(src))
  check('D5 every built regex stays under the 4096 characters Next allows', compiled.every((r) => !r.error && (r.regexStr?.length ?? 99999) < 4096), String(Math.max(...compiled.map((r) => r.regexStr?.length ?? 0))))
  const matchers = compiled.map((c) => { const re = new RegExp(c.regexStr as string, 'i'); return (p: string) => re.test(p) })
  const hit = (p: string) => matchers.some((m) => m(p))
  check('D6 every listed path matches exactly one of the rules', paths.every((p) => matchers.filter((m) => m(p)).length === 1))
  check('D7 an unlisted slug, a sub-path, a prefix and another language do not match',
    !hit('/en/articles/not-published-yet') && !hit(`${paths[0]}/extra`) && !hit('/en/articles/a-fairly') && !hit('/es/articles/ein-artikel') && !hit('/en/articles') && !hit('/articles/anything'))
  const ok = (body: unknown, status = 200): typeof fetch => (async () => ({ ok: status === 200, status, json: async () => body })) as never
  check('D8 a good response yields the paths', (await fetchRolloutPaths(URL, 'k', ok([{ locale: 'en', slug: 'x-1' }]))).join() === '/en/articles/x-1')
  check('D9 every failure mode yields [] (the fallback then applies)',
    (await fetchRolloutPaths(URL, 'k', ok([], 500))).length === 0
    && (await fetchRolloutPaths(URL, 'k', ok({ not: 'array' }))).length === 0
    && (await fetchRolloutPaths(URL, 'k', (async () => { throw new Error('boom') }) as never)).length === 0
    && (await fetchRolloutPaths(undefined, 'k', ok([{ locale: 'en', slug: 'x' }]))).length === 0
    && (await fetchRolloutPaths(URL, undefined, ok([{ locale: 'en', slug: 'x' }]))).length === 0
    && (await fetchRolloutPaths(URL, 'k', ok([{ locale: 'en', slug: 'x' }]), [])).length === 0)
  const seen: string[] = []
  await fetchRolloutPaths(URL, 'k', (async (u: string) => { seen.push(String(u)); return { ok: true, json: async () => [] } }) as never)
  check('D10 the read asks for published rows only', /is_published=eq\.true/.test(seen[0] ?? ''))
  const stripped = rules.map((r) => ({ ...r, missing: r.missing.filter((m) => m.type === 'cookie') as { type: string; key: string }[] }))
  check('D11 MUTATION: rules without the query exclusions are caught by the B3b condition', !stripped.every((r) => r.missing.some((m) => m.type === 'query' && m.key === 'lang')))
  check('D13 a rule never has more than 16 `has`/`missing` items (Vercel rejects the deployment with invalid_routes at 17)',
    sources.length > 0 && countryCacheRules(paths, VARIANT_COUNTRIES, URL).every((r) => r.missing.length <= 16 && r.has.length <= 16))
  check('D14 MUTATION: one more excluded parameter would break D13', 5 + VARIANT_EXCLUDED_QUERY.length + 2 > 16 && 5 + VARIANT_EXCLUDED_QUERY.length <= 16)
  check('D12 the exclusion list names lang first', VARIANT_EXCLUDED_QUERY[0] === 'lang')

  console.log('C. Wiring (source guards, comments stripped)')
  const cfg = strip(readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8'))
  check('C1 next.config spreads countryCacheRules() into headers()', /\.\.\.countryCacheRules\(await rolloutPaths\(\)\)/.test(cfg))
  check('C2 the proxy is untouched by this feature (403 and 451 refusals stay first)', !/cache-variants|VARIANT_/.test(strip(readFileSync(join(process.cwd(), 'proxy.ts'), 'utf8'))))
  check('C3 the library has no `@/` import (next.config loads it before aliases exist)', !/from '@\//.test(strip(readFileSync(join(process.cwd(), 'lib/cache-variants.ts'), 'utf8'))))

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}
main()
export {}
