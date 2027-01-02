/**
 * TEMPORARY MEASUREMENT (remove once the page-walking client is identified).
 *
 * PR 614's per-address limiter never fired in 13 hours while browser-shaped requests stayed at
 * ~1,300 samples a day, so the client is not one address per instance. This says what it IS, with
 * no address stored or logged: per ten-minute window per instance, one line with the number of page
 * loads, how many distinct clients made them, how many of those loads came from the busiest one and
 * the busiest five, how many carried no cookie / no referer / no accept-language, and the top three
 * countries (coarse, from the platform header).
 */
import { classifyUserAgent } from '@/lib/observability/request-sample'

export const MIX_WINDOW_MS = 10 * 60_000
const MIX_MAX_CLIENTS = 5000

export interface MixInput {
  method: string
  pathname: string
  userAgent: string | null | undefined
  ip: string | null | undefined
  country: string | null | undefined
  hasCookie: boolean
  hasReferer: boolean
  hasAcceptLanguage: boolean
  isFrameworkFetch: boolean
}

export function createClientMix(log: (line: string) => void = line => console.log(line)) {
  let start = 0
  let pages = 0, noCookie = 0, noReferer = 0, noLang = 0, overflow = 0
  let clients = new Map<string, number>()
  let countries = new Map<string, number>()
  const flush = (now: number) => {
    if (pages > 0) {
      const counts = [...clients.values()].sort((a, b) => b - a)
      const top = (c: Map<string, number>) => [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}:${v}`).join(',') || '-'
      log(`[client-mix] window=${Math.round((now - start) / 1000)}s pages=${pages} clients=${clients.size}${overflow ? '+' : ''} top1=${counts[0] ?? 0} top5=${counts.slice(0, 5).reduce((a, b) => a + b, 0)} noCookie=${noCookie} noReferer=${noReferer} noLang=${noLang} countries=${top(countries)}`)
    }
    start = now; pages = noCookie = noReferer = noLang = overflow = 0
    clients = new Map(); countries = new Map()
  }
  return {
    note(input: MixInput, now = Date.now()) {
      if (input.method !== 'GET' || input.isFrameworkFetch) return
      if (input.pathname.startsWith('/api/') || input.pathname === '/robots.txt') return
      const cls = classifyUserAgent(input.userAgent)
      if (cls !== 'browser' && cls !== 'none') return
      if (start === 0) start = now
      if (now - start >= MIX_WINDOW_MS) flush(now)
      pages++
      if (!input.hasCookie) noCookie++
      if (!input.hasReferer) noReferer++
      if (!input.hasAcceptLanguage) noLang++
      const ip = input.ip ?? ''
      if (clients.has(ip) || clients.size < MIX_MAX_CLIENTS) clients.set(ip, (clients.get(ip) ?? 0) + 1); else overflow++
      const c = (input.country ?? '-').slice(0, 2)
      countries.set(c, (countries.get(c) ?? 0) + 1)
    },
  }
}
