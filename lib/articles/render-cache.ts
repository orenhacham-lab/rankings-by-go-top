/**
 * A small in-memory memo for the pure, CPU-heavy part of rendering a public
 * article (sanitise, link repair, heading ids, block split, reading time).
 *
 * Why: the article page is rendered per request because the plan cards depend
 * on the visitor's country and currency, so Vercel caches nothing. Measured in
 * the Vercel Functions view (12.12), article routes cost about 150 ms of
 * active CPU per request, about a third of the site's CPU. The text pipeline
 * is deterministic for a given article row, so a warm function instance can
 * reuse its result. Only that result is reused; the country and currency
 * lookups stay per request.
 *
 * The key carries the row's `updated_at` and the content length, so an edited
 * article is recomputed at once. The map is bounded and oldest-first.
 */
const MAX_ENTRIES = 200

const memo = new Map<string, unknown>()

export function memoizeRender<T>(parts: Array<string | number | null | undefined>, compute: () => T): T {
  const key = parts.map((p) => (p === null || p === undefined ? '' : String(p))).join('|')
  if (memo.has(key)) {
    const hit = memo.get(key) as T
    // Refresh recency so a hot article is not the one evicted.
    memo.delete(key)
    memo.set(key, hit)
    return hit
  }
  const value = compute()
  memo.set(key, value)
  if (memo.size > MAX_ENTRIES) {
    const oldest = memo.keys().next().value
    if (oldest !== undefined) memo.delete(oldest)
  }
  return value
}

/** For tests only. */
export function clearRenderMemo(): void {
  memo.clear()
}
