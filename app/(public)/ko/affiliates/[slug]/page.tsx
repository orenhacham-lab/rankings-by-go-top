import { ArticleView } from '@/components/public/articles/ArticleView'

export default async function AffiliateArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <ArticleView locale="ko" slug={slug} section="affiliates" />
}
