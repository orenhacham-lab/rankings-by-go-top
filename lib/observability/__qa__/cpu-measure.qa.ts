/**
 * QA — the CPU measurement (lib/observability/cpu-measure.ts).
 * Proved: classes, one line per ten-minute window with the counts, the job
 * wrapper returns/throws exactly what the job does and logs once, nothing
 * throws, the proxy and the cron route are wired. NOT proved: production CPU.
 */
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { classifyPathForCpu, noteRequestForCpu, measureCpu, startCpuJob, windowLine } from '@/lib/observability/cpu-measure'

let passed = 0
let failed = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; process.stdout.write(`  PASS ${name}\n`) } else { failed++; process.stdout.write(`  FAIL ${name}${detail ? ` — ${detail}` : ''}\n`) }
}
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

async function main() {
  check('A1 pages, api and cron paths are classified',
    classifyPathForCpu('/en/pricing') === 'page' && classifyPathForCpu('/api/projects/quota') === 'api' && classifyPathForCpu('/api/content/automation/cron') === 'cron')

  const logs: string[] = []
  const orig = console.log
  console.log = (...a: unknown[]) => { logs.push(a.join(' ')) }
  try {
    delete (globalThis as { __cpuMeasureWindow?: unknown }).__cpuMeasureWindow
    const t0 = 1_000_000
    noteRequestForCpu('/en', t0)
    noteRequestForCpu('/api/x', t0 + 1000)
    noteRequestForCpu('/api/content/automation/cron', t0 + 2000)
    const early = logs.length
    noteRequestForCpu('/en/features', t0 + 10 * 60 * 1000 + 1)
    check('B1 no line inside the window', early === 0)
    check('B2 one line when the window closes, with the counts', logs.length === 1 && /pages=2 api=1 cron=1/.test(logs[0]) && /^\[cpu-measure\] window cpuMs=\d+/.test(logs[0]), logs[0])
    noteRequestForCpu('/en', t0 + 10 * 60 * 1000 + 2)
    check('B3 the next window starts empty (no second line)', logs.length === 1)

    check('C1 the job wrapper returns the job value', (await measureCpu('x', async () => 42)) === 42)
    let thrown = ''
    try { await measureCpu('y', async () => { throw new Error('boom') }) } catch (e) { thrown = (e as Error).message }
    check('C2 it rethrows the job error and still logs', thrown === 'boom' && logs.some(l => /job=y cpuMs=\d+ wallMs=\d+/.test(l)))
    const jobLines = logs.filter(l => l.includes('job=x')).length
    check('C3 exactly one line per job', jobLines === 1, String(jobLines))
    check('D1 a missing pathname cannot throw', (() => { try { noteRequestForCpu(undefined as unknown as string); return true } catch { return false } })())
  } finally { console.log = orig }

  const pxy = strip(readFileSync('proxy.ts', 'utf8'))
  check('E1 the proxy counts every request, after the sample', /noteRequestForCpu\(pathname\)/.test(pxy) && pxy.indexOf('logRequestSample(request)') < pxy.indexOf('noteRequestForCpu(pathname)'))
  const cron = strip(readFileSync('app/api/content/automation/cron/route.ts', 'utf8'))
  check('E2 the cron pass starts and ends a measured job, with its body untouched',
    /after\(async \(\) => \{\s*\n\s*const cpuJob = startCpuJob\('automation-pass'\)/.test(cron) && /await runIsolatedWeeklySummaries\(\)\s*\n\s*cpuJob\.lap\('runIsolatedWeeklySummaries'\)\s*\n\s*cpuJob\.end\(\)\s*\n\s*\}\)\s*\n\s*return Response\.json\(\{ ok: true, accepted: true/.test(cron))
  const logs2: string[] = []
  const orig2 = console.log
  console.log = (...a: unknown[]) => { logs2.push(a.join(' ')) }
  try { const j = startCpuJob('k'); j.end() } finally { console.log = orig2 }
  check('C4 startCpuJob logs one line on end', logs2.length === 1 && /job=k cpuMs=\d+ wallMs=\d+/.test(logs2[0]), logs2.join('|'))

  // Mutation controls
  const src = readFileSync(join(__dirname, '..', 'cpu-measure.ts'), 'utf8')
  let n = 0
  async function mutant(needle: string, repl: string) {
    const next = src.replace(needle, repl)
    if (next === src) throw new Error(`mutation did not apply: ${needle}`)
    const to = join(__dirname, '..', `cpu-measure.mut${++n}.ts`)
    writeFileSync(to, next)
    try { return (await import(to)) as typeof import('@/lib/observability/cpu-measure') } finally { unlinkSync(to) }
  }
  const noRethrow = await mutant('return await fn()\n  } finally {', 'return await fn().catch(() => undefined as never)\n  } finally {')
  let swallowed = true
  try { await noRethrow.measureCpu('z', async () => { throw new Error('boom') }) } catch { swallowed = false }
  check('F1 swallowing the job error fails C2', swallowed)
  const noThrowGuard = await mutant('  } catch {\n    // A measurement must never be the reason a page does not answer.\n  }', '  } finally {}')
  let escaped = false
  try { noThrowGuard.noteRequestForCpu(undefined as unknown as string) } catch { escaped = true }
  check('F2 removing the catch lets an error escape, which D1 catches', escaped)
  const always = await mutant('if (elapsed < WINDOW_MS) return null', 'if (false) return null')
  check('F3 dropping the window test emits a line immediately, which B1 catches',
    always.windowLine({ startedAt: 0, cpuAtStart: 0, counts: { page: 1, api: 0, cron: 0 } }, 5, 0) !== null && windowLine({ startedAt: 0, cpuAtStart: 0, counts: { page: 1, api: 0, cron: 0 } }, 5, 0) === null)
  check('F4 removing the proxy call fails E1', !/noteRequestForCpu\(pathname\)/.test(pxy.replace('noteRequestForCpu(pathname)', '')))
}

main().then(() => {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
})

export {}
