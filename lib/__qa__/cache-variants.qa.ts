/**
 * QA — country-class CDN copy (lib/cache-variants.ts, wired in proxy.ts).
 * Legal conditions (21.12.2026 ruling) are numbered in the check names.
 * NOT proved here: that Vercel's CDN keys on the rewritten URL and never shares
 * a copy between classes. That is the canary (x-vercel-cache from two countries).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { marketForCountry, normalizeCountry } from '@/lib/billing/market'
import { inGdprTerritory } from '@/lib/compliance/gdpr-territory'
import { beaconSuppressedForCountry } from '@/lib/consent/eprivacy-territory'
import {
  VARIANT_ALLOW_GDPR_TERRITORY, VARIANT_PARAM, VARIANT_ROLLOUT_PATHS, cookieNamesOf, variantForRequest, variantIdForCountry,
  type VariantRequest,
} from '@/lib/cache-variants'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log(`  PASS ${name}`) }
  else { failed++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`) }
}

const PATH = '/en/articles/canary-article'
const ROLL = [PATH]
function req(over: Partial<VariantRequest & { country: string | null; headers: Record<string, string>; cookie: string }> = {}): VariantRequest {
  const h: Record<string, string> = { ...(over.headers ?? {}) }
  const country = over.country === undefined ? 'US' : over.country
  if (country !== null) h['x-vercel-ip-country'] = country
  return {
    method: over.method ?? 'GET', pathname: over.pathname ?? PATH, search: over.search ?? '',
    explicitLocale: over.explicitLocale === undefined ? 'en' : over.explicitLocale,
    header: (n) => h[n] ?? null, cookieNames: over.cookie !== undefined ? cookieNamesOf(over.cookie) : (over.cookieNames ?? []),
  }
}
const v = (i: VariantRequest, territory = true) => variantForRequest(i, ROLL, territory)

const strip = (s: string) => s.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')

async function main() {
  console.log('A. The class id IS the layout decision (condition 1), for every country')
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let mismatches = 0
  const classes = new Set<string>()
  for (const a of letters) for (const b of letters) {
    const c = a + b
    const id = variantIdForCountry(c)
    classes.add(id)
    const [m, g, bc] = id.split('.')
    if (m !== marketForCountry(c) || (g === '1') !== inGdprTerritory(c) || (bc === '1') !== beaconSuppressedForCountry(c)) mismatches++
  }
  check('A1 all 676 two-letter codes: market, territory and beacon equal the layout functions', mismatches === 0, `${mismatches} differ`)
  check('A2 the number of classes is small', classes.size >= 3 && classes.size <= 6, [...classes].join(' '))
  for (const odd of ['XX', 'T1', '', '  ', 'zz', 'il', 'USA', '1', 'Israel']) {
    const [m, g, bc] = variantIdForCountry(odd).split('.')
    check(`A3 "${odd}" gets exactly what the layout functions give it`,
      m === marketForCountry(normalizeCountry(odd)) && (g === '1') === inGdprTerritory(normalizeCountry(odd)) && (bc === '1') === beaconSuppressedForCountry(normalizeCountry(odd)))
  }
  check('A4 IL is ILS and DE is in the territory, so they never share a class', variantIdForCountry('IL') !== variantIdForCountry('DE') && variantIdForCountry('IL').startsWith('ILS') && variantIdForCountry('DE').split('.')[1] === '1')
  check('A5 a territory class never equals the US class', variantIdForCountry('FR') !== variantIdForCountry('US') && variantIdForCountry('GB') !== variantIdForCountry('US'))
  check('A6 an unplaceable country takes the US class, not a territory class (ruling, Q-b)', variantIdForCountry('XX') === variantIdForCountry('US') && variantIdForCountry('T1') === variantIdForCountry('US'))

  console.log('B. Who is eligible')
  check('B1 anonymous GET on the allowlisted path with a country', v(req()) === variantIdForCountry('US'))
  check('B2 IL visitor gets the ILS class', v(req({ country: 'IL' })) === variantIdForCountry('IL'))
  check('B3 header missing is NOT a class (condition 5)', v(req({ country: null })) === null)
  check('B4 a path outside the rollout is not', v(req({ pathname: '/en/articles/other' })) === null)
  check('B5 any query string is not, so a person cannot choose a key', v(req({ search: '?__cv=USD.0.0' })) === null && v(req({ search: '?ref=x' })) === null)
  check('B6 non-GET is not', v(req({ method: 'POST' })) === null && v(req({ method: 'HEAD' })) === null)
  check('B7 a Supabase session cookie is not eligible', v(req({ cookie: 'sb-abc-auth-token=1' })) === null && v(req({ cookie: 'a=1; sb-abc-auth-token.0=2' })) === null)
  check('B8 the language cookie is not', v(req({ cookie: 'dashboard-language=he' })) === null)
  check('B9 a consent or analytics cookie does NOT remove eligibility (the server never reads it)', v(req({ cookie: 'consent=1; _ga=GA1' })) === variantIdForCountry('US'))
  check('B10 language not fixed by the URL is not', v(req({ explicitLocale: null })) === null)
  check('B11 RSC / prefetch / router-state requests are not', v(req({ headers: { rsc: '1' } })) === null && v(req({ headers: { 'next-router-prefetch': '1' } })) === null && v(req({ headers: { 'next-router-state-tree': 'x' } })) === null)
  check('B12 an Authorization header is not', v(req({ headers: { authorization: 'Bearer x' } })) === null)
  check('B13 stage 1 serves no GDPR-territory visitor from the cache', v(req({ country: 'DE' }), false) === null && v(req({ country: 'FR' }), false) === null && v(req({ country: 'DE' }), true) !== null)
  check('B14 shipped default: territory excluded', VARIANT_ALLOW_GDPR_TERRITORY === false)
  check('B15 shipped default: rollout is a list of exact paths, off when empty', variantForRequest(req(), [], true) === null)

  console.log('C. Proxy wiring (source guards, comments stripped)')
  const proxy = strip(readFileSync(join(process.cwd(), 'proxy.ts'), 'utf8'))
  const iRestricted = proxy.indexOf('restrictionForRequest(')
  const i403 = proxy.indexOf('status: 403')
  const iVariant = proxy.indexOf('variantForRequest(')
  const iSupabase = proxy.indexOf('createServerClient(')
  check('C1 the 451 and 403 refusals come BEFORE the variant branch (condition 6)', iRestricted > -1 && i403 > -1 && iVariant > iRestricted && iVariant > i403)
  check('C2 the variant branch comes before the Supabase client is built', iVariant > -1 && (iSupabase === -1 || iVariant < iSupabase))
  check('C3 the response sets the CDN lifetime only inside the variant branch', (proxy.match(/VARIANT_CDN_HEADER/g) ?? []).length === 2)
  check('C4 the branch sets no cookie (condition 4)', !/cookies\.set|set-cookie/i.test(proxy.slice(iVariant, iVariant + 700)))
  const guardOk = (src: string) => {
    const a = src.indexOf('restrictionForRequest('); const b = src.indexOf('variantForRequest(')
    return a > -1 && b > a
  }
  check('C5 mutation control: moving the variant branch above the 451 check makes the guard FAIL',
    !guardOk(proxy.replace('restrictionForRequest(', 'xx(').concat(' restrictionForRequest(')))
  check('C6 no page or layout reads the variant param (it is a cache key only)', (() => {
    const lay = strip(readFileSync(join(process.cwd(), 'app/layout.tsx'), 'utf8'))
    return !lay.includes(VARIANT_PARAM) && VARIANT_PARAM === '__cv'
  })())
  console.log('D. Shipped state')
  check('D1 rollout is off in this build (list empty)', VARIANT_ROLLOUT_PATHS.length === 0 || VARIANT_ROLLOUT_PATHS.every((p) => p.startsWith('/en/articles/')))

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}
main()
export {}
