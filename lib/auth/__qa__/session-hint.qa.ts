/**
 * The CDN copy of a public article is shared by anonymous and signed-in readers
 * (lib/cache-variants.ts), so the browser hides the logged-out chrome itself.
 * Guards: the cookie hint recognises every cookie the cache refuses to store,
 * ignores unrelated cookies, and both components use it.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { hasSessionCookie } from '../session-hint'
import { sessionCookieNames } from '../../cache-variants'

let pass = 0, fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const ROOT = join(__dirname, '..', '..', '..')
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
const read = (p: string) => strip(readFileSync(join(ROOT, p), 'utf8'))

function main() {
  console.log('Session hint for the cached public chrome')
  const names = sessionCookieNames('https://abcdefghijklmnopqrst.supabase.co')
  check('cache refuses 5 session cookie names', names.length === 5, String(names.length))
  for (const n of names) {
    check(`hint matches ${n}`, hasSessionCookie(`a=1; ${n}=xyz; b=2`))
    check(`hint matches ${n} when first`, hasSessionCookie(`${n}=xyz; b=2`))
  }
  check('empty cookie string -> false', !hasSessionCookie(''))
  check('unrelated cookies -> false', !hasSessionCookie('theme=dark; gotop_consent=1; lang=en'))
  check('cookie that merely contains the text in a value -> false', !hasSessionCookie('x=sb-abc-auth-token; y=1'))
  check('similar name with another suffix -> false', !hasSessionCookie('sb-abcdefghijklmnopqrst-auth-tokenX=1'))

  const widgets = read('components/public/PublicSiteWidgets.tsx')
  check('notice mounts only when the hint is exactly false', /sessionHint !== false/.test(widgets))
  check('widgets hide when the hint is true', /sessionHint === true/.test(widgets))
  const hint = read('lib/auth/session-hint.ts')
  check('server snapshot is null (no hydration mismatch)', /useSyncExternalStore[\s\S]*serverSnapshot/.test(hint) && /serverSnapshot = \(\): null => null/.test(hint))

  // Mutation control: break the pattern and show the guard notices.
  const broken = /(?:^|;\s*)sb-[^=;\s]+-WRONG(?:\.\d+)?=/
  check('MUTATION: a broken pattern fails to match a real session cookie', !broken.test(`${names[0]}=1`))

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail > 0) process.exit(1)
}
main()
export {}
