/**
 * The article design a Wix site can receive.
 *
 * Wix takes rich content (Ricos), not HTML: a styled box would turn into an
 * embedded HTML block that hides the text, so the "formatted" design is not
 * sent as boxes (see effectiveDesign in ./types.ts). What does survive is what
 * Ricos has a native node for: a quote block, a bullet list, and a text colour.
 * So, for a project that chose the formatted design:
 *   - the opening bold answer becomes a quote block headed "In short";
 *   - the key takeaways become a bold label and a bullet list, before the first section;
 *   - headings take the project's brand colour (applied in htmlToRicos).
 * No HTML node is ever produced here. Pure. The body is never changed in the
 * database; this runs on the way out, like the other designs.
 */
import { articlePalette } from './colors'
import { keyTakeaways } from './html'
import { ARTICLE_STYLE_LABELS, articleLanguage, type ArticleLanguage } from './labels'
import type { ArticleStyle } from './types'

export type WixDesign = { color: string; lang: ArticleLanguage }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** The design a Wix post gets, or null for the minimal design (the body goes out as it is). */
export function wixDesignFor(style: Pick<ArticleStyle, 'design' | 'brandColors'>, html: string): WixDesign | null {
  if (style.design !== 'formatted') return null
  return { color: articlePalette(style.brandColors).text, lang: articleLanguage(html) }
}

/** The body with its quote block and takeaways list; the same text, in shapes Ricos has nodes for. */
export function wixDesignHtml(html: string, design: WixDesign): string {
  const labels = ARTICLE_STYLE_LABELS[design.lang]
  let body = String(html ?? '')
  const takeaways = keyTakeaways(body)
  body = body.replace(/^\s*<p>\s*<strong>([\s\S]*?)<\/strong>\s*<\/p>/i, (_m, inner: string) =>
    `<blockquote><strong>${esc(labels.inBrief)}</strong><br>${inner}</blockquote>`)
  if (takeaways.length) {
    const block = `<p><strong>${esc(labels.takeaways)}</strong></p><ul>${takeaways.map((t) => `<li>${esc(unesc(t))}</li>`).join('')}</ul>`
    const at = body.search(/<nav\b|<h2\b/i)
    body = at >= 0 ? body.slice(0, at) + block + body.slice(at) : body + block
  }
  return body
}
