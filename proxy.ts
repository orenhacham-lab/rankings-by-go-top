import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import type { ServiceRoleClient } from '@/lib/supabase/admin'
import { NextResponse, type NextRequest } from 'next/server'
import { explainAccess, type AccessDiagnostics } from '@/lib/subscription'
import { verifiedUserId } from '@/lib/auth/edge-session'
import {
  LANGUAGE_COOKIE, LANGUAGE_PARAM, LOCALE_HEADER, PATHNAME_HEADER,
  explicitRequestLocale, languageCookieString, localeParamToPersist, sanitizeNextPath,
} from '@/lib/i18n/request-locale'
import { normalizeStoredLocale, type PublicLocale } from '@/lib/i18n/locales'
import {
  isRestrictedPath, logRestrictedAttempt, noticeLocaleForPath,
  restrictionForRequest, sanctionsNotice,
} from '@/lib/sanctions/guard'
import { isAnonymousCrawler, logRequestSample } from '@/lib/observability/request-sample'
import { createBurstLimiter, clientIp } from '@/lib/security/burst-limit'
import { createClientMix } from '@/lib/security/client-mix'
import { noteRequestForCpu } from '@/lib/observability/cpu-measure'
import { CRAWLER_CACHE_HEADER, CRAWLER_CDN_CACHE, CRAWLER_PARAM, isCacheableCrawlerRequest } from '@/lib/crawler-cache'

