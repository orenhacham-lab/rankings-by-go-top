// Runs the blog's own publish gates on a hand-written article and prints the verdict.
// Usage: npx tsx scripts/blog-stock/gate.ts scripts/blog-stock/articles/he.json
import { readFileSync, writeFileSync } from 'node:fs'
import { runQualityGate } from '../../lib/content/automation/quality-gate'
import { checkTruthLimits } from '../../lib/blog/auto/truth-limits'
import { withBodyLinks, checkBodyLinks } from '../../lib/blog/auto/body-links'
import { withArticleWidgets } from '../../lib/blog/auto/widgets'
import { sanitizePublicArticleHtml } from '../../lib/content/public-article-html'
import { extractFaqSchema } from '../../lib/articles/server'

const dir = process.argv[2]
const a = JSON.parse(readFileSync(`${dir}/meta.json`, 'utf8'))
a.html = readFileSync(`${dir}/body.html`, 'utf8').replace(/\n/g, '')
const file = `${dir}/final.json`
const q = runQualityGate({ title: a.title, content_html: a.html, slug: a.slug })
const t = checkTruthLimits({ title: a.title, metaDescription: a.metaDescription, html: a.html })
const linked = withBodyLinks(a.html, { locale: a.locale, internalTargets: [] })
const l = checkBodyLinks(linked)
const final = sanitizePublicArticleHtml(withArticleWidgets(linked))
const faq = extractFaqSchema(final, a.locale).length
console.log(JSON.stringify({ quality: q, truth: { ok: t.ok, failures: t.failures, samples: t.samples }, links: l, faqEntries: faq, finalLen: final.length, rawLen: a.html.length, words: (a.html.replace(/<[^>]+>/g,' ').match(/\S+/g)||[]).length }))
writeFileSync(`${dir}/final.html`, final)
export {}
