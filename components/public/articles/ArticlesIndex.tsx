import Link from 'next/link'
import Image from 'next/image'
import { ArrowLeft, FileText, Newspaper } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import EmptyState from '@/components/ui/EmptyState'
import { Footer } from '@/components/Footer'
import { Breadcrumbs } from '@/components/Breadcrumbs'
import { PublicNav } from '@/components/PublicNav'
import { PageHero, Section } from '@/components/public/marketing'
import { ArticlesPromo } from '@/components/public/ArticlesPromo'
import { AFFILIATE_ARTICLE_PREFIX, ARTICLES_COPY, articleHref, articlesIndexHref } from '@/lib/articles/i18n'
import { authorDisplayName } from '@/lib/articles/authors'
import { INTL_LOCALE, type PublicLocale } from '@/lib/i18n/locales'
import { buildArticlesIndexSchema } from '@/lib/articles/server'
import { jsonForScriptTag } from '@/lib/content/public-article-html'
import { canonicalizeHeadline, canonicalizeKnownTerms } from '@/lib/content/canonical-case'

interface Article {
  id: string
  slug: string
  title: string
  excerpt: string | null
  author: string | null
  published_at: string | null
  featured_image_url: string | null
  featured_image_alt: string | null
}

/**
 * The blog index of ONE language, rendered on the SERVER.
 *
 * `.eq('locale', locale)` is the whole multilingual contract on this screen: a
 * Spanish reader never sees the Hebrew library, and a language with nothing
 * published yet shows its own empty state rather than someone else's articles.
 *
 * The list used to be fetched in the browser, so the HTML served for the blog
 * index held three skeleton cards and no article titles or links — nothing for
 * a crawler that does not run JavaScript to follow into the articles. The query
 * is unchanged and still runs under RLS with the anon key.
 */
export async function ArticlesIndex({ locale }: { locale: PublicLocale }) {
  const copy = ARTICLES_COPY[locale]
  const supabase = await createClient()
  const { data } = await supabase
    .from('articles')
    .select('id, slug, title, excerpt, author, published_at, featured_image_url, featured_image_alt')
    .eq('is_published', true)
    .eq('locale', locale)
    // The affiliate section's articles have their own index, on the program page.
    .not('slug', 'like', `${AFFILIATE_ARTICLE_PREFIX}%`)
    .order('published_at', { ascending: false })
  // Same read-side casing repair the article page applies (lib/content/canonical-case.ts):
  // a card's title is the same string as the H1 it leads to.
  const articles: Article[] = (data ?? []).map((a) => ({
    ...a,
    title: canonicalizeHeadline(a.title),
    excerpt: a.excerpt ? canonicalizeKnownTerms(a.excerpt) : a.excerpt,
  }))

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {/* The index's own trail lives HERE, not in the articles layout.
          A layout wraps its whole segment, so from there this two-step trail was
          also rendered on every /articles/<slug> page, next to that page's own
          three-step trail — two BreadcrumbLists for one page, and the article's
          title in only one of them. Google picks one. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScriptTag(buildArticlesIndexSchema(locale)) }} />
      <PublicNav locale={locale} />

      <main className="flex-1">
        <PageHero
          compact
          before={<Breadcrumbs items={[{ label: copy.index.breadcrumb, href: articlesIndexHref(locale) }]} locale={locale} />}
          eyebrow={copy.index.eyebrow}
          title={copy.index.title}
          accent={copy.index.accent}
          subtitle={copy.index.subtitle}
        />

        <Section className="pt-10 sm:pt-12 lg:pt-14">
          {articles.length === 0 ? (
            <div className="rounded-card border border-line bg-surface shadow-card">
              <EmptyState icon={<Newspaper />} title={copy.index.empty} />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {articles.map((article) => (
                <Link
                  key={article.id}
                  href={articleHref(locale, article.slug)}
                  className="group rounded-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-action/20"
                >
                  <article className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition-[border-color,box-shadow] duration-150 ease-snappy group-hover:border-line-strong group-hover:shadow-pop">
                    {article.featured_image_url ? (
                      <div className="relative aspect-[16/9] w-full overflow-hidden bg-sunk">
                        <Image
                          src={article.featured_image_url}
                          alt={article.featured_image_alt || article.title}
                          fill
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                          className="object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex aspect-[16/9] w-full items-center justify-center bg-sunk text-muted" aria-hidden="true">
                        <FileText className="size-10" strokeWidth={1.5} />
                      </div>
                    )}

                    <div className="flex flex-1 flex-col p-5 sm:p-6">
                      <h2 className="mb-2 line-clamp-2 text-section font-semibold text-ink transition-colors duration-150 ease-snappy group-hover:text-action">
                        {article.title}
                      </h2>

                      {article.excerpt && (
                        <p className="mb-4 line-clamp-3 flex-1 text-copy text-body">
                          {article.excerpt}
                        </p>
                      )}

                      <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-4">
                        <div className="flex min-w-0 flex-col">
                          {article.author && (
                            <span className="truncate text-caption font-medium text-ink">
                              {authorDisplayName(article.author, locale)}
                            </span>
                          )}
                          {article.published_at && (
                            <span className="text-caption tabular-nums text-muted">
                              {new Date(article.published_at).toLocaleDateString(INTL_LOCALE[locale])}
                            </span>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-copy font-semibold text-action">
                          {copy.index.readMore}
                          <ArrowLeft className="size-4 ltr:-scale-x-100" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </article>
                </Link>
              ))}
            </div>
          )}

          {/* Software Promo Section */}
          <div className="mt-16 sm:mt-20">
            <ArticlesPromo copy={copy.promo} />
          </div>
        </Section>
      </main>
      <Footer locale={locale} />
    </div>
  )
}
