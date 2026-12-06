/** Run: npx tsx lib/articles/__qa__/inline-cta.qa.ts */
import { INLINE_CTA_MARKER, withInlineCta } from '../inline-cta'
import { splitArticleBlocks } from '../widgets'

let passed = 0, failed = 0
const check = (n: string, ok: boolean) => { if (ok) passed++; else { failed++; console.log('FAIL', n) } }

const h = (n: number) => Array.from({ length: n }, (_, i) => `<h2>S${i}</h2><p>t${i}</p>`).join('')
const four = `<p>lead</p>${h(4)}`
const out = withInlineCta(four)
check('inserted before 3rd h2', out.indexOf(INLINE_CTA_MARKER) === out.indexOf('<h2>S2</h2>') - INLINE_CTA_MARKER.length)
check('only once', out.split(INLINE_CTA_MARKER).length === 2)
check('text unchanged', out.replace(INLINE_CTA_MARKER, '') === four)
check('two h2 -> before second', withInlineCta(`<p>a</p>${h(2)}`).includes(`${INLINE_CTA_MARKER}<h2>S1`))
check('one h2 untouched', withInlineCta(`<p>a</p>${h(1)}`) === `<p>a</p>${h(1)}`)
check('closing gt-cta at the end still gets the mid CTA', withInlineCta(four + '<div class="gt-plans"></div><div class="gt-cta"></div>').includes(INLINE_CTA_MARKER))
check('gt-cta before the 3rd h2 is left alone', withInlineCta(`<p>a</p><div class="gt-cta"></div>${h(4)}`) === `<p>a</p><div class="gt-cta"></div>${h(4)}`)
check('own inline untouched', withInlineCta(`<div class="gt-cta-inline"></div>${four}`) === `<div class="gt-cta-inline"></div>${four}`)
const blocks = splitArticleBlocks(out)
check('split yields inline widget', blocks.some((b) => b.kind === 'widget' && b.widget === 'cta-inline'))
check('gt-cta is not mistaken for inline', !splitArticleBlocks('<p>x</p><div class="gt-cta"></div>').some((b) => b.kind === 'widget' && b.widget === 'cta-inline'))
// mutation control: a pass that always inserts would break the "own cta" guard
const naive = (s: string) => s.replace('<h2', INLINE_CTA_MARKER + '<h2')
check('mutation: naive pass fails early-cta guard', naive(`<div class="gt-cta"></div>${four}`) !== `<div class="gt-cta"></div>${four}`)
console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
export {}
