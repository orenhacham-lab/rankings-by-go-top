/**
 * Wave 9 public items: the home hero's proportions, the recoloured bands, the
 * product's name (Go Top SEO) and the sign-up fields.
 *
 * Source guards with comments stripped; every group ends with a MUTATION
 * CONTROL (the same predicate on a deliberately broken copy must fail).
 *
 * Run: npx tsx components/public/__qa__/w9-public.qa.ts
 */
import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { landingHe } from '../../../lib/i18n/public/landing-he'
import { landingEn } from '../../../lib/i18n/public/landing-en'
import { PUBLIC_LOCALES } from '../../../lib/i18n/locales'
import { landingEs } from '../../../lib/i18n/public/landing-es'
import { landingPtBR } from '../../../lib/i18n/public/landing-pt-BR'
import { landingFr } from '../../../lib/i18n/public/landing-fr'
import { landingIt } from '../../../lib/i18n/public/landing-it'
import { landingJa } from '../../../lib/i18n/public/landing-ja'
import { landingDe } from '../../../lib/i18n/public/landing-de'
import { landingNl } from '../../../lib/i18n/public/landing-nl'
import { landingPl } from '../../../lib/i18n/public/landing-pl'
import { landingKo } from '../../../lib/i18n/public/landing-ko'
import { engineSupportsCountry } from '../../../lib/ai-visibility/providers/scrapellm'

let pass = 0, fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) } else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const ROOT = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(join(ROOT, dir))) {
    const full = join(ROOT, dir, entry)
    if (entry === '__qa__' || entry === 'node_modules' || entry === '.next') continue
    if (statSync(full).isDirectory()) out.push(...walk(relative(ROOT, full)))
    else if (/\.(ts|tsx|txt|xml)$/.test(entry)) out.push(relative(ROOT, full))
  }
  return out
}
/** A CSS clamp(min, a rem + b vw, max) evaluated at a viewport width, in px. */
function clampAt(css: string, token: string, vw: number): number {
  const m = new RegExp(`--text-${token}: clamp\\(([\\d.]+)rem, ([\\d.]+)rem \\+ ([\\d.]+)vw, ([\\d.]+)rem\\);`).exec(css)
  if (!m) return NaN
  const [min, a, b, max] = m.slice(1).map(Number)
  return Math.min(max * 16, Math.max(min * 16, a * 16 + (b * vw) / 100))
}

