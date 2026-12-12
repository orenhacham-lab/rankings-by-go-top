import { clearRenderMemo, memoizeRender } from '../render-cache'

let passed = 0
let failed = 0
function check(name: string, ok: boolean) {
  if (ok) passed++
  else {
    failed++
    console.error('FAIL', name)
  }
}

clearRenderMemo()
let calls = 0
const compute = () => ({ n: ++calls })

const a = memoizeRender(['en', 'blog', 's', '2026-01-01', 10], compute)
const b = memoizeRender(['en', 'blog', 's', '2026-01-01', 10], compute)
check('same key computes once', calls === 1 && a === b)

memoizeRender(['en', 'blog', 's', '2026-01-02', 10], compute)
check('edited article (updated_at) recomputes', calls === 2)

memoizeRender(['en', 'blog', 's', '2026-01-01', 11], compute)
check('changed content length recomputes', calls === 3)

memoizeRender(['de', 'blog', 's', '2026-01-01', 10], compute)
check('other locale is a separate entry', calls === 4)

memoizeRender(['en', 'affiliates', 's', '2026-01-01', 10], compute)
check('other section is a separate entry', calls === 5)

clearRenderMemo()
calls = 0
for (let i = 0; i < 250; i++) memoizeRender(['k', i], compute)
const before = calls
memoizeRender(['k', 0], compute)
check('bounded: oldest entry evicted past the cap', calls === before + 1)
memoizeRender(['k', 249], compute)
check('bounded: newest entry kept', calls === before + 1)

console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exit(1)

export {}
