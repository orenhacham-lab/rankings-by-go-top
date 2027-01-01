/**
 * Pins lib/security/burst-limit.ts: a browser-shaped client that loads more than 30 pages in
 * 10 s is refused (429) before the page renders; nobody else is touched.
 * Run: npx tsx lib/security/__qa__/burst-limit.qa.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  createBurstLimiter, clientIp, BURST_MAX, BURST_WINDOW_MS, BURST_BLOCK_MS, BURST_MAP_MAX, type BurstInput,
} from '../burst-limit'

let pass = 0, fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++ } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const GPTBOT = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot'
const req = (over: Partial<BurstInput> = {}): BurstInput => ({
  method: 'GET', pathname: '/it/privacy', userAgent: CHROME, ip: '1.2.3.4', isFrameworkFetch: false, ...over,
})
const run = (l: ReturnType<typeof createBurstLimiter>, n: number, over: Partial<BurstInput>, t0 = 0, step = 100) => {
  let refused = 0
  for (let i = 0; i < n; i++) if (l.check(req(over), t0 + i * step)) refused++
  return refused
}
const lines: string[] = []
const mk = () => createBurstLimiter(l => lines.push(l))

// A. the sweeper is stopped, a person is not
check('A1 a sweep of 100 pages in 3 s is refused from page 31 on', run(mk(), 100, {}, 0, 30) === 100 - BURST_MAX)
check('A2 a person loading a page every 2 s is never refused', run(mk(), 200, {}, 0, 2000) === 0)
check('A3 exactly BURST_MAX loads in the window pass', run(mk(), BURST_MAX, {}, 0, 10) === 0)
{
  const l = mk(); run(l, 100, {}, 0, 30)
  check('A4 the block holds for BURST_BLOCK_MS', l.check(req(), BURST_BLOCK_MS - 1000) === true)
  check('A5 and ends after it', l.check(req(), 3000 + BURST_BLOCK_MS + 1) === false)
}
check('A6 the block is logged once per client and carries no address', (() => {
  lines.length = 0; run(mk(), 100, { ip: '9.9.9.9' }, 0, 30)
  return lines.length === 1 && !/9\.9\.9\.9/.test(lines[0])
})())
{
  const l = mk(); run(l, 100, { ip: '5.5.5.5' }, 0, 30)
  check('A7 another client is unaffected by the block', l.check(req({ ip: '6.6.6.6' }), 3100) === false)
}

// B. what is never counted or refused
check('B1 named search and AI crawlers are never refused', run(mk(), 300, { userAgent: GOOGLEBOT }, 0, 10) === 0 && run(mk(), 300, { userAgent: GPTBOT }, 0, 10) === 0)
check('B2 API routes and robots.txt are never counted', run(mk(), 300, { pathname: '/api/x' }, 0, 10) === 0 && run(mk(), 300, { pathname: '/robots.txt' }, 0, 10) === 0)
check('B3 framework fetches (prefetch, RSC, server actions) are never counted', run(mk(), 300, { isFrameworkFetch: true }, 0, 10) === 0)
check('B4 non-GET methods are never counted', run(mk(), 300, { method: 'POST' }, 0, 10) === 0)
check('B5 no client address means no counting', run(mk(), 300, { ip: null }, 0, 10) === 0)
check('B6 an empty User-Agent is counted like a browser', run(mk(), 100, { userAgent: '' }, 0, 30) === 100 - BURST_MAX)

// C. memory is bounded
{
  const l = mk()
  for (let i = 0; i < BURST_MAP_MAX * 3; i++) l.check(req({ ip: `10.0.${i >> 8}.${i & 255}` }), i)
  check('C1 the table never grows past its cap', l.size() <= BURST_MAP_MAX)
}

// D. the address comes from the platform headers
const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null })
check('D1 x-real-ip wins, then the first x-forwarded-for hop, else null',
  clientIp(h({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' })) === '1.1.1.1' &&
  clientIp(h({ 'x-forwarded-for': '3.3.3.3, 4.4.4.4' })) === '3.3.3.3' && clientIp(h({})) === null)

// E. wired into the proxy, before the page, after the crawler refusal
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const pxy = strip(fs.readFileSync(path.join(process.cwd(), 'proxy.ts'), 'utf8'))
const wired = (s: string) => /burstLimiter\.check\(/.test(s) && /status: 429/.test(s) && s.indexOf('isAnonymousCrawler(') < s.indexOf('burstLimiter.check(')
check('E1 the proxy calls it and answers 429', wired(pxy))
check('E2 it passes the framework-fetch headers', /request\.headers\.has\('rsc'\)/.test(pxy) && /next-router-prefetch/.test(pxy) && /next-action/.test(pxy))
const src = strip(fs.readFileSync(path.join(process.cwd(), 'lib/security/burst-limit.ts'), 'utf8'))
check('E3 the limiter never writes the address anywhere', !/console\.(log|error|warn)\([^)]*\bip\b/.test(src) && !/log\([^)]*\$\{ip\}/.test(src))

// ── MUTATION CONTROLS ────────────────────────────────────────────────────
check('MUTATION CONTROL: deleting the call fails E1', !wired(pxy.replace(/burstLimiter\.check\(/g, 'noop(')))
check('MUTATION CONTROL: the sweep really is over the limit (so A1 is not vacuous)', BURST_MAX * 1000 / BURST_WINDOW_MS < 100 / 3)
check('MUTATION CONTROL: a limiter that also counted crawlers would refuse Googlebot, which B1 forbids', (() => {
  const l = mk(); let refused = 0
  for (let i = 0; i < 300; i++) if (l.check(req({ userAgent: CHROME }), i * 10)) refused++
  return refused > 0
})())

async function mutant(from: string, to: string) {
  const file = path.join(process.cwd(), 'lib/security/__qa__/.burst-mutant.ts')
  const text = fs.readFileSync(path.join(process.cwd(), 'lib/security/burst-limit.ts'), 'utf8')
  if (!text.includes(from)) throw new Error('mutation target missing: ' + from)
  fs.writeFileSync(file, text.replace(from, to).replace("from '@/lib/observability/request-sample'", "from '../../observability/request-sample'"))
  try { return await import(file + '?m=' + Math.random()) } finally { fs.unlinkSync(file) }
}
async function main() {
  const noCount = await mutant('if (e.count > BURST_MAX) {', 'if (false) {')
  const lm = noCount.createBurstLimiter(() => {})
  let r = 0; for (let i = 0; i < 100; i++) if (lm.check(req(), i * 30)) r++
  check('MUTATION CONTROL: never refusing fails A1', r === 0)
  const allClasses = await mutant("if (cls !== 'browser' && cls !== 'none') return false", '')
  const la = allClasses.createBurstLimiter(() => {})
  let g = 0; for (let i = 0; i < 300; i++) if (la.check(req({ userAgent: GOOGLEBOT }), i * 10)) g++
  check('MUTATION CONTROL: counting crawlers would refuse Googlebot, which B1 forbids', g > 0)
  const countFw = await mutant('if (input.isFrameworkFetch) return false', '')
  const lf = countFw.createBurstLimiter(() => {})
  let f = 0; for (let i = 0; i < 300; i++) if (lf.check(req({ isFrameworkFetch: true }), i * 10)) f++
  check('MUTATION CONTROL: counting prefetches would refuse a reading person, which B3 forbids', f > 0)
  console.log(`${pass} passed, ${fail} failed`)
  if (fail > 0) process.exit(1)
}
main()
export {}
