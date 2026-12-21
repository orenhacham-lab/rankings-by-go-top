'use client'

import { useSyncExternalStore } from 'react'

/**
 * A client-side HINT that this browser holds a Supabase session, read from the
 * session cookie names. It is NOT authentication and decides nothing about
 * access: it only lets public chrome (cookie notice, contact widgets) stay out
 * of a signed-in reader's way.
 *
 * Why it exists: a public article can be served from the CDN copy keyed by
 * country (lib/cache-variants.ts), and that key has no cookie. A signed-in
 * reader therefore receives the anonymous copy, which was rendered with
 * `isAuthenticated = false`. The server cannot correct that per request any
 * more, so the browser does it: when the session cookie is present the notice
 * and widgets are not mounted. Nothing private is in the cached copy; this is
 * only about not showing a logged-in user the logged-out chrome.
 *
 * Deliberately a superset of the names the cache refuses to store
 * (sessionCookieNames in lib/cache-variants.ts): when in doubt, hide.
 */
const SESSION_COOKIE = /(?:^|;\s*)sb-[^=;\s]+-auth-token(?:\.\d+|-code-verifier)?=/

export function hasSessionCookie(cookieString: string): boolean {
  return SESSION_COOKIE.test(cookieString)
}

const subscribe = () => () => {}
const clientSnapshot = (): boolean => hasSessionCookie(document.cookie)
const serverSnapshot = (): null => null

/**
 * `null` on the server and during hydration, then true/false. The server
 * snapshot is used for the hydration render, so there is no mismatch.
 */
export function useSessionHint(): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, clientSnapshot, serverSnapshot)
}
