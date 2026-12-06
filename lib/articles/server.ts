/**
 * SERVER SIDE OF THE PUBLIC BLOG: metadata and JSON-LD, in every language.
 *
 * The page body is a client component (it reads Supabase from the browser), so
 * everything a crawler needs before JavaScript runs — title, description, Open
 * Graph, canonical, Article/Breadcrumb/FAQ schema — is produced here and
 * rendered by each locale's `layout.tsx`.
 *
 * This used to live, Hebrew-only, inside `app/(public)/articles/[slug]/layout.tsx`.
 * Four copies of it would have been four places to forget a fix, so the layouts
 * are now four thin files that pass their locale in.
 */
import { cache } from 'react'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { AFFILIATES_BREADCRUMB, ARTICLES_COPY, affiliatesHubHref, articleHref, articlesIndexHref, isAffiliateArticleSlug } from '@/lib/articles/i18n'
import { localeHomeHref, LOCALE_CONFIG, type PublicLocale } from '@/lib/i18n/locales'
import { getPublicDictionary } from '@/lib/i18n/getPublicDictionary'
import { articleAuthor, authorDisplayName } from '@/lib/articles/authors'
import { canonicalizeArticleHtml, canonicalizeHeadline, canonicalizeKnownTerms } from '@/lib/content/canonical-case'
import { BRAND_REF } from '@/lib/seo/organization'

export const SITE_URL = 'https://www.gotopseo.com'