const burstLimiter = createBurstLimiter()
// TEMPORARY measurement, see lib/security/client-mix.ts. Remove with the sampler.
const clientMix = createClientMix()

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // One request in ten says who asked (lib/observability/request-sample.ts).
  // First, so a refusal below is counted too; it never throws and never changes
  // the response. Remove it once the CPU driver is known.
  logRequestSample(request)
  // TEMPORARY, with the sampler: one counter per request and a ten-minute CPU line (lib/observability/cpu-measure.ts).
  noteRequestForCpu(pathname)

  // An anonymous scraper posing as Chrome was ~60% of all requests (27 Nov
  // 2026) and every page view is a billed function call. Refuse it at once;
  // named crawlers (search and AI) never match. API routes are left alone.
  // /robots.txt stays readable: a crawler that reads its Disallow stops asking, one that
  // gets a 403 for it may assume everything is allowed and keep coming.
  if (!pathname.startsWith('/api/') && pathname !== '/robots.txt' && isAnonymousCrawler(request.headers.get('user-agent'))) {
    return new NextResponse(null, { status: 403, headers: { 'cache-control': 'no-store' } })
  }

  // A browser-shaped client walking pages faster than a person can read (measured 31 Dec 2026:
  // the whole rise of the daily CPU). Refused before the page renders. Nothing is stored or
  // logged with the address; prefetch, RSC and server-action fetches and named crawlers never count.
  clientMix.note({
    method: request.method, pathname, userAgent: request.headers.get('user-agent'), ip: clientIp(request.headers),
    country: request.headers.get('x-vercel-ip-country'), hasCookie: request.headers.has('cookie'),
    hasReferer: request.headers.has('referer'), hasAcceptLanguage: request.headers.has('accept-language'),
    isFrameworkFetch: request.headers.has('rsc') || request.headers.has('next-router-prefetch') || request.headers.has('next-action'),
  })
  if (burstLimiter.check({
    method: request.method, pathname, userAgent: request.headers.get('user-agent'), ip: clientIp(request.headers),
    isFrameworkFetch: request.headers.has('rsc') || request.headers.has('next-router-prefetch') || request.headers.has('next-action'),
  })) {
    return new NextResponse(null, { status: 429, headers: { 'cache-control': 'no-store', 'retry-after': '300' } })
  }

  // TEMPORARY (with the sampler): the matcher below now lets /api through only
  // so it can be counted. An API route authenticates itself (see CLAUDE.md), so
  // the proxy must do nothing else for it: answer at once, unchanged.
  if (pathname.startsWith('/api/')) return NextResponse.next()

  // ── Restricted countries ────────────────────────────────────────
  // Before anything else, including the Supabase client below: a request we
  // are not allowed to deal with should cost us nothing and should never
  // reach a sign-up form or a payment button. Only the pages where a dealing
  // STARTS are refused (signup, the free check, billing) — not the public
  // site and not /login. lib/sanctions/guard.ts has the whole reasoning, and
  // lib/sanctions/countries.ts the law behind each country.
  //
  // This fails OPEN when the geo header is absent (local development, any
  // non-CDN path), so it cannot take the site down; the route-handler checks
  // on the payment and account-creation paths are the second layer.
  if (isRestrictedPath(pathname)) {
    const restriction = restrictionForRequest(request.headers)
    if (restriction) {
      logRestrictedAttempt(`page:${pathname}`, restriction)
      // 451: the status that exists for exactly this, and it tells a crawler
      // not to treat the page as merely missing. noindex because a refusal is
      // not content we want indexed in place of the real page.
      return new NextResponse(sanctionsNotice(noticeLocaleForPath(pathname)), {
        status: 451,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'x-robots-tag': 'noindex, nofollow',
        },
      })
    }
  }

  // ── Setup mode guard ────────────────────────────────────────────
  // If Supabase isn't configured yet, the createServerClient call below
  // would throw. Detect this early and redirect everyone to /setup so
  // a non-technical user sees clear instructions instead of a crash.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const isConfigured =
    supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your_') &&
    !supabaseAnonKey.includes('your_')

  if (!isConfigured) {
    // Allow /setup itself and /api/setup/* through (needed for status checks)
    if (pathname === '/setup' || pathname.startsWith('/api/setup')) {
      return NextResponse.next()
    }
    // Redirect everything else to /setup
    const setupUrl = request.nextUrl.clone()
    setupUrl.pathname = '/setup'
    setupUrl.search = ''
    return NextResponse.redirect(setupUrl)
  }

  // ── Locale, resolved BEFORE anything renders ────────────────────
  // The root layout is a server component and cannot see the pathname or read
  // the cookie store as cheaply as this does, so the resolved locale is handed
  // forward on a request header. Without it the server emitted lang="he"
  // dir="rtl" for every response — including English ones — and only a client
  // effect corrected it after hydration.
  //
  // Set ONLY when this request decides the locale on its own — an /en or /es
  // route, or an explicit cookie. With neither, the header is omitted so a
  // server layout can still apply its seed (the signup language in auth metadata), which the
  // proxy cannot see. Sending a default here would silently outrank that seed
  // and give an English signup a Hebrew first page on a fresh device.
  //
  // `?lang=` is read HERE, not only in the auth client component. It used to be
  // honoured by resolveAuthLocale alone, so `/login?lang=en` returned English
  // COPY inside a document still declaring `lang="he" dir="rtl"` — measured on
  // the real build before this change. The server has to decide it, or the raw
  // response is wrong however right the client is.
  const langParam = request.nextUrl.searchParams.get(LANGUAGE_PARAM)
  const explicitLocale = explicitRequestLocale({
    pathname,
    langParam,
    cookieValue: request.cookies.get(LANGUAGE_COOKIE)?.value ?? null,
  })
  const requestHeaders = new Headers(request.headers)
  if (explicitLocale) requestHeaders.set(LOCALE_HEADER, explicitLocale)
  // The path, for a server layout that must title a page it cannot identify.
  // The auth pages are client components in twelve locale trees: they cannot
  // export metadata, and their shared layout cannot tell /signup from /login,
  // so every one of them inherited the ROOT layout's English home-page title —
  // a Hebrew sign-up page whose browser tab read "Create, schedule and publish
  // SEO & GEO content". One header is cheaper than 48 layout files.
  requestHeaders.set(PATHNAME_HEADER, pathname)

  // A crawler asking for a public page is answered from the CDN's own cache
  // (lib/crawler-cache.ts says why, and why a person can never be served that
  // copy). It carries no session, so the Supabase round trip below is skipped
  // for it: the result of that round trip, for a request with no cookie on a
  // public path, is "no user, nothing to redirect", which is what this returns.
  if (isCacheableCrawlerRequest({
    method: request.method, pathname, search: request.nextUrl.search,
    userAgent: request.headers.get('user-agent'), header: (n) => request.headers.get(n),
  })) {
    const target = request.nextUrl.clone()
    target.searchParams.set(CRAWLER_PARAM, '1')
    const res = NextResponse.rewrite(target, { request: { headers: requestHeaders } })
    res.headers.set(CRAWLER_CACHE_HEADER, CRAWLER_CDN_CACHE)
    return res
  }

  /**
   * A `?lang=` the request CHOSE is persisted, so it survives the login
   * redirect, the `next` destination and a refresh — which is what "the
   * selected locale must survive authentication" means in practice. Only a
   * value the parameter actually resolved is written; a route-fixed locale
   * (`/en/*`, `/privacy`, the Shopify surface) is a property of that URL and
   * must never be remembered as the account's preference.
   */
  // …but NOT when it would narrow a wider choice the reader already made:
  // localeParamToPersist says why, and is tested in
  // lib/i18n/dashboard/__qa__/spanish-dashboard.qa.ts group 9.
  const localeToPersist = localeParamToPersist(
    request.cookies.get(LANGUAGE_COOKIE)?.value ?? null,
    normalizedLangParam(langParam),
  )
  // An affiliate link carries its code in the URL and NOTHING is written here for
  // it: no cookie, no header, no storage of any kind. lib/affiliate/referral.ts
  // says why (ePrivacy art. 5(3), and a consent record this middleware cannot
  // read), and the live agreement promises partners exactly that in four
  // languages. The code is read on the way to signing up, and the partner's own
  // link is /r/<code>, which counts the click server-side and lands the visitor
  // on the site with the code on the URL.
  const persistLocale = (res: NextResponse): NextResponse => {
    const secure = request.nextUrl.protocol === 'https:'
    if (localeToPersist) {
      res.headers.append('set-cookie', languageCookieString(localeToPersist, secure))
    }
    return res
  }

  // ── Normal auth flow ────────────────────────────────────────────
  let supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } })

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        )
        supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        )
      },
    },
  })

  const userId = await verifiedUserId(supabase, supabaseUrl)

  // /settings and /ai-visibility hold what used to be sections of /projects/{id}
  // (the project's details and connections, and the AI visibility tool), so they
  // sit behind the same sign-in and subscription gate that page did.
  const isProtectedRoute =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/clients') ||
    pathname.startsWith('/projects') ||
    pathname.startsWith('/keywords') ||
    pathname.startsWith('/scans') ||
    pathname.startsWith('/reports') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/ai-visibility') ||
    pathname.startsWith('/billing') ||
    pathname.startsWith('/admin')

  if (!userId && isProtectedRoute) {
    console.log('[route-guard]', JSON.stringify({
      decision: 'deny', reason: 'no_session', userId: null,
      host: request.nextUrl.hostname, path: request.nextUrl.pathname,
    }))
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    loginUrl.search = ''
    // The destination is built from the REQUEST'S OWN pathname, never from a
    // parameter, so it cannot be pointed at another origin.
    loginUrl.searchParams.set('next', sanitizeNextPath(pathname))
    // …and the language the request decided travels with it, so the sign-in
    // page is rendered in it on the server rather than corrected afterwards.
    if (localeToPersist) loginUrl.searchParams.set(LANGUAGE_PARAM, localeToPersist)
    return persistLocale(NextResponse.redirect(loginUrl))
  }

  if (userId && pathname === '/login') {
    const nextParam = request.nextUrl.searchParams.get('next')
    const destination =
      nextParam && nextParam.startsWith('/') ? nextParam : '/dashboard'
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = destination
    redirectUrl.search = ''
    return NextResponse.redirect(redirectUrl)
  }

  // ── Subscription / trial wall ───────────────────────────────────
  // Only check page routes (not API, not /billing itself, not /setup)
  const needsSubscriptionCheck =
    userId &&
    isProtectedRoute &&
    !pathname.startsWith('/billing') &&
    !pathname.startsWith('/admin') &&
    !pathname.startsWith('/api/')

  if (needsSubscriptionCheck) {
    // THE CLIENT MATTERS. `supabase` above is built with the ANON key and the
    // merchant's session, so PostgREST runs its queries as `authenticated`.
    // billing_governance is RLS-enabled with NO policies and REVOKEd from
    // anon/authenticated (supabase/migrations/20260901000000_billing_governance
    // .sql:85-87) — only service_role may read it. Passing the session client
    // here made the governance read fail on EVERY request, which collapsed the
    // entire Shopify branch to "denied" and sent Advanced merchants on an
    // active trial to /billing on every protected page. Every other caller of
    // resolveBillingAuthority in this codebase already passes a service-role
    // client; the middleware was the one exception. The user id below is the
    // one Supabase just verified from the session — never a request value — so
    // reading as service_role widens nothing.
    const entitlementClient = createEntitlementClient()
    if (!entitlementClient) {
      // The service-role key is missing: we cannot evaluate entitlement at all.
      // Fail closed (unchanged posture) but say so, so this is never confused
      // with a billing verdict.
      logAccessDecision(request, userId, { allowed: false, reason: 'entitlement_client_unavailable', authority: 'unreadable' })
      return redirectToBilling(request)
    }

    const decision = await explainAccess(userId, entitlementClient)
    logAccessDecision(request, userId, decision)
    if (!decision.allowed) return redirectToBilling(request)
  }

  return persistLocale(supabaseResponse)
}

