/**
 * A CALL TO ACTION IN THE MIDDLE OF THE ARTICLE, NOT ONLY AT ITS END.
 *
 * Readers who leave at the second heading never see a closing card. This puts
 * the compact `gt-cta-inline` marker before the third `<h2>` (before the second
 * when the article has only two), at RENDER time: it covers every published
 * article with no write to the database. An article that already carries its
 * own `gt-cta` or `gt-cta-inline` is left alone, and one with fewer than two
 * headings gets nothing (a short piece should not be interrupted).
 */
const H2_OPEN = /<h2\b/gi
const OWN_CTA = /class\s*=\s*"[^"]*\bgt-cta(?:-inline)?\b[^"]*"/i

export const INLINE_CTA_MARKER = '<div class="gt-cta-inline"></div>'

export function withInlineCta(sanitizedHtml: string): string {
  if (OWN_CTA.test(sanitizedHtml)) return sanitizedHtml
  const starts = [...sanitizedHtml.matchAll(H2_OPEN)].map((m) => m.index as number)
  if (starts.length < 2) return sanitizedHtml
  const at = starts[Math.min(2, starts.length - 1)]
  return sanitizedHtml.slice(0, at) + INLINE_CTA_MARKER + sanitizedHtml.slice(at)
}
