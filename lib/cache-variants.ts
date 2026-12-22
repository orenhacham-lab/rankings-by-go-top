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
 * SIGNED-IN READERS (measured on a preview and in production, 21.12): the CDN key has
 * no cookie in it, so a request that carries a Supabase session cookie can be handed
 * the cookie-less copy while one is stored. It carries nothing private, because a
 * request WITH a session cookie never stores a copy (the `missing` rule below), and
 * the logged-out chrome (consent notice, contact widgets) is removed in the browser
 * by lib/auth/session-hint.ts. `Vary: cookie` was tried and makes Vercel store nothing.
 *
 * OFF BY DEFAULT: an empty rollout yields no rule, so every response is
 * byte-for-byte what it is today.
 */

// NO `@/` imports: next.config.ts loads this file before path aliases exist.

export const VARIANT_COUNTRY_HEADER = 'x-vercel-ip-country'
export const VARIANT_CDN_HEADER = 'Vercel-CDN-Cache-Control'
/** One hour fresh. A deploy replaces the CDN cache, which is how a change to a country list takes effect (ruling, condition 7). */
export const VARIANT_CDN_CACHE = 's-maxage=3600, stale-while-revalidate=86400'
/** Next's own Vary list, kept, plus the country. A Vary set here would otherwise replace it. */
export const VARIANT_VARY = 'rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, x-vercel-ip-country'

/**
 * Fallback and canary: exact paths cached even when the article list cannot be
 * read at build time. Empty list AND no article rollout switches the feature off.
 */
export const VARIANT_ROLLOUT_PATHS: readonly string[] = ['/en/articles/heading-structure-for-seo-how-to-use-h1-h2-and-h3-headings']

/**
 * STAGE 2: published blog articles of these languages, as they exist when the site
 * is built. The list is read from the database at build time, so a slug that is not
 * published yet (or never was) is never covered: a request for it stays dynamic and
 * cannot leave a "not found" page in the CDN. Hebrew is not here on purpose: its
 * articles live at /articles/<slug> with no language in the URL, so the visitor's
 * language cookie and Accept-Language could still change the page (ruling: a
 * language cookie makes a request ineligible when the language is not in the URL).
 * Empty switches stage 2 off.
 */
export const VARIANT_ARTICLE_LOCALES: readonly string[] = ['en', 'es', 'pt-BR', 'fr', 'it', 'ja', 'de', 'nl', 'pl', 'ko']

/**
 * Query parameters that make a request ineligible. `lang` makes the proxy set the
 * language cookie (a Set-Cookie must never be cached); the rest are the usual
 * attribution parameters (ruling: ineligible). Vercel refuses a route whose `missing`
 * list has more than 16 items (a preview build failed with `invalid_routes` at 17),
 * and 5 of them are the session cookies, so this list holds at most 11.
 */
export const VARIANT_EXCLUDED_QUERY: readonly string[] = [
  'lang', 'ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'gclid', 'fbclid', 'msclkid',
]

const SLUG = /^[a-z0-9][a-z0-9-]*$/
/** The built regex of one `source` may not pass 4096 characters (Next refuses the build); stay far below. */
const MAX_ALTERNATION_CHARS = 2400

export interface ArticleRow { locale: string; slug: string }

/** Cacheable article paths from database rows. Anything unexpected is dropped, never guessed. */
export function articlePaths(rows: readonly ArticleRow[], locales: readonly string[] = VARIANT_ARTICLE_LOCALES): string[] {
  const allowed = new Set(locales)
  const out = new Set<string>()
  for (const r of rows) {
    if (!r || typeof r.locale !== 'string' || typeof r.slug !== 'string') continue
    if (!allowed.has(r.locale) || !SLUG.test(r.slug)) continue
    out.add(`/${r.locale}/articles/${r.slug}`)
  }
  return [...out].sort()
}

/**
 * Published article paths, read once at build time with the public (anon) key under
 * RLS, which is exactly what the page itself uses. ANY problem (no key, timeout,
 * non-200, malformed body) returns [] and the fallback paths apply.
 */
export async function fetchRolloutPaths(
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
  anonKey: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  fetchImpl: typeof fetch = fetch,
  locales: readonly string[] = VARIANT_ARTICLE_LOCALES,
): Promise<string[]> {
  if (locales.length === 0 || !supabaseUrl || !anonKey) return []
  try {
    const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/articles?select=locale,slug&is_published=eq.true&limit=5000`
    const res = await fetchImpl(url, {
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return []
    const rows: unknown = await res.json()
    if (!Array.isArray(rows)) return []
    return articlePaths(rows as ArticleRow[], locales)
  } catch {
    return []
  }
}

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
  missing: ({ type: 'cookie'; key: string } | { type: 'query'; key: string })[]
  headers: { key: string; value: string }[]
}

const ARTICLE_PATH = /^\/([A-Za-z-]+)\/articles\/([a-z0-9][a-z0-9-]*)$/

/** Sources for a list of paths: article paths grouped per language into `:slug(a|b|c)` chunks, anything else exact. */
export function ruleSources(paths: readonly string[]): string[] {
  const exact: string[] = []
  const byLocale = new Map<string, string[]>()
  for (const p of [...new Set(paths)].sort()) {
    const m = ARTICLE_PATH.exec(p)
    if (!m) { exact.push(p); continue }
    byLocale.set(m[1], [...(byLocale.get(m[1]) ?? []), m[2]])
  }
  const sources = [...exact]
  for (const [locale, slugs] of byLocale) {
    let chunk: string[] = []
    let size = 0
    const flush = () => {
      if (chunk.length === 0) return
      // One slug is a plain path; several are an alternation. `:slug(...)` matches the whole segment only.
      sources.push(chunk.length === 1 ? `/${locale}/articles/${chunk[0]}` : `/${locale}/articles/:slug(${chunk.join('|')})`)
      chunk = []; size = 0
    }
    for (const slug of slugs) {
      if (size + slug.length + 1 > MAX_ALTERNATION_CHARS) flush()
      chunk.push(slug); size += slug.length + 1
    }
    flush()
  }
  return sources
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
  return ruleSources(paths).map((source) => ({
    source,
    has: [{ type: 'header' as const, key: VARIANT_COUNTRY_HEADER, value: `(${countries.join('|')})` }],
    missing: [
      ...cookies.map((key) => ({ type: 'cookie' as const, key })),
      ...VARIANT_EXCLUDED_QUERY.map((key) => ({ type: 'query' as const, key })),
    ],
    headers: [
      { key: VARIANT_CDN_HEADER, value: VARIANT_CDN_CACHE },
      { key: 'Vary', value: VARIANT_VARY },
    ],
  }))
}

/** What next.config passes to countryCacheRules: the database list plus the fallback/canary paths. */
export async function rolloutPaths(): Promise<string[]> {
  return [...new Set([...VARIANT_ROLLOUT_PATHS, ...(await fetchRolloutPaths())])]
}
