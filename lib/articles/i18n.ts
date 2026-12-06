/**
 * THE PUBLIC BLOG, IN EVERY LANGUAGE THE SITE HAS.
 *
 * The blog used to be Hebrew only: `app/(public)/articles` read the `articles`
 * table and rendered it, while the other languages' /articles were hand-written
 * "coming soon" pages with no list, no `[slug]` route and no way to publish.
 *
 * Adding a copy of those two pages per language would have meant one copy of
 * the same query, the same card grid, the same table of contents and the same
 * JSON-LD — four places for a fix to be forgotten. Instead the two pages are
 * one component each (`components/public/articles/`), and the words they
 * differ by live here, one entry per `PublicLocale`, so a new language is a new
 * entry and the compiler asks for it.
 *
 * `articles.locale` (migration 20261009180750) is what ties a row to an entry:
 * each locale's blog lists only rows written in that language.
 */
import type { PublicLocale } from '@/lib/i18n/locales'
import { authHref } from '@/lib/i18n/auth-href'
import type { ArticlesPromoCopy } from '@/components/public/ArticlesPromo'

export interface ArticlesCopy {
  /** The /articles listing. */
  index: {
    eyebrow?: string
    title: string
    /** Rendered in the accent colour after `title`, Hebrew only today. */
    accent?: string
    subtitle: string
    breadcrumb: string
    empty: string
    readMore: string
  }
  /** One article. */
  article: {
    notFoundTitle: string
    notFoundBody: string
    backToArticles: string
    backHome: string
    toc: string
    /** "5 min read", under the title. */
    readingTime: (minutes: number) => string
    updated: string
    /** The author box under the article. */
    aboutAuthor: string
    aboutAuthorLink: string
  }
  /** The components an article embeds with `<div class="gt-plans|gt-cta">`
   *  (lib/articles/widgets.ts). */
  widgets: {
    plans: {
      perMonth: string
      popular: string
      cta: string
      noCard: string
      allPlans: string
    }
    cta: {
      title: string
      /** One sentence on what the product is, for a reader who arrived from search. */
      pitch: string
      body: string
      primary: string
      secondary: string
    }
  }
  /** The software block under both pages. */
  promo: ArticlesPromoCopy
}

/** `/articles` in this locale. Hebrew is the bare root, as everywhere else. */
export function articlesIndexHref(locale: PublicLocale): string {
  return locale === 'he' ? '/articles' : `/${locale}/articles`
}

/**
 * Articles written to recruit affiliates live in the same `articles` table as
 * the blog, told apart by this slug prefix: no column, no migration. A row whose
 * slug starts with it is served at /<locale>/affiliates/<rest> and nowhere under
 * /articles, so the blog index, the blog URLs and these never compete.
 */
export const AFFILIATE_ARTICLE_PREFIX = 'aff-'

export function isAffiliateArticleSlug(slug: string): boolean {
  return slug.startsWith(AFFILIATE_ARTICLE_PREFIX)
}

export function affiliatesHubHref(locale: PublicLocale): string {
  return locale === 'he' ? '/affiliates' : `/${locale}/affiliates`
}

/** The public URL of an article, from its database slug. */
export function articleHref(locale: PublicLocale, slug: string): string {
  if (isAffiliateArticleSlug(slug)) {
    return `${affiliatesHubHref(locale)}/${slug.slice(AFFILIATE_ARTICLE_PREFIX.length)}`
  }
  return `${articlesIndexHref(locale)}/${slug}`
}

/** Breadcrumb label of the affiliate hub, per language. */
export const AFFILIATES_BREADCRUMB: Record<PublicLocale, string> = {
  he: 'תוכנית השותפים',
  en: 'Affiliate program',
  es: 'Programa de afiliados',
  'pt-BR': 'Programa de afiliados',
  fr: "Programme d'affiliation",
  it: 'Programma di affiliazione',
  ja: 'アフィリエイトプログラム',
  de: 'Partnerprogramm',
  nl: 'Partnerprogramma',
  pl: 'Program partnerski',
  ko: '제휴 프로그램',
}

