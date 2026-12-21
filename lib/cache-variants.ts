/**
 * A CDN-CACHEABLE COPY OF ANONYMOUS PUBLIC PAGES, ONE PER COUNTRY CLASS.
 *
 * Why: billed Active CPU is dominated by the NUMBER of function invocations,
 * not by what the code does in each (measured 21.12.2026: about 8-10 ms of
 * process CPU per page against 25-135 ms billed). Only fewer invocations help.
 *
 * What the root layout decides per visitor from the country header and nothing
 * else (anonymous, language fixed by the URL): the billing market, whether the
 * measurement tags are rendered at all (GDPR territory) and whether the sales
 * beacon is suppressed. A page therefore has exactly one rendering per
 * (market, gdprTerritory, beaconSuppressed) tuple. The variant id below is that
 * tuple, computed by the SAME three functions the layout calls, never by a copy
 * of their lists (legal ruling 21.12, condition 1).
 *
 * Legal ruling: /mnt/project-files/legal/cache-by-country-class-ruling-2026-12-21.md
 * Design: /mnt/project-files/infra/cache-design.md
 *
 * HOW A VISITOR NEVER GETS ANOTHER CLASS'S COPY: an eligible request is
 * REWRITTEN to carry `?__cv=<variant>`, so the CDN key differs per class. The
 * page does not read `__cv`; it still renders from the real country header, so a
 * copy stored under a key always matches that key. A request that arrives
 * already carrying a query string is never eligible, so a person cannot choose a
 * key. Whether Vercel's CDN keys on the rewritten URL is MEASURED on the canary
 * (x-vercel-cache), not assumed.
 *
 * OFF BY DEFAULT: with an empty rollout the proxy behaves byte-for-byte as before.
 */

import { marketForCountry, normalizeCountry } from '@/lib/billing/market'
import { inGdprTerritory } from '@/lib/compliance/gdpr-territory'
import { beaconSuppressedForCountry } from '@/lib/consent/eprivacy-territory'

export const VARIANT_PARAM = '__cv'
export const VARIANT_CDN_HEADER = 'Vercel-CDN-Cache-Control'
/** One hour fresh. A deploy replaces the CDN cache, which is how a change to a country list takes effect (ruling, condition 7). */
export const VARIANT_CDN_CACHE = 's-maxage=3600, stale-while-revalidate=86400'

/** The header Vercel sets from the connection. Same one the layout reads. */
export const VARIANT_COUNTRY_HEADER = 'x-vercel-ip-country'

/**
 * STAGE 1: exactly one real article, and only the classes outside the GDPR
 * territory. Widening is a code change that Oren merges after the canary has
 * been measured. An empty list switches the feature off.
 */
export const VARIANT_ROLLOUT_PATHS: readonly string[] = ['/en/articles/heading-structure-for-seo-how-to-use-h1-h2-and-h3-headings']

/** Stage 1 serves only visitors for whom no tag is withheld. A territory visitor stays dynamic until their copy is proven on the CDN. */
export const VARIANT_ALLOW_GDPR_TERRITORY = false

export interface VariantRequest {
  method: string
  pathname: string
  search: string
  /** The locale the proxy resolved from the URL itself (null when it did not). */
  explicitLocale: string | null
  /** Request headers by lower-case name. */
  header(name: string): string | null
  /** Names of the cookies on the request. */
  cookieNames: readonly string[]
}

/** The class id for a country, from the layout's own three decisions. */
export function variantIdForCountry(country: string | null | undefined): string {
  const c = normalizeCountry(country)
  return `${marketForCountry(c)}.${inGdprTerritory(c) ? 1 : 0}.${beaconSuppressedForCountry(c) ? 1 : 0}`
}

/** Cookies that change what a request renders. sb-* is a session; the language cookie matters only when the URL does not fix the language. */
function hasRenderingCookie(names: readonly string[]): boolean {
  return names.some((n) => n.startsWith('sb-') || n === 'dashboard-language')
}

/**
 * The variant id for this request, or null when it must be answered dynamically
 * exactly as today (ruling: GET only, allowlisted path, no query, no session or
 * language cookie, language fixed by the URL, country header present).
 */
export function variantForRequest(
  input: VariantRequest,
  rollout: readonly string[] = VARIANT_ROLLOUT_PATHS,
  allowTerritory: boolean = VARIANT_ALLOW_GDPR_TERRITORY,
): string | null {
  if (rollout.length === 0 || !rollout.includes(input.pathname)) return null
  if (input.method !== 'GET') return null
  if (input.search) return null
  if (!input.explicitLocale) return null
  if (hasRenderingCookie(input.cookieNames)) return null
  if (input.header('rsc') || input.header('next-router-prefetch') || input.header('next-router-state-tree')) return null
  if (input.header('authorization')) return null
  const country = input.header(VARIANT_COUNTRY_HEADER)
  if (country === null) return null // missing header is never a class (ruling, condition 5)
  const id = variantIdForCountry(country)
  if (!allowTerritory && id.split('.')[1] === '1') return null
  return id
}

/** Names of the cookies in a Cookie header. Values are never looked at. */
export function cookieNamesOf(cookieHeader: string | null | undefined): string[] {
  if (!cookieHeader) return []
  return cookieHeader.split(';').map((p) => p.split('=')[0].trim()).filter(Boolean)
}
