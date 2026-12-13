/**
 * WHERE DOES THE CPU FLOOR COME FROM? A MEASUREMENT, NOT A FEATURE.
 *
 * 27-30 Nov 2026: after the anonymous scraper was refused, page traffic fell
 * about 59% and Fluid Active CPU fell to 0.13-0.17 h a day, a floor that
 * visitors and crawlers alone do not explain (about 3,550 sampled requests at
 * roughly 65 ms is 0.06 h). Vercel does not attribute CPU to a route, so this
 * says it itself, in two cheap ways:
 *
 *  1. `measureCpu(label, fn)` wraps a background job and logs the process CPU
 *     it used (`process.cpuUsage()` delta) and its wall time. The instance may
 *     serve other requests at the same time, so the figure is an UPPER BOUND
 *     for the job; over many passes the minimum is close to the truth.
 *  2. `noteRequestForCpu(pathname)` counts requests by class per instance and
 *     writes ONE line every ten minutes with the CPU the whole instance used
 *     in that window, so CPU per request can be compared with the jobs above.
 *
 * It never changes a response, never throws, and costs one counter increment
 * and one clock read per request. Delete it once the floor is known.
 */

export type CpuClass = 'page' | 'api' | 'cron'

const WINDOW_MS = 10 * 60 * 1000

interface WindowState {
  startedAt: number
  cpuAtStart: number
  counts: Record<CpuClass, number>
}

const g = globalThis as unknown as { __cpuMeasureWindow?: WindowState }

function cpuMsNow(): number {
  const u = process.cpuUsage()
  return (u.user + u.system) / 1000
}

export function classifyPathForCpu(pathname: string): CpuClass {
  if (pathname.startsWith('/api/')) return pathname.includes('/cron') ? 'cron' : 'api'
  return 'page'
}

/** The line for a closed window, or null while the window is still open. Pure apart from the state argument. */
export function windowLine(state: WindowState, now: number, cpuNow: number): string | null {
  const elapsed = now - state.startedAt
  if (elapsed < WINDOW_MS) return null
  const n = state.counts
  return `[cpu-measure] window cpuMs=${Math.round(cpuNow - state.cpuAtStart)} wallMs=${Math.round(elapsed)} pages=${n.page} api=${n.api} cron=${n.cron}`
}

export function noteRequestForCpu(pathname: string, now: number = Date.now()): void {
  try {
    let w = g.__cpuMeasureWindow
    if (!w) w = g.__cpuMeasureWindow = { startedAt: now, cpuAtStart: cpuMsNow(), counts: { page: 0, api: 0, cron: 0 } }
    w.counts[classifyPathForCpu(pathname)]++
    if (now - w.startedAt >= WINDOW_MS) {
      const cpu = cpuMsNow()
      const line = windowLine(w, now, cpu)
      if (line) console.log(line)
      g.__cpuMeasureWindow = { startedAt: now, cpuAtStart: cpu, counts: { page: 0, api: 0, cron: 0 } }
    }
  } catch {
    // A measurement must never be the reason a page does not answer.
  }
}

/** Runs `fn` and logs its CPU and wall time. Always returns or throws exactly what `fn` does. */
export async function measureCpu<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let cpu0 = 0
  const t0 = Date.now()
  try { cpu0 = cpuMsNow() } catch { /* measurement only */ }
  try {
    return await fn()
  } finally {
    try {
      console.log(`[cpu-measure] job=${label} cpuMs=${Math.round(cpuMsNow() - cpu0)} wallMs=${Date.now() - t0}`)
    } catch { /* measurement only */ }
  }
}

/**
 * For a long body that must stay textually as it is (source guards locate it):
 * call `end()` as the last statement. If the body throws, no line is written,
 * which is acceptable for a measurement.
 */
export function startCpuJob(label: string): { end(): void; lap(step: string): void } {
  let cpu0 = 0
  let lapCpu = 0
  const t0 = Date.now()
  try { cpu0 = cpuMsNow(); lapCpu = cpu0 } catch { /* measurement only */ }
  return {
    // CPU since the previous lap (or the start): says WHICH step of a long pass is heavy. One line per step.
    lap(step: string) {
      try {
        const now = cpuMsNow()
        const d = Math.round(now - lapCpu)
        lapCpu = now
        if (d >= 500) console.log(`[cpu-measure] lap=${label}/${step} cpuMs=${d}`)
      } catch { /* measurement only */ }
    },
    end() {
      try {
        console.log(`[cpu-measure] job=${label} cpuMs=${Math.round(cpuMsNow() - cpu0)} wallMs=${Date.now() - t0}`)
      } catch { /* measurement only */ }
    },
  }
}