/** The `?lang=` value, normalised, or null. Kept beside the proxy so the cookie
 *  and the header can never be written from different readings of it. */
function normalizedLangParam(raw: string | null): PublicLocale | null {
  // Spanish included, and only while the Spanish build is on — that is what
  // normalizeStoredLocale guarantees. A hand-rolled he|en check here is what
  // dropped `?lang=es` and reset a Spanish sign-up to Hebrew on its first
  // dashboard load.
  return normalizeStoredLocale(typeof raw === 'string' ? raw.trim().toLowerCase() : raw)
}

function redirectToBilling(request: NextRequest) {
  const billingUrl = request.nextUrl.clone()
  billingUrl.pathname = '/billing'
  billingUrl.search = ''
  return NextResponse.redirect(billingUrl)
}

/**
 * A service-role Supabase client for the entitlement decision only. Returns
 * null (rather than throwing and 500-ing every page) when the key is absent.
 * The key is read server-side and never reaches the browser.
 *
 * DEPENDENCY, stated explicitly: this works because Supabase's `service_role`
 * carries BYPASSRLS. billing_governance has RLS enabled with NO policies, so a
 * role WITHOUT bypassrls reads zero rows even when it holds SELECT — see
 * supabase/migrations/__qa__/governance-rls-middleware.probe.sql, which
 * executes both cases against a disposable cluster (test 3 vs test 4). The
 * dependency is corroborated in Production, not assumed: /api/shopify/app-home
 * uses createAdminClient() and does read billing_authority for this account.
 * If it ever stopped holding, the guard degrades to `governanceRow: "missing"`
 * in the log below rather than failing silently.
 */
