import { Handshake } from 'lucide-react'
import { ButtonLink } from '@/components/public/marketing'
import type { PublicLocale } from '@/lib/i18n/locales'
import { AFFILIATES_COPY } from '@/lib/i18n/public/affiliates'
import { affiliatesHubHref } from '@/lib/articles/i18n'

/**
 * The calls to action of an article in the affiliate section.
 *
 * Those articles exist to recruit partners, so their calls to action send the
 * reader to the program's application form, not to the product's sign-up. The
 * words are the affiliate page's own (lib/i18n/public/affiliates.ts), so an
 * article can never promise a rate or a rule the program page does not state.
 */
function applyHref(locale: PublicLocale): string {
  return `${affiliatesHubHref(locale)}#affiliate-apply`
}

export function AffiliateArticleCta({ locale }: { locale: PublicLocale }) {
  const c = AFFILIATES_COPY[locale]
  return (
    <aside className="relative my-12 overflow-hidden rounded-card bg-contrast p-6 text-contrast-ink shadow-card sm:my-14 sm:p-9">
      <div className="relative max-w-2xl">
        <span className="mb-4 inline-flex h-7 items-center gap-2 rounded-pill border border-white/15 bg-white/5 px-3 text-caption font-semibold text-contrast-ink">
          <Handshake className="size-3.5 text-rail-tagline" aria-hidden="true" />
          {c.eyebrow}
        </span>
        <p className="text-title font-bold tracking-tight text-contrast-ink text-balance">{c.title} {c.accent}</p>
        <p className="mt-3 text-section font-normal text-contrast-ink/90 text-pretty">{c.subtitle}</p>
        <p className="mt-3 text-copy font-normal text-contrast-ink/70 text-pretty">{c.closeBody}</p>
        <div className="mt-7">
          <ButtonLink href={applyHref(locale)} size="lg">{c.apply}</ButtonLink>
        </div>
      </div>
    </aside>
  )
}

export function AffiliateArticleCtaInline({ locale }: { locale: PublicLocale }) {
  const c = AFFILIATES_COPY[locale]
  return (
    <aside className="my-10 flex flex-col gap-4 rounded-card border border-line border-s-4 border-s-action bg-action-soft p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <p className="text-section font-bold tracking-tight text-ink text-balance">{c.title} {c.accent}</p>
        <p className="mt-1.5 text-caption text-body text-pretty">{c.closeBody}</p>
      </div>
      <ButtonLink href={applyHref(locale)} size="md" className="shrink-0">{c.apply}</ButtonLink>
    </aside>
  )
}
