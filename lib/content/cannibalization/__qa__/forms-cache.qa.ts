/**
 * wordsMatch keeps each word's forms (normalize.ts). The cache must change nothing but
 * speed: every answer equals the one from tokenForms worked out fresh.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tokenForms, wordsMatch, similarity, subjectWords } from '../normalize'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++
  else { failed++; console.log(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`) }
}

const reference = (a: string, b: string): boolean => {
  if (a === b) return true
  const fb = new Set(tokenForms(b))
  return tokenForms(a).some((f) => fb.has(f))
}

const words = [
  'tips', 'tip', 'guide', 'guides', 'companies', 'company', 'glass', 'glasses', 'class', 'seo', 'maps', 'map', 'bus', 'buses',
  'טיולים', 'טיול', 'מנורות', 'מנורה', 'רכבות', 'רכבת', 'כרטיסי', 'כרטיס', 'והטיול', 'בטיול', 'לטיול', 'שלטיול', 'מה', 'של',
  '店', '車', '鍵', 'ラーメン', 'ラーメンの', 'seo-tips', 'ñandú', 'a', 'ab', 'abc',
]
let same = true
let detail = ''
for (const a of words) for (const b of words) {
  if (wordsMatch(a, b) !== reference(a, b)) { same = false; detail = `${a} / ${b}`; break }
}
check('A1: every pair of 37 mixed-script words answers as the uncached reference', same, detail)
check('A2: second pass over the same pairs (served from the cache) is identical', words.every((a) => words.every((b) => wordsMatch(a, b) === reference(a, b))))

// Past the cache bound the map is cleared; answers must not change.
let churn = true
for (let i = 0; i < 60_000; i++) {
  const w = `word${i}s`
  if (wordsMatch(w, `word${i}`) !== reference(w, `word${i}`)) { churn = false; break }
}
check('A3: 60,000 distinct words (cache cleared once) still answer as the reference', churn)
check('A4: after the clear earlier pairs still answer as the reference', [['טיולים', 'טיול'], ['tips', 'tip'], ['tips', 'tap']].every(([a, b]) => wordsMatch(a, b) === reference(a, b)))

// similarity (the caller) is unchanged.
check('A5: similarity of the same subject in another order is 1', similarity(subjectWords('google maps ranking'), subjectWords('ranking google maps')) === 1)
check('A6: similarity of unrelated subjects is 0', similarity(subjectWords('plumber tips'), subjectWords('hotel booking')) === 0)

// The cache is real, and bounded.
const src = readFileSync(join(__dirname, '..', 'normalize.ts'), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
const guard = (s: string) => /formsCache\.get\(word\)/.test(s) && /formsCache\.size\s*>=\s*FORMS_CACHE_MAX/.test(s) && /formsCache\.clear\(\)/.test(s) && /cachedForms\(b\)\.set/.test(s)
check('B1: wordsMatch reads forms through the bounded cache', guard(src))
check('B2: mutation control: without the size bound the guard fails', !guard(src.replace(/formsCache\.size\s*>=\s*FORMS_CACHE_MAX/, 'false')))
check('B3: mutation control: with wordsMatch calling tokenForms directly the guard fails', !guard(src.replace(/cachedForms\(b\)\.set/, 'new Set(tokenForms(b))')))

console.log(`${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
export {}
