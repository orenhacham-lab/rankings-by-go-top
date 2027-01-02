/**
 * Pins lib/security/client-mix.ts: one aggregate line per window, no address in it, only
 * browser-shaped page loads counted.  Run: npx tsx lib/security/__qa__/client-mix.qa.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { createClientMix, MIX_WINDOW_MS, type MixInput } from '../client-mix'

let pass = 0, fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++ } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const req = (o: Partial<MixInput> = {}): MixInput => ({
  method: 'GET', pathname: '/it/privacy', userAgent: CHROME, ip: '1.1.1.1', country: 'SG',
  hasCookie: false, hasReferer: false, hasAcceptLanguage: true, isFrameworkFetch: false, ...o,
})
const lines: string[] = []
const m = createClientMix(l => lines.push(l))
for (let i = 0; i < 6; i++) m.note(req({ ip: '1.1.1.1' }), 1000 + i)
for (let i = 0; i < 3; i++) m.note(req({ ip: `2.2.2.${i}`, country: 'US', hasCookie: true, hasReferer: true }), 2000 + i)
m.note(req({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }), 3000)
m.note(req({ pathname: '/api/x' }), 3001)
m.note(req({ isFrameworkFetch: true }), 3002)
m.note(req({ method: 'POST' }), 3003)
check('A1 nothing is logged inside the window', lines.length === 0)
m.note(req(), 1000 + MIX_WINDOW_MS + 1)
const line = lines[0] ?? ''
check('A2 the window closes with one line', lines.length === 1)
check('A3 counts: 9 page loads, 4 clients, top1 6, top5 9', /pages=9 clients=4 top1=6 top5=9/.test(line), line)
check('A4 noCookie 6, noReferer 6, noLang 0', /noCookie=6 noReferer=6 noLang=0/.test(line), line)
check('A5 countries SG:6,US:3', /countries=SG:6,US:3/.test(line), line)
check('A6 the line carries no address', !/\d+\.\d+\.\d+\.\d+/.test(line), line)
const src = fs.readFileSync(path.join(process.cwd(), 'lib/security/client-mix.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
check('A7 the source never logs the address', !/\$\{ip\}/.test(src) && !/log\([^)]*\bip\b/.test(src))
const pxy = fs.readFileSync(path.join(process.cwd(), 'proxy.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
check('A8 the proxy feeds it', /clientMix\.note\(/.test(pxy))
// mutation controls
check('MUTATION CONTROL: counting crawlers would change the page count (A3 pins 9)', (() => {
  const l: string[] = []; const x = createClientMix(y => l.push(y))
  x.note(req(), 1); x.note(req({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }), 2); x.note(req(), 1 + MIX_WINDOW_MS + 1)
  return /pages=1 /.test(l[0] ?? '')
})())
check('MUTATION CONTROL: deleting the proxy call fails A8', !/clientMix\.note\(/.test(pxy.replace(/clientMix\.note\(/g, 'x(')))
console.log(`${pass} passed, ${fail} failed`)
if (fail > 0) process.exit(1)
export {}
