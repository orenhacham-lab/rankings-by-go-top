import { createClient } from '@/lib/supabase/server'
import { articleHref } from '@/lib/articles/i18n'
import { LOCALE_PREFIX, enabledPublicLocales, normalizePublicLocale, publicLocaleEnabled, type PublicLocale } from '@/lib/i18n/locales'

interface Article {
  slug: string
  published_at: string
  /** Null until an article is edited; the sitemap then dates it by the edit. */
  updated_at: string | null
  locale: string
}

/**
 * A STATIC public/sitemap.xml USED TO SHADOW THIS ROUTE.
 *
 * A file in public/ is served before a route of the same path, so until it was
 * deleted (5 October 2026) every request for /sitemap.xml got a hand-written
 * file last touched on 30 September with five URLs in it: the home page, login,
 * articles, privacy and accessibility. Everything this route builds — pricing,
 * about, the six feature pages, the English tree, the whole Spanish tree, every
 * published article — was never submitted to Google at all, while the route
 * looked right in the repository. robots.txt points at this path, so there was
 * nothing else to notice.
 *
 * lib/i18n/__qa__/portuguese-public-site.qa.ts fails if the file comes back.
 *
 * WHAT IS DELIBERATELY NOT HERE: the legal pages. Every one of them, in every
 * language, is served `noindex, nofollow` (app/(legal)/*, and the translated
 * tree through components/public/TranslatedLegalPage.tsx). A sitemap is a list
 * of pages asking to be indexed, so listing a noindex page is a contradiction:
 * Search Console reports it as "Submitted URL marked noindex" and the crawl is
 * spent on a page we do not want in the index. The Hebrew and English trees
 * listed their four each until 5 October 2026; the Spanish tree never did,
 * which is what made the inconsistency visible. The documents stay reachable
 * from each language's own /sitemap page and from the footer, which is how a
 * reader is meant to find them. The guard below holds it.
 */
