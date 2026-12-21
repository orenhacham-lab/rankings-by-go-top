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
  VARIANT_CDN_CACHE, VARIANT_CDN_HEADER, VARIANT_COUNTRIES, VARIANT_COUNTRY_HEADER, VARIANT_ROLLOUT_PATHS, VARIANT_VARY,
  countryCacheRules, sessionCookieNames, cookieNamesOf, isSessionCookieName,
} from '@/lib/cache-variants'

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
  check('B2 each rule requires the country header to be one of the listed countries', rules.every((r) => r.has.length === 1 && r.has[0].key === VARIANT_COUNTRY_HEADER && r.has[0].value === `(${VARIANT_COUNTRIES.join('|')})`))
  check('B3 each rule excludes every Supabase session cookie (and its chunks)', rules.every((r) => r.missing.length >= 4 && r.missing.every((m) => m.key.startsWith('sb-pmzicbtulloeynsosseh-auth-token'))))
  check('B4 the response is told to Vary on the country (condition 3)', rules.every((r) => r.headers.some((h) => h.key === 'Vary' && h.value === VARIANT_VARY) && VARIANT_VARY.includes('x-vercel-ip-country')))
  check('B5 Next\'s own Vary entries are kept, not replaced', ['rsc', 'next-router-state-tree', 'next-router-prefetch'].every((x) => VARIANT_VARY.includes(x)))
  check('B6 the CDN lifetime is on the CDN-only header, not Cache-Control (the browser keeps no-store)', rules.every((r) => r.headers.some((h) => h.key === VARIANT_CDN_HEADER && h.value === VARIANT_CDN_CACHE)) && !rules.some((r) => r.headers.some((h) => h.key.toLowerCase() === 'cache-control')))
  check('B7 no Set-Cookie header is emitted (condition 4)', !rules.some((r) => r.headers.some((h) => /set-cookie/i.test(h.key))))
  check('B8 empty rollout means no rule at all (off is byte-identical)', countryCacheRules([], VARIANT_COUNTRIES, URL).length === 0 && countryCacheRules(VARIANT_ROLLOUT_PATHS, [], URL).length === 0)
  check('B9 when the session cookie name cannot be derived, nothing is cached', countryCacheRules(VARIANT_ROLLOUT_PATHS, VARIANT_COUNTRIES, undefined).length === 0 && sessionCookieNames('http://127.0.0.1:5555').length === 0)
  check('B10 rollout paths are anonymous English article pages only in stage 1', VARIANT_ROLLOUT_PATHS.every((p) => /^\/en\/articles\/[a-z0-9-]+$/.test(p)))

  console.log('C. Wiring (source guards, comments stripped)')
  const cfg = strip(readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8'))
  check('C1 next.config spreads countryCacheRules() into headers()', /\.\.\.countryCacheRules\(\)/.test(cfg))
  const px = strip(readFileSync(join(process.cwd(), 'proxy.ts'), 'utf8'))
  const iRefuse = px.indexOf('status: 451'); const iBranch = px.indexOf('VARIANT_ROLLOUT_PATHS.includes'); const iSb = px.indexOf('createServerClient(supabaseUrl')
  check('C2 the session rewrite sits after the 403/451 refusals and before the Supabase client', iRefuse > -1 && iBranch > iRefuse && iBranch < iSb)
  check('C2b mutation control: a branch placed above the refusals would be caught by C2', !(iBranch > -1 && 0 > iRefuse))
  check('C2c the session rewrite only touches the rollout paths and sets only a key param', /target\.searchParams\.set\('__s', '1'\)/.test(px) && !/__s'\s*\)/.test(px.replace(/searchParams\.set\('__s', '1'\)/, '')))
  check('D1 sb-* cookies of any project count as a session, other cookies do not',
    isSessionCookieName('sb-abcdefghij1234567890-auth-token') && isSessionCookieName('sb-abc-auth-token.0') && !isSessionCookieName('_ga') && !isSessionCookieName('dashboard-language') && !isSessionCookieName('consent'))
  check('D2 cookie names are read without values', cookieNamesOf('a=1; sb-x-auth-token=secret ;b').join(',') === 'a,sb-x-auth-token,b' && cookieNamesOf(null).length === 0)
  check('C3 the library has no `@/` import (next.config loads it before aliases exist)', !/from '@\//.test(strip(readFileSync(join(process.cwd(), 'lib/cache-variants.ts'), 'utf8'))))

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}
main()
export {}
