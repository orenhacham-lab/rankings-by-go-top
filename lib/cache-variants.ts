/**
 * A CDN COPY OF ANONYMOUS PUBLIC PAGES, ONE PER COUNTRY.
 *
 * Why: billed Active CPU is dominated by the NUMBER of function invocations,
 * not by what the code does in each (measured 21.12.2026: about 8-10 ms of
 * process CPU per page against 25-135 ms billed). Only fewer invocations help.
 *
 * HOW THE KEY IS KEPT PER COUNTRY: the response says `Vary: x-vercel-ip-country`,
 * which Vercel's CDN honours (docs: caching/cdn-cache, "Vary: X-Vercel-IP-Country"),
 * so every country has its own entry. The page itself still renders from that very
 * header, so an entry always matches its key. This replaces the first attempt
 * (a rewrite in proxy.ts carrying `?__cv=`), which a preview deployment showed
 * Vercel ignores: x-vercel-cache MISS, cache-control private (see also the
 * 24.11 note: a header set by the proxy on a rewrite never reaches the CDN).
 *
 * WHERE THE HEADERS COME FROM: next.config.ts `headers()`, the one place that
 * has been seen to produce a CDN HIT. Rules are exact paths, only for a visitor
 * from a listed country, and only when no Supabase session cookie is present.
 *
 * Legal ruling: /mnt/project-files/legal/cache-by-country-class-ruling-2026-12-21.md
 * Design: /mnt/project-files/infra/cache-design.md
 *
 * OFF BY DEFAULT: an empty rollout yields no rule, so every response is
 * byte-for-byte what it is today.
 */

// NO `@/` imports: next.config.ts loads this file before path aliases exist.

export const VARIANT_COUNTRY_HEADER = 'x-vercel-ip-country, cookie'
export const VARIANT_CDN_HEADER = 'Vercel-CDN-Cache-Control'
/** One hour fresh. A deploy replaces the CDN cache, which is how a change to a country list takes effect (ruling, condition 7). */
export const VARIANT_CDN_CACHE = 's-maxage=3600, stale-while-revalidate=86400'
/**
 * Next's own Vary list, kept, plus the country AND the cookie header. The cookie
 * is in the key so a signed-in reader (or anyone with ANY cookie) never receives a
 * copy made for a cookie-less visitor: a preview showed that without it the CDN
 * handed the anonymous copy to a request carrying a session cookie. Cost: only
 * cookie-less requests share an entry, which is what crawlers and first visits are.
 */
export const VARIANT_VARY = 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, x-vercel-ip-country, cookie'

/**
 * STAGE 1: exact paths of anonymous English articles. Widening is a code change
 * Oren merges after the canary has been measured. Empty switches the feature off.
 */
export const VARIANT_ROLLOUT_PATHS: readonly string[] = ['/en/articles/heading-structure-for-seo-how-to-use-h1-h2-and-h3-headings']

/**
 * STAGE 1: only these countries are served from the cache. Israel and the US are
 * both outside the GDPR territory; the QA asserts it, so adding a territory
 * country here fails the build's checks. A territory visitor stays dynamic until
 * their entry has been proven on the CDN.
 */
export const VARIANT_COUNTRIES: readonly string[] = ['IL', 'US']

/** Cookies that make a request a session. The Supabase project ref is the first label of its URL. */
export function sessionCookieNames(supabaseUrl: string | undefined): string[] {
  const ref = (supabaseUrl ?? '').replace(/^https?:\/\//, '').split('.')[0]
  if (!/^[a-z0-9]{20}$/.test(ref)) return [] // a Supabase project ref is 20 lowercase letters or digits
  const base = `sb-${ref}-auth-token`
  return [base, `${base}.0`, `${base}.1`, `${base}.2`, `${base}-code-verifier`]
}

export interface HeaderRule {
  source: string
  has: { type: 'header'; key: string; value: string }[]
  missing: { type: 'cookie'; key: string }[]
  headers: { key: string; value: string }[]
}

/** The next.config `headers()` entries for the current rollout. */
export function countryCacheRules(
  paths: readonly string[] = VARIANT_ROLLOUT_PATHS,
  countries: readonly string[] = VARIANT_COUNTRIES,
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): HeaderRule[] {
  if (paths.length === 0 || countries.length === 0) return []
  const cookies = sessionCookieNames(supabaseUrl)
  // No cookie names means the session cannot be recognised: serve nothing from the cache.
  if (cookies.length === 0) return []
  return paths.map((source) => ({
    source,
    has: [{ type: 'header', key: VARIANT_COUNTRY_HEADER, value: `(${countries.join('|')})` }],
    missing: cookies.map((key) => ({ type: 'cookie' as const, key })),
    headers: [
      { key: VARIANT_CDN_HEADER, value: VARIANT_CDN_CACHE },
      { key: 'Vary', value: VARIANT_VARY },
    ],
  }))
}

/** Names of the cookies in a Cookie header. Values are never looked at. */
export function cookieNamesOf(cookieHeader: string | null | undefined): string[] {
  if (!cookieHeader) return []
  return cookieHeader.split(';').map((p) => p.split('=')[0].trim()).filter(Boolean)
}

/** Any Supabase session cookie, whatever the project ref. */
export function isSessionCookieName(name: string): boolean {
  return /^sb-[a-z0-9]+-auth-token/.test(name)
}