export const ARTICLES_COPY: Record<PublicLocale, ArticlesCopy> = {
  he: {
    index: {
      eyebrow: 'בלוג Go Top SEO',
      title: 'מאמרים, מדריכים',
      accent: 'ותובנות',
      subtitle: 'תכנים מקצועיים בנושאי קידום אתרים, נראות ב-AI, שיווק דיגיטלי וטכנולוגיה — מהצוות של Go Top.',
      breadcrumb: 'מאמרים',
      empty: 'בקרוב יפורסמו כאן מאמרים חדשים.',
      readMore: 'לקריאת המאמר',
    },
    article: {
      notFoundTitle: 'מאמר לא נמצא',
      notFoundBody: 'המאמר שחיפשת אינו קיים או הוסר',
      backToArticles: 'חזור למאמרים',
      backHome: 'חזור לעמוד הבית',
      toc: 'תוכן עניינים',
      readingTime: (m) => `${m} דקות קריאה`,
      updated: 'עודכן',
      aboutAuthor: 'על הכותב',
      aboutAuthorLink: 'עוד על Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'לחודש',
        popular: 'הנבחרת',
        cta: 'התחילו 7 ימי ניסיון בחינם',
        noCard: 'בלי כרטיס אשראי. אפשר לבטל בכל רגע.',
        allPlans: 'לכל הפרטים בעמוד המחירים',
      },
      cta: {
        title: 'רוצים לראות את זה על האתר שלכם?',
        pitch: 'Go Top SEO היא מערכת קידום לבעלי עסקים: היא עוקבת אחרי המיקומים שלכם בגוגל, בודקת אם ChatGPT, Gemini ו-Google AI מזכירים את העסק, מוצאת תיקונים טכניים באתר, וכותבת ומפרסמת מאמרים ישירות לאתר.',
        body: 'שבעה ימי ניסיון חינם, בלי כרטיס אשראי: חיבור האתר, מחקר מילות מפתח, בדיקת נראות ב-AI, ומאמר ראשון שנכתב ומתפרסם.',
        primary: 'התחילו 7 ימי ניסיון בחינם',
        secondary: 'או הריצו בדיקה חינמית לאתר',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['עקבו אחר הדירוגים שלכם', 'בגוגל, מתי שתרצו'],
      body: 'מערכת מקצועית למעקב מיקומים בגוגל אורגני וגוגל מפות. סריקה ידנית בכל רגע וסריקה אוטומטית חודשית, דוחות מפורטים ותמיכה אישית בעברית.',
      signup: { label: 'התחילו ניסיון חינם', href: authHref('signup', 'he') },
      pricing: { label: 'צפו במחירים', href: '/pricing' },
      stats: [
        { num: '1000+', label: 'מילות מפתח' },
        { num: '2', label: 'מנועי דירוג (Google + Maps)' },
        { num: '100%', label: 'בעברית' },
        { num: '7 ימים', label: 'ניסיון חינם' },
      ],
      features: [
        { title: 'גוגל אורגני', desc: 'מעקב אחר דירוגים בעמודי 1-2 בגוגל עם תוצאות מדויקות' },
        { title: 'גוגל מפות', desc: 'מעקב לפי מיקום גיאוגרפי מדויק — עיר, מיקוד, נקודת ציון' },
        { title: 'דוחות מקצועיים', desc: 'יצוא דוחות PDF ו-Excel עם מגמות, השוואות וניתוח מתקדם' },
      ],
    },
  },
  en: {
    index: {
      title: 'Articles',
      subtitle: 'Guides and insights on Google rank tracking, SEO and AI visibility',
      breadcrumb: 'Articles',
      empty: 'New articles are on the way.',
      readMore: 'Read the article',
    },
    article: {
      notFoundTitle: 'Article not found',
      notFoundBody: 'The article you were looking for does not exist or was removed',
      backToArticles: 'Back to articles',
      backHome: 'Back to home',
      toc: 'Table of contents',
      readingTime: (m) => `${m} min read`,
      updated: 'Updated',
      aboutAuthor: 'About the author',
      aboutAuthorLink: 'More about Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'per month',
        popular: 'Most chosen',
        cta: 'Start a 7-day free trial',
        noCard: 'No credit card. Cancel any time.',
        allPlans: 'See everything on the pricing page',
      },
      cta: {
        title: 'Want to see this on your own site?',
        pitch: 'Go Top SEO is an SEO system for business owners: it tracks your Google rankings, checks whether ChatGPT, Gemini and Google AI mention your business, finds technical fixes on your site, and writes and publishes articles straight to it.',
        body: 'Seven days free, no card: connect the site, get the keyword research, run the AI visibility check, and have the first article written and published.',
        primary: 'Start a 7-day free trial',
        secondary: 'Or run a free check on your site',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Track Your Rankings', 'in Google, Whenever You Need'],
      body: 'Professional platform for tracking your Google organic and Google Maps rankings. Scan on demand whenever you need, or automatically once a month. Detailed reports, trend tracking and personal support.',
      signup: { label: 'Start Free Trial', href: '/en/signup' },
      pricing: { label: 'View Pricing', href: '/en/pricing' },
      stats: [
        { num: '1000+', label: 'Keywords' },
        { num: '2', label: 'Ranking Engines (Google + Maps)' },
        { num: 'AI', label: 'Visibility Tracking' },
        { num: '7 days', label: 'Free Trial' },
      ],
      features: [
        { title: 'Google Organic', desc: 'Track rankings on pages 1-2 of Google with accurate results' },
        { title: 'Google Maps', desc: 'Track your position by geographic location - city, zip, landmark' },
        { title: 'Professional Reports', desc: 'Export PDF and Excel reports with trends, comparisons and advanced analysis' },
      ],
    },
  },
  es: {
    index: {
      title: 'Artículos',
      subtitle: 'Guías y análisis sobre el seguimiento de posiciones en Google, SEO y visibilidad en IA',
      breadcrumb: 'Artículos',
      empty: 'Pronto publicaremos artículos aquí.',
      readMore: 'Leer el artículo',
    },
    article: {
      notFoundTitle: 'Artículo no encontrado',
      notFoundBody: 'El artículo que buscas no existe o fue retirado',
      backToArticles: 'Volver a los artículos',
      backHome: 'Volver al inicio',
      toc: 'Índice',
      readingTime: (m) => `${m} min de lectura`,
      updated: 'Actualizado',
      aboutAuthor: 'Sobre el autor',
      aboutAuthorLink: 'Más sobre Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'al mes',
        popular: 'El más elegido',
        cta: 'Empieza 7 días gratis',
        noCard: 'Sin tarjeta. Puedes cancelar cuando quieras.',
        allPlans: 'Todos los detalles en la página de precios',
      },
      cta: {
        title: '¿Quieres verlo en tu propia web?',
        pitch: 'Go Top SEO es un sistema de SEO para dueños de negocios: sigue tus posiciones en Google, comprueba si ChatGPT, Gemini y Google AI mencionan tu negocio, encuentra correcciones técnicas en tu web y escribe y publica artículos directamente en ella.',
        body: 'Siete días gratis, sin tarjeta: conecta la web, recibe la investigación de palabras clave, haz la comprobación de visibilidad en IA y publica el primer artículo.',
        primary: 'Empieza 7 días gratis',
        secondary: 'O haz una comprobación gratuita de tu web',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Sigue tus posiciones', 'en Google cuando lo necesites'],
      body: 'Plataforma profesional para seguir tus posiciones en Google orgánico y en Google Maps. Lanza un análisis cuando quieras, o deja que se ejecute solo una vez al mes. Informes detallados, seguimiento de tendencias y soporte personal.',
      signup: { label: 'Empezar la prueba gratuita', href: authHref('signup', 'es') },
      pricing: { label: 'Ver precios', href: '/es/pricing' },
      stats: [
        { num: '1000+', label: 'Palabras clave' },
        { num: '2', label: 'Motores de posición (Google + Maps)' },
        { num: 'IA', label: 'Seguimiento de visibilidad' },
        { num: '7 días', label: 'De prueba gratuita' },
      ],
      features: [
        { title: 'Google orgánico', desc: 'Sigue tus posiciones en las páginas 1 y 2 de Google con resultados precisos' },
        { title: 'Google Maps', desc: 'Sigue tu posición por ubicación: ciudad, código postal o punto de referencia' },
        { title: 'Informes profesionales', desc: 'Exporta informes en PDF y Excel con tendencias, comparativas y análisis avanzado' },
      ],
    },
  },
  'pt-BR': {
    index: {
      title: 'Artigos',
      subtitle: 'Guias e análises sobre o acompanhamento de posições no Google, SEO e visibilidade em IA',
      breadcrumb: 'Artigos',
      empty: 'Em breve publicaremos artigos aqui.',
      readMore: 'Ler o artigo',
    },
    article: {
      notFoundTitle: 'Artigo não encontrado',
      notFoundBody: 'O artigo que você procura não existe ou foi removido',
      backToArticles: 'Voltar aos artigos',
      backHome: 'Voltar ao início',
      toc: 'Índice',
      readingTime: (m) => `${m} min de leitura`,
      updated: 'Atualizado',
      aboutAuthor: 'Sobre o autor',
      aboutAuthorLink: 'Mais sobre a Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'por mês',
        popular: 'O mais escolhido',
        cta: 'Comece 7 dias grátis',
        noCard: 'Sem cartão de crédito. Cancele quando quiser.',
        allPlans: 'Todos os detalhes na página de preços',
      },
      cta: {
        title: 'Quer ver isso no seu próprio site?',
        pitch: 'O Go Top SEO é um sistema de SEO para donos de negócios: acompanha suas posições no Google, verifica se o ChatGPT, o Gemini e o Google AI mencionam seu negócio, encontra correções técnicas no site e escreve e publica artigos diretamente nele.',
        body: 'Sete dias grátis, sem cartão: conecte o site, receba a pesquisa de palavras-chave, rode a verificação de visibilidade em IA e publique o primeiro artigo.',
        primary: 'Comece 7 dias grátis',
        secondary: 'Ou rode uma verificação gratuita do seu site',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Acompanhe suas posições', 'no Google quando precisar'],
      body: 'Plataforma profissional para acompanhar suas posições no Google orgânico e no Google Maps. Faça uma análise quando quiser, ou deixe que ela rode sozinha uma vez por mês. Relatórios detalhados, acompanhamento de tendências e suporte pessoal.',
      signup: { label: 'Começar o teste grátis', href: authHref('signup', 'pt-BR') },
      pricing: { label: 'Ver preços', href: '/pt-BR/pricing' },
      stats: [
        { num: '1000+', label: 'Palavras-chave' },
        { num: '2', label: 'Mecanismos de posição (Google + Maps)' },
        { num: 'IA', label: 'Acompanhamento de visibilidade' },
        { num: '7 dias', label: 'De teste grátis' },
      ],
      features: [
        { title: 'Google orgânico', desc: 'Acompanhe suas posições nas páginas 1 e 2 do Google com resultados precisos' },
        { title: 'Google Maps', desc: 'Acompanhe sua posição por local: cidade, CEP ou ponto de referência' },
        { title: 'Relatórios profissionais', desc: 'Exporte relatórios em PDF e Excel com tendências, comparativos e análise avançada' },
      ],
    },
  },
  fr: {
    index: {
      title: 'Articles',
      subtitle: 'Guides et analyses sur le suivi de position dans Google, le référencement naturel et la visibilité dans les IA',
      breadcrumb: 'Articles',
      empty: 'Des articles seront publiés ici très bientôt.',
      readMore: 'Lire l\u2019article',
    },
    article: {
      notFoundTitle: 'Article introuvable',
      notFoundBody: 'L\u2019article que vous cherchez n\u2019existe pas ou a été retiré',
      backToArticles: 'Retour aux articles',
      backHome: 'Retour à l\u2019accueil',
      toc: 'Sommaire',
      readingTime: (m) => `${m} min de lecture`,
      updated: 'Mis à jour',
      aboutAuthor: 'À propos de l\u2019auteur',
      aboutAuthorLink: 'En savoir plus sur Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'par mois',
        popular: 'Le plus choisi',
        cta: 'Commencez 7 jours gratuits',
        noCard: 'Sans carte bancaire. Annulable à tout moment.',
        allPlans: 'Tous les détails sur la page des tarifs',
      },
      cta: {
        title: 'Vous voulez voir cela sur votre propre site ?',
        pitch: 'Go Top SEO est un système de référencement pour les entreprises : il suit vos positions sur Google, vérifie si ChatGPT, Gemini et Google AI mentionnent votre entreprise, trouve les corrections techniques de votre site, et rédige et publie des articles directement dessus.',
        body: 'Sept jours gratuits, sans carte bancaire : connectez le site, recevez la recherche de mots-clés, lancez la vérification de visibilité dans les IA, et faites écrire et publier le premier article.',
        primary: 'Commencez 7 jours gratuits',
        secondary: 'Ou lancez une vérification gratuite de votre site',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Suivez vos positions', 'dans Google quand vous en avez besoin'],
      body: 'Plateforme professionnelle pour suivre vos positions dans Google organique et dans Google Maps. Lancez une analyse quand vous le souhaitez, ou laissez-la s\u2019exécuter seule une fois par mois. Rapports détaillés, suivi des tendances et accompagnement personnel.',
      signup: { label: 'Commencer l\u2019essai gratuit', href: authHref('signup', 'fr') },
      pricing: { label: 'Voir les tarifs', href: '/fr/pricing' },
      stats: [
        { num: '1000+', label: 'Mots-clés' },
        { num: '2', label: 'Moteurs de position (Google + Maps)' },
        { num: 'IA', label: 'Suivi de visibilité' },
        { num: '7 jours', label: 'D\u2019essai gratuit' },
      ],
      features: [
        { title: 'Google organique', desc: 'Suivez vos positions sur les pages 1 et 2 de Google avec des résultats précis' },
        { title: 'Google Maps', desc: 'Suivez votre position par lieu : ville, code postal ou point de repère' },
        { title: 'Rapports professionnels', desc: 'Exportez des rapports PDF et Excel avec tendances, comparatifs et analyse avancée' },
      ],
    },
  },
  it: {
    index: {
      title: 'Articoli',
      subtitle: 'Guide e analisi sul monitoraggio delle posizioni su Google, sulla SEO e sulla visibilità nelle IA',
      breadcrumb: 'Articoli',
      empty: 'Qui verranno pubblicati articoli molto presto.',
      readMore: 'Leggi l\u2019articolo',
    },
    article: {
      notFoundTitle: 'Articolo non trovato',
      notFoundBody: 'L\u2019articolo cercato non esiste oppure è stato rimosso',
      backToArticles: 'Torna agli articoli',
      backHome: 'Torna alla home',
      toc: 'Indice',
      readingTime: (m) => `${m} min di lettura`,
      updated: 'Aggiornato',
      aboutAuthor: 'Informazioni sull\u2019autore',
      aboutAuthorLink: 'Scopri di più su Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'al mese',
        popular: 'Il più scelto',
        cta: 'Inizia 7 giorni gratuiti',
        noCard: 'Senza carta di credito. Annullabile in qualsiasi momento.',
        allPlans: 'Tutti i dettagli nella pagina dei prezzi',
      },
      cta: {
        title: 'Desidera vedere tutto questo sul proprio sito?',
        pitch: 'Go Top SEO è un sistema SEO per chi ha un\'attività: monitora le posizioni su Google, verifica se ChatGPT, Gemini e Google AI citano la sua attività, individua le correzioni tecniche del sito e scrive e pubblica articoli direttamente sul sito.',
        body: 'Sette giorni gratuiti, senza carta di credito: basta collegare il sito, ricevere la ricerca delle parole chiave, avviare il controllo di visibilità nelle IA e far scrivere e pubblicare il primo articolo.',
        primary: 'Inizia 7 giorni gratuiti',
        secondary: 'Oppure avvii un controllo gratuito del proprio sito',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Monitori le proprie posizioni', 'su Google quando serve'],
      body: 'Piattaforma professionale per monitorare le posizioni su Google organico e su Google Maps. L\u2019analisi può essere avviata in qualsiasi momento, oppure eseguita automaticamente una volta al mese. Report dettagliati, monitoraggio degli andamenti e assistenza personale.',
      signup: { label: 'Inizia la prova gratuita', href: authHref('signup', 'it') },
      pricing: { label: 'Vedi i prezzi', href: '/it/pricing' },
      stats: [
        { num: '1000+', label: 'Parole chiave' },
        { num: '2', label: 'Motori di posizione (Google + Maps)' },
        { num: 'IA', label: 'Monitoraggio della visibilità' },
        { num: '7 giorni', label: 'Di prova gratuita' },
      ],
      features: [
        { title: 'Google organico', desc: 'Monitori le posizioni nelle pagine 1 e 2 di Google con risultati precisi' },
        { title: 'Google Maps', desc: 'Monitori la posizione per luogo: città, codice postale o punto di riferimento' },
        { title: 'Report professionali', desc: 'Esporti report in PDF ed Excel con andamenti, confronti e analisi avanzata' },
      ],
    },
  },
  // JAPANESE. Plain polite です/ます throughout, which is what a Japanese
  // business audience reads on a product site; the heavier 謙譲語 of a sales
  // letter would read as a translation. No space before or after a keyword, and
  // the full-width colon and comma belong to the script.
  ja: {
    index: {
      title: '記事',
      subtitle: 'Googleの検索順位の計測、SEO、AIでの可視性についてのガイドと分析',
      breadcrumb: '記事',
      empty: '記事は近日公開します。',
      readMore: '記事を読む',
    },
    article: {
      notFoundTitle: '記事が見つかりません',
      notFoundBody: 'お探しの記事は存在しないか、公開を終了しました',
      backToArticles: '記事一覧に戻る',
      backHome: 'ホームに戻る',
      toc: '目次',
      readingTime: (m) => `読了目安 ${m} 分`,
      updated: '更新日',
      aboutAuthor: '著者について',
      aboutAuthorLink: 'Go Topについて詳しく見る',
    },
    widgets: {
      plans: {
        perMonth: '月額',
        popular: '最も選ばれています',
        cta: '7日間の無料トライアルを始める',
        noCard: 'クレジットカードは不要です。いつでも解約できます。',
        allPlans: '詳細は料金ページでご確認ください',
      },
      cta: {
        title: 'これをご自身のサイトで試してみませんか',
        pitch: 'Go Top SEOは事業者向けのSEOシステムです。Googleでの検索順位を追跡し、ChatGPT・Gemini・Google AIがあなたの事業に言及しているかを確認し、サイトの技術的な修正点を見つけ、記事を作成してサイトに直接公開します。',
        body: '7日間無料、クレジットカードは不要です。サイトを登録すると、キーワード調査が届き、AIでの可視性チェックが始まり、最初の記事が自動で作成・公開されます。',
        primary: '7日間の無料トライアルを始める',
        secondary: 'まずはサイトの無料チェックから',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['必要なときに', 'Googleの検索順位を確認'],
      body: 'Googleの自然検索とGoogleマップでの検索順位を計測する業務用のプラットフォームです。計測はいつでも実行できますし、月に一度自動で実行することもできます。詳細なレポート、推移の記録、担当者によるサポートが付きます。',
      signup: { label: '無料トライアルを始める', href: authHref('signup', 'ja') },
      pricing: { label: '料金を見る', href: '/ja/pricing' },
      stats: [
        { num: '1000+', label: 'キーワード' },
        { num: '2', label: '順位の取得先（Google＋マップ）' },
        { num: 'AI', label: '可視性の計測' },
        { num: '7日間', label: '無料トライアル' },
      ],
      features: [
        { title: 'Googleの自然検索', desc: 'Googleの1ページ目と2ページ目の順位を正確に計測します' },
        { title: 'Googleマップ', desc: '市区町村、郵便番号、目印となる地点ごとに順位を計測します' },
        { title: '業務用のレポート', desc: '推移、比較、詳細な分析を含むレポートをPDFとExcelで出力できます' },
      ],
    },
  },
  de: {
    index: {
      title: 'Artikel',
      subtitle: 'Leitfäden und Analysen zu Ranking-Tracking, SEO und der Sichtbarkeit in KI-Antworten',
      breadcrumb: 'Artikel',
      empty: 'Artikel folgen in Kürze.',
      readMore: 'Artikel lesen',
    },
    article: {
      notFoundTitle: 'Artikel nicht gefunden',
      notFoundBody: 'Der gesuchte Artikel existiert nicht oder wurde nicht mehr veröffentlicht',
      backToArticles: 'Zurück zur Artikelübersicht',
      backHome: 'Zurück zur Startseite',
      toc: 'Inhalt',
      readingTime: (m) => `${m} Min. Lesezeit`,
      updated: 'Aktualisiert',
      aboutAuthor: 'Über die Autorin bzw. den Autor',
      aboutAuthorLink: 'Mehr über Go Top erfahren',
    },
    widgets: {
      plans: {
        perMonth: 'pro Monat',
        popular: 'Am häufigsten gewählt',
        cta: '7 Tage kostenlos testen',
        noCard: 'Ohne Kreditkarte. Jederzeit kündbar.',
        allPlans: 'Alle Details auf der Preisseite',
      },
      cta: {
        title: 'Möchten Sie das auf Ihrer eigenen Website sehen?',
        pitch: 'Go Top SEO ist ein SEO-System für Unternehmer: Es verfolgt Ihre Google-Positionen, prüft, ob ChatGPT, Gemini und Google AI Ihr Unternehmen erwähnen, findet technische Korrekturen auf Ihrer Website und schreibt und veröffentlicht Artikel direkt dort.',
        body: '7 Tage kostenlos, ohne Kreditkarte. Sobald Sie Ihre Website hinterlegen, erhalten Sie eine Keyword-Recherche, die Prüfung der Sichtbarkeit in KI-Antworten beginnt, und der erste Artikel wird automatisch geschrieben und veröffentlicht.',
        primary: '7 Tage kostenlos testen',
        secondary: 'Mit der kostenlosen Website-Analyse beginnen',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Ihr Google-Ranking prüfen,', 'wann Sie wollen'],
      body: 'Eine professionelle Plattform für das Tracking der Positionen im organischen Google und in Google Maps. Sie können eine Messung jederzeit starten, oder sie einmal im Monat automatisch laufen lassen. Mit ausführlichen Berichten, der Entwicklung im Zeitverlauf und persönlicher Betreuung.',
      signup: { label: 'Kostenlose Testphase starten', href: authHref('signup', 'de') },
      pricing: { label: 'Preise ansehen', href: '/de/pricing' },
      stats: [
        { num: '1000+', label: 'Keywords' },
        { num: '2', label: 'Tracking-Quellen (Google + Maps)' },
        { num: 'KI', label: 'Sichtbarkeit messen' },
        { num: '7 Tage', label: 'Kostenlos testen' },
      ],
      features: [
        { title: 'Organisches Google', desc: 'Positionen auf Seite 1 und 2 von Google, genau gemessen' },
        { title: 'Google Maps', desc: 'Positionen je Stadt, Postleitzahl oder Standort' },
        { title: 'Professionelle Berichte', desc: 'Berichte als PDF und Excel, mit Entwicklungen, Vergleichen und ausführlichen Auswertungen' },
      ],
    },
  },
  pl: {
    index: {
      title: 'Artykuły',
      subtitle: 'Poradniki i analizy o monitorowaniu pozycji, SEO i widoczności w odpowiedziach AI',
      breadcrumb: 'Artykuły',
      empty: 'Artykuły pojawią się już wkrótce.',
      readMore: 'Czytaj artykuł',
    },
    article: {
      notFoundTitle: 'Nie znaleziono artykułu',
      notFoundBody: 'Artykuł, którego Państwo szukają, nie istnieje albo nie jest już dostępny',
      backToArticles: 'Powrót do listy artykułów',
      backHome: 'Powrót na stronę główną',
      toc: 'Spis treści',
      readingTime: (m) => `${m} min czytania`,
      updated: 'Zaktualizowano',
      aboutAuthor: 'O autorze',
      aboutAuthorLink: 'Więcej o Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'miesięcznie',
        popular: 'Najczęściej wybierany',
        cta: 'Wypróbuj 7 dni bezpłatnie',
        noCard: 'Bez karty kredytowej. Rezygnacja w dowolnym momencie.',
        allPlans: 'Wszystkie szczegóły na stronie cennika',
      },
      cta: {
        title: 'Chcą Państwo zobaczyć to na własnej witrynie?',
        pitch: 'Go Top SEO to system SEO dla właścicieli firm: śledzi pozycje w Google, sprawdza, czy ChatGPT, Gemini i Google AI wspominają o Państwa firmie, znajduje poprawki techniczne na stronie oraz pisze i publikuje artykuły bezpośrednio na niej.',
        body: '7 dni bezpłatnie, bez karty kredytowej. Po podaniu adresu witryny otrzymają Państwo analizę słów kluczowych, rozpocznie się sprawdzanie widoczności w odpowiedziach AI, a pierwszy artykuł zostanie napisany i opublikowany automatycznie.',
        primary: 'Wypróbuj 7 dni bezpłatnie',
        secondary: 'Zacznij od bezpłatnej analizy witryny',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Sprawdzą Państwo swoją pozycję w Google', 'wtedy, kiedy chcą'],
      body: 'Profesjonalna platforma do monitorowania pozycji w organicznych wynikach Google i w Mapach Google. Pomiar można uruchomić w dowolnej chwili albo zlecić, by wykonywał się automatycznie raz w miesiącu. Z rozbudowanymi raportami, przebiegiem w czasie i osobistym wsparciem.',
      signup: { label: 'Rozpocznij bezpłatny okres próbny', href: authHref('signup', 'pl') },
      pricing: { label: 'Zobacz cennik', href: '/pl/pricing' },
      stats: [
        { num: '1000+', label: 'słów kluczowych' },
        { num: '2', label: 'źródła do monitorowania (Google + Mapy)' },
        { num: 'AI', label: 'pomiar widoczności' },
        { num: '7 dni', label: 'bezpłatnie' },
      ],
      features: [
        { title: 'Organiczne Google', desc: 'Pozycje na pierwszej i drugiej stronie Google, mierzone dokładnie' },
        { title: 'Mapy Google', desc: 'Pozycje według miasta, kodu pocztowego lub lokalizacji' },
        { title: 'Profesjonalne raporty', desc: 'Raporty w formacie PDF i Excel, z przebiegiem, porównaniami i rozbudowanymi analizami' },
      ],
    },
  },
  nl: {
    index: {
      title: 'Artikelen',
      subtitle: 'Gidsen en analyses over het volgen van posities, SEO en de zichtbaarheid in AI-antwoorden',
      breadcrumb: 'Artikelen',
      empty: 'Artikelen volgen binnenkort.',
      readMore: 'Artikel lezen',
    },
    article: {
      notFoundTitle: 'Artikel niet gevonden',
      notFoundBody: 'Het artikel dat u zoekt bestaat niet of staat niet meer online',
      backToArticles: 'Terug naar het overzicht van artikelen',
      backHome: 'Terug naar de homepage',
      toc: 'Inhoud',
      readingTime: (m) => `${m} min. leestijd`,
      updated: 'Bijgewerkt',
      aboutAuthor: 'Over de auteur',
      aboutAuthorLink: 'Meer over Go Top',
    },
    widgets: {
      plans: {
        perMonth: 'per maand',
        popular: 'Meest gekozen',
        cta: '7 dagen gratis uitproberen',
        noCard: 'Zonder creditcard. Elk moment op te zeggen.',
        allPlans: 'Alle details op de prijspagina',
      },
      cta: {
        title: 'Wilt u dit op uw eigen website zien?',
        pitch: 'Go Top SEO is een SEO-systeem voor ondernemers: het volgt uw posities in Google, controleert of ChatGPT, Gemini en Google AI uw bedrijf noemen, vindt technische verbeteringen op uw website en schrijft en publiceert artikelen er rechtstreeks op.',
        body: '7 dagen gratis, zonder creditcard. Zodra u uw website invult, krijgt u een zoekwoordenonderzoek, begint de controle van de zichtbaarheid in AI-antwoorden, en wordt het eerste artikel automatisch geschreven en gepubliceerd.',
        primary: '7 dagen gratis uitproberen',
        secondary: 'Met de gratis website-analyse beginnen',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['Uw positie in Google controleren,', 'wanneer u wilt'],
      body: 'Een professioneel platform voor het volgen van de posities in het organische Google en in Google Maps. U kunt op elk moment een meting starten, of haar één keer per maand automatisch laten lopen. Met uitgebreide rapporten, het verloop in de tijd en persoonlijke begeleiding.',
      signup: { label: 'Gratis proefperiode starten', href: authHref('signup', 'nl') },
      pricing: { label: 'Prijzen bekijken', href: '/nl/pricing' },
      stats: [
        { num: '1000+', label: 'zoekwoorden' },
        { num: '2', label: 'bronnen om te volgen (Google + Maps)' },
        { num: 'AI', label: 'zichtbaarheid meten' },
        { num: '7 dagen', label: 'gratis uitproberen' },
      ],
      features: [
        { title: 'Organisch Google', desc: 'Posities op pagina 1 en 2 van Google, precies gemeten' },
        { title: 'Google Maps', desc: 'Posities per stad, postcode of locatie' },
        { title: 'Professionele rapporten', desc: 'Rapporten als pdf en Excel, met verloop, vergelijkingen en uitgebreide analyses' },
      ],
    },
  },
  ko: {
    index: {
      title: '아티클',
      subtitle: '검색 순위 추적, SEO, AI 답변 가시성에 관한 가이드와 분석',
      breadcrumb: '아티클',
      empty: '아티클이 곧 올라갑니다.',
      readMore: '아티클 읽기',
    },
    article: {
      notFoundTitle: '아티클을 찾을 수 없습니다',
      notFoundBody: '찾으시는 아티클이 없거나 더 이상 공개되지 않습니다',
      backToArticles: '아티클 목록으로 돌아가기',
      backHome: '홈으로 돌아가기',
      toc: '목차',
      readingTime: (m) => `읽는 시간 ${m}분`,
      updated: '업데이트',
      aboutAuthor: '작성자 소개',
      aboutAuthorLink: 'Go Top 더 알아보기',
    },
    widgets: {
      plans: {
        perMonth: '월',
        popular: '가장 많이 선택',
        cta: '7일 무료로 사용해 보기',
        noCard: '신용카드 없이 시작하며, 언제든지 해지할 수 있습니다.',
        allPlans: '자세한 내용은 요금 페이지에 있습니다',
      },
      cta: {
        title: '직접 운영하시는 사이트에서 확인해 보시겠습니까?',
        pitch: 'Go Top SEO는 사업자를 위한 SEO 시스템입니다. Google 순위를 추적하고, ChatGPT·Gemini·Google AI가 귀하의 사업을 언급하는지 확인하며, 사이트의 기술적 개선점을 찾고, 글을 작성해 사이트에 바로 게시합니다.',
        body: '신용카드 없이 7일 무료입니다. 사이트 주소를 입력하시면 키워드 분석이 제공되고, AI 답변 가시성 측정이 시작되며, 첫 번째 아티클이 자동으로 작성되어 게시됩니다.',
        primary: '7일 무료로 사용해 보기',
        secondary: '무료 사이트 분석으로 시작하기',
      },
    },
    promo: {
      badge: 'Go Top SEO',
      title: ['원하시는 때에', 'Google 순위를 확인하십시오'],
      body: 'Google 자연 검색과 Google 지도의 순위를 추적하는 전문 플랫폼입니다. 측정은 언제든지 직접 실행하실 수 있고, 월 1회 자동으로 실행되도록 맡기실 수도 있습니다. 상세한 리포트, 기간별 추이, 직접 지원이 함께 제공됩니다.',
      signup: { label: '무료 체험 시작하기', href: authHref('signup', 'ko') },
      pricing: { label: '요금 보기', href: '/ko/pricing' },
      stats: [
        { num: '1000+', label: '키워드' },
        { num: '2', label: '추적 소스 (Google + 지도)' },
        { num: 'AI', label: '가시성 측정' },
        { num: '7일', label: '무료' },
      ],
      features: [
        { title: 'Google 자연 검색', desc: 'Google 1페이지와 2페이지의 순위를 정확하게 측정합니다' },
        { title: 'Google 지도', desc: '도시, 우편번호, 위치별 순위' },
        { title: '전문 리포트', desc: 'PDF와 Excel 리포트에 추이, 비교, 상세 분석이 담깁니다' },
      ],
    },
  },
}
