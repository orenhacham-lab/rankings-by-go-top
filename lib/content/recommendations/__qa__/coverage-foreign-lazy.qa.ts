/**
 * assessNeedCannibalization works out a doc's "unmatched foreign entities" only for a doc
 * that becomes a match. For every 'distinct' doc the value was computed (a full pass over the
 * project vocabulary, per doc, per topic) and thrown away: ~50 s of CPU a day in the daily
 * top-up. The answer must not change: each match carries exactly the entities the reference
 * (unmatchedDocEntities over the vocabulary without the doc's own source) gives.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assessNeedCannibalization, unmatchedDocEntities } from '../coverage'
import type { ExistingCoverageDoc } from '../coverage'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++
  else { failed++; console.log(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`) }
}

const L = (n: number) => String.fromCharCode(1488 + (n % 26))
const words = Array.from({ length: 600 }, (_, i) => L(i * 7) + L(i * 3 + 1) + L((i >> 3) * 5) + L(i) + L(i * 11 + 2))
let seed = 11
const r = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % words.length

const vocabExcluding = (prov: Map<string, Set<string>>, source: string): Set<string> => {
  const out = new Set<string>()
  for (const [tok, sources] of prov) for (const s of sources) if (s !== source) { out.add(tok); break }
  return out
}

let matchesSeen = 0
let foreignSeen = 0
let allEqual = true
let detail = ''
for (let k = 0; k < 40; k++) {
  const tw = [words[r()], words[r()], words[r()]]
  const docs: ExistingCoverageDoc[] = Array.from({ length: 120 }, (_, i) => ({
    title: i % 4 === 0 ? `${tw[0]} ${tw[1]} ${words[r()]} ${words[r()]}` : `${words[r()]} ${words[r()]} ${words[r()]}`,
    focusKeyword: i % 3 ? `${words[r()]} ${words[r()]}` : null,
    sourceKey: 'cov:' + (i % 7), url: '/p' + i, slug: i % 5 ? null : `${words[r()]}-${words[r()]}`,
  }))
  const prov = new Map<string, Set<string>>()
  for (const w of words.slice(0, 300)) prov.set(w, new Set(['cov:' + (r() % 7), 'x:' + (r() % 3)]))
  const vocab = new Set(words.slice(0, 20))
  const topic = { primaryKeyword: `${tw[0]} ${tw[1]}`, title: `${words[r()]} ${words[r()]} ${words[r()]}`, intent: k % 2 ? 'informational' : 'transactional' }
  const withProv = k % 3 !== 0
  const res = assessNeedCannibalization(topic, docs, vocab, withProv ? prov : undefined)
  for (const m of res.matches) {
    matchesSeen++
    const doc = docs.find((d) => d.title === m.existingTitle || d.focusKeyword === m.existingTitle)
    if (!doc) { allEqual = false; detail = `no doc for ${m.existingTitle}`; continue }
    const docText = [doc.title, doc.focusKeyword, (doc.slug || '').replace(/[-_]+/g, ' ')].filter(Boolean).join(' ')
    const dv = withProv ? vocabExcluding(prov, doc.sourceKey ?? '') : vocab
    const expected = unmatchedDocEntities(docText, `${topic.primaryKeyword} ${topic.title}`, dv).slice(0, 6)
    const got = m.unmatchedEntities ?? []
    if (got.length) foreignSeen++
    if (JSON.stringify(got) !== JSON.stringify(expected)) { allEqual = false; detail = `${m.existingTitle}: ${JSON.stringify(got)} vs ${JSON.stringify(expected)}` }
  }
}
check('A1 every match carries exactly the reference unmatched entities', allEqual, detail)
check('A2 the run is not vacuous (matches seen)', matchesSeen >= 20, String(matchesSeen))
check('A3 the run is not vacuous (foreign entities seen)', foreignSeen >= 3, String(foreignSeen))

// ── Source guard, with a mutation control ─────────────────────────────────────
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = strip(readFileSync(join(__dirname, '..', 'coverage.ts'), 'utf8'))
const lazy = (s: string): boolean => {
  const at = s.indexOf("if (mt !== 'distinct') {", s.indexOf('const topicIsComparison'))
  const call = s.indexOf('unmatchedDocEntities(docText, `')
  return at > 0 && call > at && call - at < 400
}
check('B1 unmatchedDocEntities is only called inside the match branch', lazy(src))
const mutated = src.replace(
  /if \(mt !== 'distinct'\) \{\s*(const docVocab[^\n]*\n\s*const foreign[^\n]*\n)/,
  (_m, calc: string) => `${calc}if (mt !== 'distinct') {\n`,
)
check('B2 mutation control: hoisting the call out of the branch fails the guard', mutated !== src && !lazy(mutated))

console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exitCode = 1
export {}
