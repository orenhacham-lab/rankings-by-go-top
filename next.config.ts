import type { NextConfig } from "next";
import { countryCacheRules, rolloutPaths } from './lib/cache-variants'

const nextConfig: NextConfig = {
  // `x-powered-by: Next.js` tells a scanner which framework and therefore
  // which CVE list to try. Nothing in the app reads it.
  poweredByHeader: false,
  // The Spanish legal pages read their text from content/legal/es/*.md at
  // request time, by a path built with join(), which file tracing cannot see.
  // Without this the files are absent from the server bundle and the four
  // pages throw ENOENT in production while working perfectly in dev.
  outputFileTracingIncludes: {
    '/es/*': ['./content/legal/es/**/*'],
    '/pt-BR/*': ['./content/legal/pt-BR/**/*'],
    '/fr/*': ['./content/legal/fr/**/*'],
    '/it/*': ['./content/legal/it/**/*'],
    '/ja/*': ['./content/legal/ja/**/*'],
    '/de/*': ['./content/legal/de/**/*'],
    '/nl/*': ['./content/legal/nl/**/*'],
    '/pl/*': ['./content/legal/pl/**/*'],
    '/ko/*': ['./content/legal/ko/**/*'],
  },
  // sharp ships one prebuilt libvips per platform AND per C library. npm
  // installs both x64 Linux pairs, glibc and musl, but the runtime loads
  // exactly one: Vercel's Node runtime is Amazon Linux, so it is always the
  // glibc pair (@img/sharp-linux-x64 + @img/sharp-libvips-linux-x64).
  // File tracing cannot tell which one will load, so it copies both into
  // every function that reaches sharp. Thirty-two routes do, through
  // lib/content/gemini-image.ts and lib/gbp/image.ts, and the musl pair is
  // 18 MB of each of them: 585 MB of a deployment's function storage spent
  // on binaries that are never opened. Excluding them touches the traced
  // file lists only, so node_modules on disk and `next start` locally are
  // unaffected. A guard locks this: lib/__qa__/function-storage.qa.ts.
  //
  // THE WASM FALLBACK IS THE SAME STORY, FOUND AGAIN ON 13 NOVEMBER 2026 when
  // the team crossed 75% of the free 10 GB of function storage. sharp also
  // ships @img/sharp-wasm32, a portable build it loads only when no native
  // binary matches the platform. On Vercel a native one always matches, so it
  // never loads — and tracing copied its 9.2 MB .wasm into each of the 43
  // functions that reach sharp: 400 MB of the 3.76 GB a deployment traces,
  // measured on a real build of main, not estimated.
  outputFileTracingExcludes: {
    '*': [
      'node_modules/@img/sharp-libvips-linuxmusl-x64/**/*',
      'node_modules/@img/sharp-linuxmusl-x64/**/*',
      'node_modules/@img/sharp-wasm32/**/*',
    ],
  },
  // The author photo is uploaded through a server action (app/(dashboard)/
  // settings/writing-guidance-actions.ts uploadAuthorPhotoAction), and the
  // photo may be up to 2 MB (lib/content/author-box/photo-file.ts), above the
  // 1 MB default. 3 MB leaves room for the multipart envelope; the server
  // still refuses anything over 2 MB by its bytes.
  experimental: {
    serverActions: { bodySizeLimit: '3mb' },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
      {
        // Covers of the hand-written blog articles are static files in
        // public/blog-media and their rows store the absolute URL (it also
        // feeds og:image and the Article schema, which need one).
        protocol: 'https',
        hostname: 'www.gotopseo.com',
        pathname: '/blog-media/**',
      },
    ],
  },
  async headers() {
    return [
      // Country-keyed CDN copy of a few anonymous pages; empty (no rule) unless a rollout is set. lib/cache-variants.ts.
      ...countryCacheRules(await rolloutPaths()),
      {
        // Baseline hardening for every response (OWASP A02). None of these
        // change what a page may load, so they cannot break GTM, PayPal or
        // App Bridge; a full script CSP is intentionally NOT set here.
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Anti-clickjacking for everything EXCEPT the Shopify surfaces, which
        // Shopify Admin frames (the /shopify/app rule below scopes those to
        // Shopify). Sending a second CSP there would be enforced alongside it
        // and block the Admin iframe, hence the exclusion.
        source: '/((?!shopify/|shopify$|api/shopify/).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
      {
        source: '/favicon.ico',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600',
          },
        ],
      },
      {
        source: '/favicon-:size(16|32|64|192|512).png',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600',
          },
        ],
      },
      {
        source: '/apple-touch-icon.png',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=3600',
          },
        ],
      },
      {
        // Phase 2 — the embedded Shopify App Home is the ONLY page in this
        // app meant to render inside an iframe. Explicitly scope
        // frame-ancestors to Shopify only, rather than leaving framing
        // unrestricted (the site otherwise sets no X-Frame-Options/CSP).
        source: '/shopify/app/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: 'frame-ancestors https://admin.shopify.com https://*.myshopify.com;',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