function main() {
  console.log('A) the hero: proportions, the badge first, a clear check form and trial button')
  {
    const css = read('app/globals.css')
    const sizeOk = (c: string) => { const a = clampAt(c, 'hero', 1440), b = clampAt(c, 'hero', 390); return a >= 52 && a <= 56 && b >= 32 && b <= 34 }
    check(`A1: the headline is ${Math.round(clampAt(css, 'hero', 1440))}px at 1440 and ${Math.round(clampAt(css, 'hero', 390))}px at 390`, sizeOk(css))
    check('MUT: the old 76px headline fails A1', !sizeOk(css.replace('clamp(2rem, 1.4893rem + 2.0952vw, 3.5rem)', 'clamp(2.5rem, 1.6643rem + 3.4286vw, 4.75rem)')))
    const marketing = strip(read('components/public/marketing.tsx'))
    const landing = strip(read('components/public/LandingPage.tsx'))
    const form = strip(read('components/free-check/FreeCheckHeroForm.tsx'))
    const badgeOk = (m: string, l: string) => /prominent \? 'min-h-10[^']*text-copy font-bold sm:h-11[^']*sm:text-lead'/.test(m)
      && /border-contrast-ink bg-contrast-ink text-contrast/.test(m) && /<Eyebrow icon=\{Sparkles\} inverse prominent>\{copy\.hero\.eyebrow\}/.test(l)
    check('A2: the hero badge is a prominent solid pill (bigger, light on navy, bold)', badgeOk(marketing, landing))
    check('MUT: the small translucent badge back fails A2', !badgeOk(marketing, landing.replace('inverse prominent>', 'inverse>')))
    // A3 was the other way round until w11: a lit, ring-2, 64px check field held the
    // hero while the trial sat behind an "or" as a 56px outlined button. Five days of
    // Meta traffic produced one signup, so the trial is now the one filled primary and
    // the check is the compact second. What this pins is the ORDER and the weight.
    const primaryAt = (l: string) => l.indexOf('data-hero-primary')
    const secondaryAt = (l: string) => l.indexOf('data-hero-secondary')
    const ctaOk = (l: string, f: string) => primaryAt(l) > 0 && secondaryAt(l) > 0
      && primaryAt(l) < secondaryAt(l)
      && /data-hero-primary[\s\S]{0,200}h-16 px-9 text-section font-bold/.test(l)
      && /ctaSheen/.test(l)
      && !/variant="inverse" size="lg" arrow className="h-14 border-2 border-white\/60/.test(l)
      && /<FreeCheckHeroForm locale=\{locale\} tone="inverse" compact \/>/.test(l)
      && /inverse && compact && 'h-12 border-transparent/.test(f) && /max-w-2xl/.test(f)
    check('A3: the trial is the hero\'s one filled primary, the free check the compact second', ctaOk(landing, form))
    check('MUT: the check field first fails A3', !ctaOk(
      landing.replace('data-hero-primary', 'data-hero-zz-primary').replace('data-hero-secondary', 'data-hero-primary').replace('data-hero-zz-primary', 'data-hero-secondary'),
      form,
    ))
    check('MUT: the old outlined trial button behind an "or" fails A3', !ctaOk(
      landing.replace('data-hero-primary', 'variant="inverse" size="lg" arrow className="h-14 border-2 border-white/60'),
      form,
    ))
    check('MUT: a full-size check field in the second slot fails A3', !ctaOk(landing, form.replace("inverse && compact && 'h-12 border-transparent", "inverse && compact && 'h-16 border-transparent")))
    check('A4: the badge reads "automatic" in both languages', landingHe.hero.eyebrow === 'קידום אוטומטי בגוגל ובמנועי AI, במערכת אחת' && /^Automatic SEO for Google, Maps and AI answers/.test(landingEn.hero.eyebrow))
    const gapOk = (l: string) => /relative z-10 pt-12 sm:pt-16 lg:pt-20/.test(l) && !/-mt-(?:12|\[7\.5rem\])/.test(l)
    check('A5: the box after the hero has air above it (no overlap into the hero)', gapOk(landing))
    check('MUT: the glued overlap back fails A5', !gapOk(landing.replace('relative z-10 pt-12 sm:pt-16 lg:pt-20', 'relative z-10 -mt-12 lg:-mt-[7.5rem]')))
  }

  console.log('\nB) recoloured bands')
  {
    const landing = strip(read('components/public/LandingPage.tsx'))
    const about = strip(read('components/public/AboutPage.tsx'))
    const sec = (src: string, marker: string) => { const i = src.indexOf(marker); const s = src.lastIndexOf('<section', i); return src.slice(s, i + marker.length) }
    const homeOk = (l: string) => /bg-contrast/.test(sec(l, 'data-check-tone="dark"')) && /bg-contrast/.test(sec(l, 'data-features-tone="dark"')) && !/bandBrand/.test(l)
    check('B1: home "not sure yet" has the same ground as "everything in one place" (bg-contrast)', homeOk(landing))
    check('MUT: the cobalt band back fails B1', !homeOk(landing.replace('data-check-tone="dark"', 'data-check-tone="brand"').replace(/(<section className=")[^"]*(" data-check-tone="brand")/, '$1bandBrand$2')))
    const aboutOk = (a: string) => /bg-contrast/.test(sec(a, 'data-about-choose')) && /bg-contrast/.test(sec(a, 'data-about-gaps')) && /bg-canvas/.test(sec(a, 'data-final-cta')) && !/bandBrand/.test(a)
    check('B2: About "why choose" = the ground of "what was missing"; the close = the ground of "our approach" (canvas)', aboutOk(about))
    check('MUT: a navy close fails B2', !aboutOk(about.replace('bg-canvas py-20 text-center', 'bg-contrast py-20 text-center')))
  }

  console.log('\nC) the product name is Go Top SEO')
  {
    const SKIP = /(^|\/)(supabase|docs|scripts|node_modules)\//
    const files = [...walk('app'), ...walk('components'), ...walk('lib'), ...walk('public')].filter((f) => !SKIP.test(f) && !/^lib\/shopify\//.test(f))
    const OLD = /Rankings by Go Top/
    const allowed = (f: string, line: string) =>
      (/alternateName: \['Rankings by Go Top'\]/.test(line)) || (f === 'app/llms.txt/route.ts' || f === 'public/llms.txt') && /\(previously Rankings by Go Top\)/.test(line)
    const offenders = (name: string, src: string) => {
      const text = /\.(ts|tsx)$/.test(name) ? strip(src) : src
      return text.split('\n').filter((l) => OLD.test(l) && !allowed(name, l)).map((l) => `${name}: ${l.trim().slice(0, 80)}`)
    }
    const bad = files.flatMap((f) => offenders(f, read(f)))
    check(`C1: no customer-visible "Rankings by Go Top" in ${files.length} files (except the schema alternateName and the llms.txt "previously" line)`, bad.length === 0, bad.slice(0, 3).join(' | '))
    check('MUT: the old name put back into a page is caught', offenders('app/x.tsx', "export const t = 'Pricing - Rankings by Go Top'").length === 1)
    check('MUT: the allowed alternateName is not flagged', offenders('app/layout.tsx', "alternateName: ['Rankings by Go Top'],").length === 0)
    const lockups = ['components/layout/Sidebar.tsx', 'components/PublicNav.tsx', 'components/Footer.tsx', 'components/public/landing/HeroDemo.tsx'].map((f) => strip(read(f)))
    const lockOk = (l: string[]) => l.every((s) => !/>\s*by Go Top\s*</.test(s) && !/>Rankings</.test(s) && !/Rankings by /.test(s))
    check('C2: no "Rankings / by Go Top" logo text is left in the rail, the public nav, the footer or the demo', lockOk(lockups))
    check('MUT: a two-line "Rankings / by Go Top" lockup back is caught', !lockOk([...lockups, '<span>Rankings</span><span>by Go Top</span>']))
    const schema = strip(read('app/api/schema/route.ts')), layout = strip(read('app/layout.tsx')), llms = read('app/llms.txt/route.ts')
    // The product node moved out of the two surfaces and into one builder, so
    // that they describe ONE SoftwareApplication by one `@id` instead of two
    // anonymous literals (lib/seo/software-application.ts says why). C3 reads
    // the builder for the shape, and still reads both surfaces for the defect
    // it was written against: the agency named as the publisher.
    const software = strip(read('lib/seo/software-application.ts'))
    // The publisher used to be the agency, www.gotop.co.il, written out in
    // both files. That pointed the whole entity at a different organization
    // (lib/seo/organization.ts says why), so what C3 now requires is the
    // product's own node, referenced by the id both surfaces share. The
    // visible "מבית GO TOP" credit is a separate claim and C6 still holds it.
    const noAgencyPublisher = (s: string) => !/publisher:\s*\{[^}]*gotop\.co\.il/.test(s)
    const schemaOk = (s: string) => /name: 'Go Top SEO',\s*alternateName: \['Rankings by Go Top'\]/.test(s)
      && /publisher: BRAND_REF,\s*brand: BRAND_REF,/.test(s)
      && noAgencyPublisher(s)
    check('C3: schema — Go Top SEO with alternateName, publisher the product itself',
      schemaOk(software) && noAgencyPublisher(schema) && noAgencyPublisher(layout))
    check('C3b: both surfaces build that one node rather than their own',
      schema.includes('softwareApplicationSchema(') && layout.includes('softwareApplicationSchema('))
    check('MUT: the agency back as publisher fails C3',
      !schemaOk(software.replace(/publisher: BRAND_REF,/, "publisher: { '@type': 'Organization', name: 'GO TOP', url: 'https://www.gotop.co.il' },")))
    check('MUT: the old name as the schema name fails C3', !schemaOk(software.replace(/name: 'Go Top SEO',(\s*)alternateName/g, "name: 'Rankings by Go Top',$1alternateName")))
    check('MUT: a surface writing its own node again fails C3b',
      !layout.replace(/softwareApplicationSchema\(/g, 'x(').includes('softwareApplicationSchema('))
    // The line moved out of a `Name:` field when llms.txt stopped being a
    // second robots.txt and became Markdown (23.10.2026); what has to survive
    // is the former name, so somebody who searches it still finds us.
    check('C4: llms.txt still names "Go Top SEO (previously Rankings by Go Top)"', llms.includes('Go Top SEO (previously Rankings by Go Top)'))
    const shopify = [read('app/shopify/app/ConnectorHomeClient.tsx'), read('app/shopify/link/page.tsx')]
    check('C5: the two Shopify embedded screens read "Go Top SEO" (text only, English)', />Go Top SEO<\/h1>/.test(shopify[0]) && /create a Go Top SEO account/.test(shopify[1]))
    check('C6: the agency credit stays "מבית GO TOP" / "By GO TOP"', read('lib/i18n/public/he.ts').includes("credit: 'מבית GO TOP'") && read('lib/i18n/public/en.ts').includes("credit: 'By GO TOP'"))
  }

  console.log('\nD) sign-up: fields, matching passwords, metadata, the free-check claim and the email confirmation')
  {
    const src = strip(read('app/(auth)/signup/page.tsx'))
    const fieldsOk = (s: string) => /full_name: formData\.fullName\.trim\(\)/.test(s) && /company_name: formData\.company\.trim\(\)/.test(s) && /phone: formData\.phone\.trim\(\)/.test(s)
    check('D1: name, company and phone go into the signUp metadata', fieldsOk(src))

    // D1-a — THE CONFIRMATION FIELD IS GONE, ON PURPOSE. It guarded a typo in a
    // value the typist cannot see, and this one they can: the password field
    // carries its own show/hide control. A sixth field on a free trial costs
    // more than the typo it catches. If it ever comes back, it comes back with
    // a reason, not by accident.
    const noConfirm = (s: string) => !/confirmPassword/.test(s) && /showLabel=\{t\.showPassword\}/.test(s)
    check('D1-a: no confirm-password field, and the password is still revealable', noConfirm(src))
    check('MUT: a reinstated confirmation fails D1-a', !noConfirm(`${src}\nerror={fieldErrors.confirmPassword}`))

    // D1-b — what the trial costs, on the screen that asks for the commitment.
    // The home page says it beside both of its buttons; this screen said nothing.
    const noteOk = (s: string) => /data-signup-trial-note/.test(s) && /AUTH_LANDING\[lang\]\.hero\.trialNote/.test(s)
    check('D1-b: the trial note sits under the submit button, in the reader\'s own language', noteOk(src))
    check('MUT: dropping the note fails D1-b', !noteOk(src.replace('AUTH_LANDING[lang].hero.trialNote', "'x'")))
    check('MUT: no phone in the metadata fails D1', !fieldsOk(src.replace('phone: formData.phone.trim().slice(0, 30),', '')))
    const optionalOk = (s: string) => !/errors\.company/.test(s) && /companyOptional/.test(s)
    check('D2: the company is optional, the free check is not required', optionalOk(src) && !/free_check|freeCheck.*required/.test(src))
    check('MUT: a required company fails D2', !optionalOk(src.replace('return errors', "errors.company = 'x'\n    return errors")))
    const claimOk = (s: string) => /keepSeedClaim\(claimParam\)/.test(s) && /seedClaimDestination\(\)/.test(s) && /CLAIM_START_PATH/.test(s) && /if \(!authData\.session\)/.test(s) && /emailConfirmationRequired/.test(s) && /emailRedirectTo/.test(s) && /ensure-default/.test(s)
    check('D3: the free-check claim, the email confirmation and the default client are unchanged', claimOk(src))
    check('MUT: dropping the claim fails D3', !claimOk(src.replace('keepSeedClaim(claimParam)', 'void 0')))
    const dict = src.slice(src.indexOf('const SIGNUP_UI'), src.indexOf('} as const'))
    // One entry per language the form ships, derived from PUBLIC_LOCALES rather
    // than pinned at two — Spanish joined the form on 4 October 2026, and a
    // hard-coded 2 would have read that as a missing string.
    // A locale whose name carries a hyphen is a QUOTED key ('pt-BR': {), so both
    // spellings count: reading only the bare one made Portuguese invisible here
    // and turned every key into a phantom missing string.
    const langs = PUBLIC_LOCALES.filter((l) => dict.includes(`  ${l}: {`) || dict.includes(`  '${l}': {`)).length
    const keys = ['fullName', 'company', 'phone', 'phoneInvalid', 'fullNameInvalid']
    const both = langs >= 2 && keys.every((k) => (dict.match(new RegExp(`\\b${k}:`, 'g')) ?? []).length === langs)
    check(`D4: every new string exists in all ${langs} of the form's dictionaries`, both,
      keys.filter((k) => (dict.match(new RegExp(`\\b${k}:`, 'g')) ?? []).length !== langs).join(', '))
    check('MUT: a key missing from one language fails D4',
      !keys.every((k) => (dict.replace("phone: 'טלפון',", '').match(new RegExp(`\\b${k}:`, 'g')) ?? []).length === langs))
  }

  console.log('\nE) the cookie notice: the w9 shape, and the consent contract that replaced the accept-only flag')
  {
    const c = strip(read('components/CookieConsent.tsx'))
    // E1 USED TO PIN the single-button flag `cookie-consent-accepted`, read and
    // written in this component. That flag was the whole of the old consent
    // logic, and it was replaced on purpose: the notice offered no way to
    // refuse, so the click it stored is not consent under GDPR Art. 4(11) and
    // Google Tag Manager loaded regardless of it. What the guard protects now
    // is the contract that replaced it, in lib/consent/:
    //   - the decision is read from, and written to, the consent store, never
    //     to the legacy flag, which is cleared instead of honoured;
    //   - refusing is a button next to accepting, not a link or a second step;
    //   - every decision is reported to the audit log (Art. 7(1) proof).
    const store = strip(read('lib/consent/client-store.ts'))
    const contractOk = (comp: string, st: string) =>
      /clearLegacyConsent\(\)/.test(comp)
      // Accepting from the card grants analytics and not marketing, and the
      // action is computed rather than asserted: the Art. 49(1)(a) notice that
      // the marketing consent depends on does not fit on the card, so the card
      // cannot take that consent. CONSENT_WITHOUT_MARKETING in
      // lib/consent/categories.ts carries the reasoning, and
      // lib/consent/__qa__/transfer-risk-notice.qa.ts pins the wiring.
      && /decide\(actionForChoices\(CONSENT_WITHOUT_MARKETING/.test(comp)
      && /decide\('reject_all', CONSENT_DENIED\)/.test(comp)
      && /writeConsent\(action, next\)/.test(comp)
      // The decision has to be logged under the language it was READ in, so the
      // argument must be derived from the page rather than a constant. It used to
      // pin `isEnglish ? 'en' : 'he'` literally, which broke the moment a third
      // public language arrived; what matters is that a language is passed and
      // that it is not hard-coded.
      && /reportConsent\(record, (?!['"])[A-Za-z]/.test(comp)
      && /onClick=\{handleReject\}/.test(comp)
      // the legacy flag is only ever REMOVED, never read as a grant
      && /removeItem\(LEGACY_CONSENT_KEY\)/.test(st)
      && !/getItem\(LEGACY_CONSENT_KEY\)/.test(st)
      // storage that throws must read as "no decision", so the visitor is asked
      && /catch \{\n?\s*return null \/\/ storage blocked: no decision on record, so ask/.test(read('lib/consent/client-store.ts'))
    check('E1: the decision goes through the consent store, refusing is its own button, and every decision is logged', contractOk(c, store))
    check('MUT: dropping the reject button fails E1', !contractOk(c.replace('onClick={handleReject}', 'onClick={handleAccept}'), store))
    check('MUT: honouring the old accept-only flag as a grant fails E1',
      !contractOk(c, store.replace('window.localStorage.removeItem(LEGACY_CONSENT_KEY)', 'window.localStorage.getItem(LEGACY_CONSENT_KEY)')))
    check('MUT: dropping the audit-log report fails E1', !contractOk(c.replace(/reportConsent\(record, [^)]*\)/g, 'void 0'), store))
    check('MUT: logging every decision under one hard-coded language fails E1',
      !contractOk(c.replace(/reportConsent\(record, [^)]*\)/g, "reportConsent(record, 'he')"), store))
    check('E2: the popup is at the left in both languages (physical left-*, no start/end)', /left-24/.test(c) && /left-3\.5/.test(c) && !/\b(?:start|end)-\d/.test(c))

    // E3 — THE OWNER'S LAYOUT (16 Nov 2026): one wide Accept, then reject and
    // customize together on the row beneath it, each half its width.
    //
    // The two below are smaller in width, and 4px shorter than Accept, which the
    // owner asked for on 16 Nov 2026. Their TYPE comes from the same constant as
    // Accept's, and lib/consent/__qa__/consent-contract.qa.ts D1 pins that
    // equality and caps the height gap, because a reject set in smaller print is
    // the pattern regulators have fined for. This guard pins the geometry; that
    // one pins the floor under it. Both have to hold.
    const shapeOk = (s: string) =>
      /onClick=\{handleAccept\}\s*className=\{`\$\{compact \? COMPACT_BUTTON_ACCEPT : FULL_BUTTON_ACCEPT\}[^`]*w-full/.test(s)
      && /onClick=\{handleReject\}\s*className=\{`\$\{compact \? COMPACT_BUTTON : FULL_BUTTON\}[^`]*flex-1/.test(s)
      && /onClick=\{\(\) => setPanelOpen\(true\)\}\s*className=\{`\$\{compact \? COMPACT_BUTTON : FULL_BUTTON\}[^`]*flex-1/.test(s)
      // and refusing is still a <button> on the card, never a link
      && /<button\n\s*type="button"\n\s*onClick=\{handleReject\}/.test(s)
    check('E3: one wide Accept, with reject and customize as two buttons of equal size beneath it', shapeOk(c))
    check('MUT: demoting reject to a link fails E3',
      !shapeOk(c.replace(/<button\n(\s*)type="button"\n(\s*)onClick=\{handleReject\}/, '<a\n$1type="button"\n$2onClick={handleReject}')))
    check('MUT: a narrow Accept fails E3',
      !shapeOk(c.replace(/(onClick=\{handleAccept\}\s*className=\{`\$\{compact \? COMPACT_BUTTON_ACCEPT : FULL_BUTTON_ACCEPT\}[^`]*?)w-full/, '$1flex-1')))
    check('MUT: customize left as small print fails E3',
      !shapeOk(c.replace(/(onClick=\{\(\) => setPanelOpen\(true\)\}\s*className=\{`)\$\{compact \? COMPACT_BUTTON : FULL_BUTTON\}/, '$1${compact ? \'mt-1 text-overline\' : \'mt-2 text-caption\'}')))
  }

  // F — THE TWO LOGO ROWS NAME OTHER COMPANIES' PRODUCTS.
  //
  // Showing someone else's mark is using it. That is allowed as description and
  // stops being allowed the moment the page reads as a tie-up, so every locale
  // carries the sentence that says which one it is — and no locale may slide
  // back to "partners" or "integrations" wording in that line.
  console.log('\nF) the works-with rows describe, and never imply a tie-up')
  {
    const ALL = [
      ['he', landingHe], ['en', landingEn], ['es', landingEs], ['pt-BR', landingPtBR],
      ['fr', landingFr], ['it', landingIt], ['ja', landingJa], ['de', landingDe],
      ['nl', landingNl], ['pl', landingPl], ['ko', landingKo],
    ] as const
    check('F0: every public locale is covered here', ALL.length === PUBLIC_LOCALES.length,
      `${ALL.length} vs ${PUBLIC_LOCALES.length}`)
    const page = strip(read('components/public/LandingPage.tsx'))
    check('F1: the page renders the line, under both rows',
      /data-workswith-trademarks/.test(page) && /\{copy\.worksWith\.trademarks\}/.test(page))
    check('MUT: dropping the line from the page fails F1',
      !/\{copy\.worksWith\.trademarks\}/.test(page.replace('{copy.worksWith.trademarks}', '')))
    for (const [locale, copy] of ALL) {
      const tm = copy.worksWith.trademarks
      check(`F2 (${locale}): the line is written in this language and denies a tie-up`,
        tm.length > 40
        && /סימני המסחר|trademarks|marcas|marques|marchi|商標|Marken|handelsmerken|znakami towarowymi|상표/.test(tm)
        && /חסות|endorsement|patrocinio|patrocínio|parrainage|approvazione|推奨|Empfehlung|goedkeuring|rekomendacji|보증/.test(tm),
        tm.slice(0, 50))
      check(`F3 (${locale}): and the row itself does not call them partners`,
        !/שותפ|partner|socio|parceir|partenaire|提携先|Partnerschaft mit|samenwerkingspartner|partnerzy|파트너/i
          .test(`${copy.worksWith.checkLabel} ${copy.worksWith.publishLabel}`),
        `${copy.worksWith.checkLabel} | ${copy.worksWith.publishLabel}`)
    }
    // A named engine we cannot run for that market is a check we are
    // advertising and will not perform. Derived from the provider's own table,
    // not from a list copied here, so a change there moves this guard with it.
    const ENGINE_OF: Record<string, string> = {
      chatgpt: 'chatgpt', perplexity: 'perplexity', gemini: 'gemini',
      copilot: 'copilot', grok: 'grok',
    }
    const namedEnginesUnsupported = (names: readonly string[], country: string) =>
      names.map((n) => ENGINE_OF[n.toLowerCase().replace(/[^a-z]/g, '')])
        .filter((e): e is string => !!e)
        .filter((e) => !engineSupportsCountry(e, country))
    check('F4 (ja): the Japanese page names no engine we cannot check for a JP project',
      namedEnginesUnsupported(landingJa.worksWith.checkNames, 'JP').length === 0,
      namedEnginesUnsupported(landingJa.worksWith.checkNames, 'JP').join(', '))
    check('MUT: putting Gemini back on the Japanese page is caught',
      namedEnginesUnsupported([...landingJa.worksWith.checkNames, 'Gemini'], 'JP').length > 0)
    check('F5 (he): a market with no such limit still names them',
      namedEnginesUnsupported(landingHe.worksWith.checkNames, 'IL').length === 0
      && landingHe.worksWith.checkNames.includes('Gemini'))
  }

  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail > 0) process.exit(1)
}
main()

export {}
