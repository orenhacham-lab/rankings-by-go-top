import type { Metadata } from 'next'
import { buildArticleMetadata, buildArticleSchemas, getPublicArticle } from '@/lib/articles/server'
import { AFFILIATE_ARTICLE_PREFIX } from '@/lib/articles/i18n'
import { jsonForScriptTag } from '@/lib/content/public-article-html'

// An article of the affiliate section: its row's slug carries the prefix, its URL does not.
export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params
  return buildArticleMetadata(`${AFFILIATE_ARTICLE_PREFIX}${slug}`, 'pt-BR')
}

export default async function AffiliateArticleLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const dbSlug = `${AFFILIATE_ARTICLE_PREFIX}${slug}`
  const article = await getPublicArticle(dbSlug, 'pt-BR')
  const { breadcrumbSchema, articleSchema, faqSchema } = buildArticleSchemas(article, dbSlug, 'pt-BR')

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScriptTag(breadcrumbSchema) }} />
      {articleSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScriptTag(articleSchema) }} />
      )}
      {faqSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScriptTag(faqSchema) }} />
      )}
      {children}
    </>
  )
}
