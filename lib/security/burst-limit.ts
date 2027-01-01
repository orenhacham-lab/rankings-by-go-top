/**
 * A BROWSER-SHAPED CLIENT THAT WALKS THE SITE FASTER THAN ANY PERSON.
 *
 * Measured 29-31 Dec 2026 ([req-sample], one request in ten): requests that look like a
 * browser went from 414 to 801 to 1134 samples a day (about 4k to 11k requests), the whole
 * rise of the daily Active CPU (0.150 to 0.206 CPU-h). The samples arrive in bursts from one
 * region (sin1): a locale at a time, /ja/* then /it/*, about thirty pages a second. A real
 * visitor opens a page every few seconds.
 *
 * So: per client address, per instance, in memory only (nothing is stored or logged with the
 * address), more than BURST_MAX page loads inside BURST_WINDOW_MS is refused with 429 for
 * BURST_BLOCK_MS, BEFORE the page renders in the function.
 *
 * What it never counts or refuses: API routes, /robots.txt, anything a browser makes on its
 * own while a person reads (Next prefetch and RSC fetches, server actions), non-GET methods,
 * and every named search or AI crawler (they are not 'browser' or 'none').
 */
import { classifyUserAgent } from '@/lib/observability/request-sample'

export const BURST_WINDOW_MS = 10_000
export const BURST_MAX = 30
export const BURST_BLOCK_MS = 5 * 60_000
export const BURST_MAP_MAX = 2000

interface Entry { windowStart: number; count: number; blockedUntil: number }

export interface BurstInput {
  method: string
  pathname: string
  userAgent: string | null | undefined
  ip: string | null | undefined
  /** true when the request carries `rsc`, `next-router-prefetch` or `next-action`. */
  isFrameworkFetch: boolean
}

export interface BurstLimiter {
  /** true when this request must be refused. */
  check(input: BurstInput, now?: number): boolean
  size(): number
}

export function createBurstLimiter(log: (line: string) => void = line => console.log(line)): BurstLimiter {
  const map = new Map<string, Entry>()
  return {
    size: () => map.size,
    check(input, now = Date.now()) {
      if (input.method !== 'GET' && input.method !== 'HEAD') return false
      if (input.pathname.startsWith('/api/') || input.pathname === '/robots.txt') return false
      if (input.isFrameworkFetch) return false
      const ip = (input.ip ?? '').trim()
      if (!ip) return false
      const cls = classifyUserAgent(input.userAgent)
      if (cls !== 'browser' && cls !== 'none') return false

      let e = map.get(ip)
      if (e && e.blockedUntil > now) return true
      if (!e || now - e.windowStart >= BURST_WINDOW_MS) {
        if (!e && map.size >= BURST_MAP_MAX) {
          for (const [k, v] of map) if (v.blockedUntil <= now && now - v.windowStart >= BURST_WINDOW_MS) map.delete(k)
          if (map.size >= BURST_MAP_MAX) map.clear()
        }
        e = { windowStart: now, count: 0, blockedUntil: 0 }
        map.set(ip, e)
      }
      e.count++
      if (e.count > BURST_MAX) {
        e.blockedUntil = now + BURST_BLOCK_MS
        log(`[burst-limit] blocked one client for ${BURST_BLOCK_MS / 1000}s after ${e.count} page loads in ${Math.round((now - e.windowStart) / 1000)}s`)
        return true
      }
      return false
    },
  }
}

/** The client address as Vercel reports it, first hop only. */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const real = headers.get('x-real-ip')
  if (real) return real
  const fwd = headers.get('x-forwarded-for')
  return fwd ? fwd.split(',')[0].trim() || null : null
}