function createEntitlementClient(): ServiceRoleClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return null
  return createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } }) as ServiceRoleClient
}

/**
 * Structured, non-secret diagnostics for every route-guard decision.
 *
 * Logged as ONE line of JSON so a denial can be explained from the platform log
 * without a repro. Deliberately contains NO cookie, token, secret, HMAC or
 * session payload, and no raw timestamp values — dates are reduced to
 * present/valid/future facts.
 */
function logAccessDecision(request: NextRequest, userId: string, d: AccessDiagnostics | { allowed: boolean; reason: string; authority: string }) {
  const full = d as Partial<AccessDiagnostics> & { allowed: boolean; reason: string; authority: string }
  console.log('[route-guard]', JSON.stringify({
    decision: full.allowed ? 'allow' : 'deny',
    reason: full.reason,
    userId,
    host: request.nextUrl.hostname,
    path: request.nextUrl.pathname,
    authority: full.authority,
    governanceRow: full.governanceRow ?? null,
    connectionFound: full.connectionFound ?? null,
    connectionStatus: full.connectionStatus ?? null,
    subscriptionStatus: full.subscriptionStatus ?? null,
    planHandle: full.planHandle ?? null,
    planHandleSupported: full.planHandleSupported ?? null,
    trialEndsAt: full.trialEndsAt ?? null,
    periodEndsAt: full.periodEndsAt ?? null,
    verifiedAt: full.verifiedAt ?? null,
  }))
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
