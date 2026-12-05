/**
 * A CALL TO ACTION IN THE MIDDLE OF THE ARTICLE, NOT ONLY AT ITS END.
 *
 * Readers who leave at the second heading never see a closing card. This puts
 * the compact `gt-cta-inline` marker before the third `<h2>` (before the second
 * when the article has only two), at RENDER time: it covers every published
 * article with no write to the database. An article that already carries its
 * own `gt-cta-inline`, or a `gt-cta` placed before the insertion point, is left
 * alone (a closing `gt-cta` at the end does not count), and one with fewer than two
 * headings gets nothing (a short piece should not be interrupted).
 */
const H2_OPEN = /<h2\b/gi
const INLINE_MARK = /class\s*=\s*"[^"]*\bgt-cta-inline\b[^"]*"/i
// The closing `gt-cta` every auto-written article ends with must NOT count:
// it sits at the very end, which is exactly what this pass exists to complement.
const CTA_MARK = /class\s*=\s*"(?:[^"]*\s)?gt-cta(?:\s[^"]*)?"/i

export const INLINE_CTA_MARKER = '<div class="gt-cta-inline"></div>'

export function withInlineCta(sanitizedHtml: string): string {
  if (INLINE_MARK.test(sanitizedHtml)) return sanitizedHtml
  const starts = [...sanitizedHtml.matchAll(H2_OPEN)].map((m) => m.index as number)
  if (starts.length < 2) return sanitizedHtml
  const at = starts[Math.min(2, starts.length - 1)]
  const early = CTA_MARK.exec(sanitizedHtml)
  if (early && early.index < at) return sanitizedHtml
  return sanitizedHtml.slice(0, at) + INLINE_CTA_MARKER + sanitizedHtml.slice(at)
}