export async function GET() {
  const supabase = await createClient()

  // Fetch all published articles
  const { data: articles } = await supabase
    .from('articles')
    .select('slug, published_at, updated_at, locale')
    .eq('is_published', true)
    .order('published_at', { ascending: false })

  const baseUrl = 'https://www.gotopseo.com'
  const today = new Date().toISOString().split('T')[0]

  // Build static pages
  const staticPages = [
    {
      url: baseUrl,
      lastmod: today,
      changefreq: 'weekly',
      priority: '1.0',
    },
    {
      url: `${baseUrl}/free-check`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.9',
    },
    {
      url: `${baseUrl}/ai-crawlers`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/pricing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.9',
    },
    {
      url: `${baseUrl}/about`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/affiliates`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.6',
    },
    {
      url: `${baseUrl}/affiliates/affiliate-marketing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/affiliates/choosing-a-program`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/affiliates/for-seo-and-agencies`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/articles`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/sitemap`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.7',
    },
    // Hebrew feature pages, the hub above them first
    {
      url: `${baseUrl}/features`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/seo-geo-content-publishing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/google-organic-rank-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/google-maps-rank-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/ai-visibility-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/seo-geo-reports`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/keyword-research`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/site-health-fixes`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/competitor-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/search-console`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/solutions/businesses`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/solutions/agencies`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/solutions/wordpress`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/solutions/shopify`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/site-links`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/google-maps-posts`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/features/google-business-profile`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    // Hebrew comparison pages
    // The comparison index, the parent of the six comparison pages.
    {
      url: `${baseUrl}/compare`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/semrush`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/yoast`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/rankmath`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/surfer`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/brightlocal`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/writesonic`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/compare/booster`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    // Hebrew legal pages
    // English site root and equivalents
    {
      url: `${baseUrl}/en`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.9',
    },
    {
      url: `${baseUrl}/en/free-check`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/ai-crawlers`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/pricing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/about`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/affiliates`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.6',
    },
    {
      url: `${baseUrl}/en/affiliates/affiliate-marketing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/affiliates/choosing-a-program`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/affiliates/for-seo-and-agencies`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/articles`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.7',
    },
    // English feature pages, the hub above them first
    {
      url: `${baseUrl}/en/features`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/seo-geo-content-publishing`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/google-organic-rank-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/google-maps-rank-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/ai-visibility-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/seo-geo-reports`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/keyword-research`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/features/site-health-fixes`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/competitor-tracking`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/search-console`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/solutions/businesses`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/solutions/agencies`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/solutions/wordpress`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/solutions/shopify`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/site-links`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/google-maps-posts`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    {
      url: `${baseUrl}/en/features/google-business-profile`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.8',
    },
    // English comparison pages
    // The comparison index, the parent of the six comparison pages.
    {
      url: `${baseUrl}/en/compare`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/semrush`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/yoast`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/rankmath`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/surfer`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/brightlocal`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/writesonic`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    {
      url: `${baseUrl}/en/compare/booster`,
      lastmod: today,
      changefreq: 'monthly',
      priority: '0.7',
    },
    // English legal pages
  ]

  // A TRANSLATED TREE, only once it exists. While a language's flag is off its
  // pages answer 404 (app/(public)/es/layout.tsx, app/(public)/pt-BR/layout.tsx),
  // so listing them here would submit 404s to Google. Legal pages are not
  // listed: the whole legal tree is noindex.
  //
  // ONE list of paths for every translated language, because the trees are
  // mirrors: a page added to one and forgotten in another would otherwise be a
  // sitemap that disagrees with the hreflang built from the same mirror
  // (lib/seo/hreflang.ts).
  const translatedPaths: Array<{ path: string; changefreq: string; priority: string }> = [
    { path: '', changefreq: 'weekly', priority: '0.9' },
    { path: '/free-check', changefreq: 'monthly', priority: '0.8' },
    { path: '/ai-crawlers', changefreq: 'monthly', priority: '0.8' },
    { path: '/pricing', changefreq: 'monthly', priority: '0.8' },
    { path: '/about', changefreq: 'monthly', priority: '0.7' },
    { path: '/affiliates', changefreq: 'monthly', priority: '0.6' },
    { path: '/affiliates/affiliate-marketing', changefreq: 'monthly', priority: '0.7' },
    { path: '/affiliates/choosing-a-program', changefreq: 'monthly', priority: '0.7' },
    { path: '/affiliates/for-seo-and-agencies', changefreq: 'monthly', priority: '0.7' },
    { path: '/articles', changefreq: 'weekly', priority: '0.7' },
    { path: '/sitemap', changefreq: 'weekly', priority: '0.6' },
    // The hub above them, which the menu is named after.
    { path: '/features', changefreq: 'monthly', priority: '0.8' },
    { path: '/features/seo-geo-content-publishing', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/google-organic-rank-tracking', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/google-maps-rank-tracking', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/ai-visibility-tracking', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/seo-geo-reports', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/keyword-research', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/site-health-fixes', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/competitor-tracking', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/search-console', changefreq: 'monthly', priority: '0.7' },
    { path: '/solutions/businesses', changefreq: 'monthly', priority: '0.7' },
    { path: '/solutions/agencies', changefreq: 'monthly', priority: '0.7' },
    { path: '/solutions/wordpress', changefreq: 'monthly', priority: '0.7' },
    { path: '/solutions/shopify', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/site-links', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/google-maps-posts', changefreq: 'monthly', priority: '0.7' },
    { path: '/features/google-business-profile', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/semrush', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/yoast', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/rankmath', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/surfer', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/brightlocal', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/writesonic', changefreq: 'monthly', priority: '0.7' },
    { path: '/compare/booster', changefreq: 'monthly', priority: '0.7' },
  ]

  const treePages = (prefix: string) =>
    translatedPaths.map((p) => ({ url: `${baseUrl}${prefix}${p.path}`, lastmod: today, changefreq: p.changefreq, priority: p.priority }))

  // Every translated tree, from the one gate (lib/i18n/locales.ts). Hebrew and
  // English are the hand-written trees above, so they are not built from the
  // mirror; everything after them is. This used to be one `const` per language,
  // which is how a language gets a route tree and an hreflang set and no
  // sitemap entry.
  const TRANSLATED_LOCALES: readonly PublicLocale[] = ['es', 'pt-BR', 'fr', 'it', 'ja', 'de', 'nl', 'pl', 'ko']
  const translatedTreePages = enabledPublicLocales()
    .filter((l) => TRANSLATED_LOCALES.includes(l))
    .flatMap((l) => treePages(LOCALE_PREFIX[l]))

  // Build article entries.
  //
  // An article lives under the tree of the language it is written in
  // (`articles.locale`, migration 20261009180750): a Spanish article is at
  // /es/articles/<slug>, and listing every article under the Hebrew path — as
  // this did while the blog was Hebrew-only — would advertise URLs that 404
  // and leave every translated article out of the sitemap entirely. A language
  // whose tree is behind an off flag contributes nothing, exactly as its static
  // pages do.
  const articleLocaleEnabled = (locale: string) => {
    const normalized = normalizePublicLocale(locale)
    // An unrecognised value in the column is NOT a reason to drop the article:
    // the URL below falls back to the Hebrew tree for it, so the entry is still
    // a real page. An article is dropped only when its own language is off.
    return normalized === null ? true : publicLocaleEnabled(normalized)
  }

  const articleEntries = (articles || [])
    .filter((article: Article) => articleLocaleEnabled(article.locale))
    .map((article: Article) => ({
      url: `${baseUrl}${articleHref(normalizePublicLocale(article.locale) ?? 'he', article.slug)}`,
      // An edited article is dated by the edit: a crawler that has the page
      // already has no reason to come back for an unchanged lastmod, which is
      // exactly what a rewritten article needs it to do.
      lastmod: (article.updated_at || article.published_at)?.split('T')[0] || today,
      changefreq: 'monthly',
      priority: '0.7',
    }))

  // Combine all entries
  const allEntries = [...staticPages, ...translatedTreePages, ...articleEntries]

  // Build XML
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${allEntries
  .map(
    (entry) => `  <url>
    <loc>${entry.url}</loc>
    <lastmod>${entry.lastmod}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