/** The absolute URL of a path on the public site. */
export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path === '/' ? '' : path}`
}

export interface PublicArticle {
  title: string
  meta_title: string | null
  meta_description: string | null
  excerpt: string | null
  content: string
  featured_image_url: string | null
  featured_image_alt: string | null
  author: string | null
  published_at: string | null
  updated_at: string | null
}

/**
 * One published article of one language, or null.
 *
 * The `locale` filter is the same one the page body applies: a layout that
 * resolved the row by slug alone would emit English metadata for a Hebrew
 * article whose slug was typed under /en.
 *
 * `cache()` because three callers in one request want the same row — the
 * layout's metadata, its JSON-LD, and the page body, which is rendered on the
 * server now rather than fetched again from the browser.
 */
export const getPublicArticle = cache(async (slug: string, locale: PublicLocale): Promise<PublicArticle | null> => {
  const supabase = await createClient()
  const { data } = await supabase
    .from('articles')
    .select('title, meta_title, meta_description, excerpt, content, featured_image_url, featured_image_alt, author, published_at, updated_at')
    .eq('slug', slug)
    .eq('is_published', true)
    .eq('locale', locale)
    .single()

  const row = (data as PublicArticle | null) ?? null
  if (!row) return null
  // A product name is shown in the case the world writes it, whatever the row
  // holds: the articles published before 5 Nov 2026 carry the keyword exactly as
  // Keyword Planner returned it, in lower case, in the title and every heading.
  // Read-side only — nothing is written back (lib/content/canonical-case.ts).
  return {
    ...row,
    title: canonicalizeHeadline(row.title),
    meta_title: row.meta_title ? canonicalizeHeadline(row.meta_title) : row.meta_title,
    meta_description: row.meta_description ? canonicalizeKnownTerms(row.meta_description) : row.meta_description,
    excerpt: row.excerpt ? canonicalizeKnownTerms(row.excerpt) : row.excerpt,
    featured_image_alt: row.featured_image_alt ? canonicalizeKnownTerms(row.featured_image_alt) : row.featured_image_alt,
    content: canonicalizeArticleHtml(row.content),
  }
})

/**
 * The FAQ block of an article, as schema.org Questions.
 *
 * It reads the shape the articles are written in: an `<h2>` whose text is the
 * locale's "frequently asked questions" heading, then one `<p><strong>question</strong><br>answer</p>`
 * per entry. The heading text is per language, so the Hebrew-only match this
 * replaces found nothing in a Spanish article and silently emitted no FAQ.
 */
/** A question or an answer as a reader hears it: the words, without the markup. */
const plainText = (html: string): string =>
  (html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

export function extractFaqSchema(content: string, locale: PublicLocale): Array<{ '@type': string; name: string; acceptedAnswer: { '@type': string; text: string } }> {
  const faqSchema: Array<{ '@type': string; name: string; acceptedAnswer: { '@type': string; text: string } }> = []

  const heading = FAQ_HEADING[locale]
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const faqSectionMatch = content.match(new RegExp(`<h2[^>]*>[^<]*${escaped}[^<]*</h2>([\\s\\S]*?)(?=<h2|$)`, 'i'))
  if (!faqSectionMatch) return faqSchema

  const faqContent = faqSectionMatch[1]

  // Match each <p> containing <strong>question</strong><br>answer.
  //
  // Both captures run to their closing tag and are then stripped of markup,
  // rather than being "characters that are not `<`". The strict version lost a
  // whole entry the moment anything inline appeared inside the answer — and
  // things do appear there: `linkifyBareUrls` turns an address in an answer
  // into a link, and `withProductLinks` can link a term the answer used. The
  // entry did not degrade, it vanished, and with it the FAQ rich result.
  const pRegex = /<p[^>]*>\s*<strong[^>]*>([\s\S]*?)<\/strong>\s*<br\s*\/?>\s*([\s\S]*?)<\/p>/gi
  let match

  while ((match = pRegex.exec(faqContent)) !== null) {
    const question = plainText(match[1])
    const answer = plainText(match[2])

    if (question && answer) {
      faqSchema.push({
        '@type': 'Question',
        name: question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: answer,
        },
      })
    }
  }

  return faqSchema
}

/** The heading an article's FAQ section carries, per language. */
export const FAQ_HEADING: Record<PublicLocale, string> = {
  he: 'שאלות נפוצות',
  en: 'Frequently asked questions',
  es: 'Preguntas frecuentes',
  'pt-BR': 'Perguntas frequentes',
  fr: 'Questions fréquentes',
  ja: 'よくある質問',
  it: 'Domande frequenti',
  de: 'Häufige Fragen',
  nl: 'Veelgestelde vragen',
  pl: 'Najczęściej zadawane pytania',
  ko: '자주 묻는 질문',
}

const SITE_NAME = 'Go Top SEO'

/**
 * "<title> | Go Top SEO", unless the title already ends with the site's name.
 * A writer, or the article generator's own brand instruction, often puts the brand
 * in the title; appending it again shipped "… | Go Top SEO | Go Top SEO" to the tab,
 * the search result and the share card (the blog's first automatic article, 11 Oct
 * 2026). Matching is case-insensitive and ignores the separator and the spaces
 * around it, so "- go top seo" counts as the same ending.
 */
export function withSiteName(title: string): string {
  const already = new RegExp(`[|\\-–—:]?\\s*${SITE_NAME}\\s*$`, 'i').test(title)
  return already ? title.trim() : `${title} | ${SITE_NAME}`
}

/** Metadata for one article page. */
export async function buildArticleMetadata(slug: string, locale: PublicLocale): Promise<Metadata> {
  const article = await getPublicArticle(slug, locale)
  const copy = ARTICLES_COPY[locale]

  if (!article) {
    return {
      title: `${copy.article.notFoundTitle} | Go Top SEO`,
      description: copy.article.notFoundBody,
      robots: { index: false, follow: true },
    }
  }

  const description = article.meta_description || article.excerpt || article.title
  const url = absoluteUrl(articleHref(locale, slug))

  return {
    title: withSiteName(article.meta_title || article.title),
    description,
    openGraph: {
      title: article.title,
      description,
      url,
      type: 'article',
      locale: LOCALE_CONFIG[locale].ogLocale,
      ...(article.featured_image_url && {
        images: [
          {
            url: article.featured_image_url,
            alt: article.featured_image_alt || article.title,
          },
        ],
      }),
      ...(article.published_at && {
        publishedTime: article.published_at,
      }),
      ...(article.author && {
        authors: [authorDisplayName(article.author, locale)],
      }),
    },
    twitter: {
      card: 'summary_large_image',
      title: article.title,
      description,
      ...(article.featured_image_url && {
        images: [article.featured_image_url],
      }),
    },
    alternates: {
      // No `languages` here on purpose: each language's articles are written
      // for its own readers, not translated one-for-one, so there is no
      // counterpart URL to advertise. The listing pages carry the hreflang set.
      canonical: url,
    },
  }
}

/**
 * The JSON-LD of one article page: breadcrumbs, the Article itself, and the FAQ
 * when the article has one. Returns the blocks the layout renders.
 */
export function buildArticleSchemas(article: PublicArticle | null, slug: string, locale: PublicLocale) {
  const dict = getPublicDictionary(locale)
  const copy = ARTICLES_COPY[locale]
  const articleUrl = absoluteUrl(articleHref(locale, slug))

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: dict.breadcrumbs.home, item: absoluteUrl(localeHomeHref(locale)) },
      isAffiliateArticleSlug(slug)
        ? { '@type': 'ListItem', position: 2, name: AFFILIATES_BREADCRUMB[locale], item: absoluteUrl(affiliatesHubHref(locale)) }
        : { '@type': 'ListItem', position: 2, name: copy.index.breadcrumb, item: absoluteUrl(articlesIndexHref(locale)) },
      { '@type': 'ListItem', position: 3, name: article?.title || copy.index.breadcrumb, item: articleUrl },
    ],
  }

  const articleSchema = article
    ? {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: article.title,
        description: article.meta_description || article.excerpt,
        inLanguage: LOCALE_CONFIG[locale].lang,
        ...(article.featured_image_url && { image: article.featured_image_url }),
        // A Person whose url is the site root says nothing about who wrote
        // this. When the byline resolves to a profile, the url is the page
        // that actually describes them.
        ...(article.author && {
          author: {
            '@type': 'Person',
            name: articleAuthor(article.author)?.name[locale] ?? article.author,
            url: `${SITE_URL}${articleAuthor(article.author)?.href[locale] ?? ''}`,
            // A photograph is part of what makes an author checkable, so the
            // same file the box shows is the one Google is pointed at.
            ...(articleAuthor(article.author)?.photo && {
              image: `${SITE_URL}${articleAuthor(article.author)?.photo}`,
            }),
          },
        }),
        ...(article.published_at && { datePublished: article.published_at }),
        ...(article.updated_at && { dateModified: article.updated_at }),
        // THE PUBLISHER IS THE PRODUCT, BY REFERENCE, NOT THE AGENCY.
        //
        // Until 21 Nov 2026 this named GO TOP (https://www.gotop.co.il), the
        // separate marketing agency, as the publisher of every article —
        // while the Organization, SoftwareApplication and WebSite nodes on the
        // SAME page all point at `gotopseo.com/#organization`. An entity
        // resolver reading the page was told the articles belong to one
        // organization and the product to another, so everything the blog
        // earns accrued to the agency. lib/seo/organization.ts says why that
        // costs us reach; the fix there landed across the site and missed the
        // article pages. Named by @id, so the one node that describes us
        // (emitted by app/layout.tsx on every page) is the one that answers.
        publisher: BRAND_REF,
        mainEntityOfPage: { '@type': 'WebPage', '@id': articleUrl },
      }
    : null

  const faq = article?.content ? extractFaqSchema(article.content, locale) : []
  const faqSchema = faq.length > 0
    ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq }
    : null

  return { breadcrumbSchema, articleSchema, faqSchema }
}

/** JSON-LD for the listing page of one language. */
export function buildArticlesIndexSchema(locale: PublicLocale) {
  const dict = getPublicDictionary(locale)
  const copy = ARTICLES_COPY[locale]
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: dict.breadcrumbs.home, item: absoluteUrl(localeHomeHref(locale)) },
      { '@type': 'ListItem', position: 2, name: copy.index.breadcrumb, item: absoluteUrl(articlesIndexHref(locale)) },
    ],
  }
}
