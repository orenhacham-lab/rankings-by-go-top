/** Run: npx tsx lib/articles/__qa__/affiliate-articles.qa.ts */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { AFFILIATE_ARTICLE_PREFIX, AFFILIATES_BREADCRUMB, affiliatesHubHref, articleHref, isAffiliateArticleSlug } from '../i18n'
import { PUBLIC_LOCALES } from '@/lib/i18n/locales'

let passed = 0, failed = 0
const check = (n: string, ok: boolean) => { if (ok) passed++; else { failed++; console.log('FAIL', n) } }
const root = path.resolve(__dirname, '../../..')
const src = (p: string) => readFileSync(path.join(root, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

// URLs
check('prefix detected', isAffiliateArticleSlug(`${AFFILIATE_ARTICLE_PREFIX}how-to-start`))
check('blog slug not affiliate', !isAffiliateArticleSlug('seo-for-small-business-step-by-step'))
check('he affiliate URL', articleHref('he', 'aff-how-to-start') === '/affiliates/how-to-start')
check('en affiliate URL', articleHref('en', 'aff-how-to-start') === '/en/affiliates/how-to-start')
check('pt-BR affiliate URL', articleHref('pt-BR', 'aff-x') === '/pt-BR/affiliates/x')
check('blog URL unchanged he', articleHref('he', 'abc') === '/articles/abc')
check('blog URL unchanged en', articleHref('en', 'abc') === '/en/articles/abc')
check('hub he', affiliatesHubHref('he') === '/affiliates')

// Every language has the route, a breadcrumb label, and the route asks for the affiliate section.
for (const l of PUBLIC_LOCALES) {
  const dir = l === 'he' ? 'app/(public)/affiliates/[slug]' : `app/(public)/${l}/affiliates/[slug]`
  check(`${l}: page exists`, existsSync(path.join(root, dir, 'page.tsx')))
  check(`${l}: layout exists`, existsSync(path.join(root, dir, 'layout.tsx')))
  if (existsSync(path.join(root, dir, 'page.tsx'))) {
    check(`${l}: page uses affiliates section`, src(`${dir}/page.tsx`).includes(`locale="${l}" slug={slug} section="affiliates"`))
    check(`${l}: layout reads prefixed slug`, src(`${dir}/layout.tsx`).includes('AFFILIATE_ARTICLE_PREFIX'))
  }
  check(`${l}: breadcrumb label`, !!AFFILIATES_BREADCRUMB[l])
}

// The blog never shows the section's rows.
const view = src('components/public/articles/ArticleView.tsx')
check('blog view refuses an affiliate slug', /isAffiliateArticleSlug\(slug\)\s*\?\s*null/.test(view))
check('blog index excludes the prefix', /\.not\('slug', 'like', `\$\{AFFILIATE_ARTICLE_PREFIX\}%`\)/.test(src('components/public/articles/ArticlesIndex.tsx')))
check('sitemap builds URLs with articleHref', src('app/sitemap.xml/route.ts').includes('articleHref('))
check('llms builds URLs with articleHref', src('app/llms.txt/route.ts').includes('articleHref('))
check('hub lists the section', src('components/public/AffiliatesPage.tsx').includes(".like('slug', `${AFFILIATE_ARTICLE_PREFIX}%`)"))

// Mutation control: an articleHref that ignores the prefix would put the row under /articles.
const naive = (l: 'en', s: string) => `/${l}/articles/${s}`
check('mutation: naive href fails', naive('en', 'aff-x') !== articleHref('en', 'aff-x'))

console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exit(1)
export {}
