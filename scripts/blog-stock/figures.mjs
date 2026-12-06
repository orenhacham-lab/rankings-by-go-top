// In-article figures for the hand-written blog: HTML+SVG rendered in headless Chromium, saved as WebP.
// node scripts/blog-stock/figures.mjs <articleDir>   (reads <dir>/figures.json, writes public/blog-media/<slug>/)
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.resolve(here, '../../public')
const f = (n) => pathToFileURL(path.join(pub, 'fonts', n)).href
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

const base = (locale, rtl, body) => `<!doctype html><html lang="${locale}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
@font-face{font-family:NS;src:url(${f('NotoSans-Regular.ttf')})}
@font-face{font-family:NSH;src:url(${f('NotoSansHebrew-Regular.ttf')})}
@font-face{font-family:NJ;src:url(${f('NotoSansJP-Regular.woff')})}
@font-face{font-family:NK;src:url(${f('NotoSansKR-Regular.woff')})}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:675px;overflow:hidden;font-family:NS,NSH,NJ,NK,sans-serif;color:#0f172a;word-break:${locale === 'ko' ? 'keep-all' : 'normal'};
 background:radial-gradient(700px 500px at ${rtl ? '10%' : '90%'} 0%,#e3f0ff,transparent 70%),linear-gradient(180deg,#f8fbff,#eef4fb)}
.b{-webkit-text-stroke:.7px currentColor}
.hd{position:absolute;top:44px;${rtl ? 'right' : 'left'}:60px;${rtl ? 'left' : 'right'}:60px;display:flex;justify-content:space-between;align-items:center}
.hd h2{font-size:34px;font-weight:400;-webkit-text-stroke:1px #0f172a}
.tag{font-size:18px;color:#0060b8;background:#dcebff;border-radius:999px;padding:8px 18px}
.brand{position:absolute;bottom:18px;${rtl ? 'left' : 'right'}:60px;font-size:18px;color:#64748b;display:flex;gap:10px;align-items:center}
.brand i{width:10px;height:10px;border-radius:50%;background:#0086f5;display:inline-block}
</style></head><body>${body}</body></html>`

// 1. Broad vs specific keyword: three stacked rows, two meters each.
function funnel(s, rtl) {
  const rows = s.rows.map((r, i) => `
   <div style="display:flex;align-items:center;gap:28px;background:#fff;border-radius:22px;padding:22px 30px;box-shadow:0 14px 40px rgba(15,40,80,.08);${i === 2 ? 'box-shadow:0 0 0 3px #f0b03f inset,0 14px 40px rgba(15,40,80,.12);' : ''}width:${100 - i * 0}%">
     <div style="width:210px;font-size:20px;color:#64748b">${esc(r.level)}</div>
     <div class="b" style="flex:1;font-size:27px">"${esc(r.phrase)}"</div>
     ${[[s.competition, r.comp, '#ef4444'], [s.intent, r.intent, '#22c55e']].map(([lab, v, c]) => `
       <div style="width:170px"><div style="font-size:16px;color:#64748b;margin-bottom:8px">${esc(lab)}</div>
       <div style="height:12px;border-radius:6px;background:#e2e8f0"><div style="height:12px;border-radius:6px;width:${v * 20}%;background:${c}"></div></div></div>`).join('')}
   </div>`).join('')
  return `<div class="hd"><h2>${esc(s.title)}</h2><span class="tag">${esc(s.tag)}</span></div>
   <div style="position:absolute;top:140px;left:60px;right:60px;display:flex;flex-direction:column;gap:22px">${rows}</div>
   <div style="position:absolute;bottom:80px;${rtl ? 'right' : 'left'}:60px;font-size:20px;color:#0060b8">${esc(s.note)}</div>`
}

// 2. The structure of an article that converts: five blocks, the last one a link to the service page.
function structure(s, rtl) {
  const blocks = s.blocks.map((b, i) => `
   <div style="display:flex;gap:22px;align-items:center">
     <div class="b" style="flex:none;width:56px;height:56px;border-radius:16px;display:grid;place-items:center;font-size:24px;color:#fff;background:${i === s.blocks.length - 1 ? '#f0b03f' : '#0086f5'}">${i + 1}</div>
     <div style="flex:1;background:#fff;border-radius:18px;padding:13px 26px;box-shadow:0 10px 30px rgba(15,40,80,.07)">
       <div class="b" style="font-size:24px">${esc(b[0])}</div><div style="font-size:18px;color:#64748b;margin-top:6px">${esc(b[1])}</div></div>
   </div>`).join('')
  return `<div class="hd"><h2>${esc(s.title)}</h2><span class="tag">${esc(s.tag)}</span></div>
   <div style="position:absolute;top:118px;left:60px;right:60px;display:flex;flex-direction:column;gap:10px">${blocks}</div>`
}

// 3. The monthly loop: four steps around a circle.
function loop(s, rtl) {
  const pos = [[600, 200], [870, 380], [600, 560], [330, 380]]
  const order = rtl ? [0, 3, 2, 1] : [0, 1, 2, 3]
  const nodes = s.steps.map((t, i) => {
    const [x, y] = pos[order[i]]
    return `<div style="position:absolute;left:${x - 160}px;top:${y - 62}px;width:320px;background:#fff;border-radius:20px;padding:18px 22px;text-align:center;box-shadow:0 14px 40px rgba(15,40,80,.10)">
      <div class="b" style="font-size:24px;color:${i === 0 ? '#0060b8' : '#0f172a'}">${i + 1}. ${esc(t[0])}</div><div style="font-size:17px;color:#64748b;margin-top:6px">${esc(t[1])}</div></div>`
  }).join('')
  return `<div class="hd"><h2>${esc(s.title)}</h2><span class="tag">${esc(s.tag)}</span></div>
   <svg width="1200" height="675" style="position:absolute;inset:0"><defs><marker id="m" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#0086f5"/></marker></defs>
   <circle cx="600" cy="380" r="200" fill="none" stroke="#bfdbfe" stroke-width="10" stroke-dasharray="2 22" stroke-linecap="round"/>
   ${[0, 1, 2, 3].map((i) => { const sg = rtl ? -1 : 1, a0 = (-90 + sg * (i * 90 + 30)) * Math.PI / 180, a1 = (-90 + sg * (i * 90 + 60)) * Math.PI / 180, R = 200, P = (a) => `${600 + R * Math.cos(a)} ${380 + R * Math.sin(a)}`; return `<path d="M${P(a0)} A${R} ${R} 0 0 ${rtl ? 0 : 1} ${P(a1)}" stroke="#0086f5" stroke-width="6" fill="none" marker-end="url(#m)"/>` }).join('')}
   <circle cx="600" cy="380" r="70" fill="#0f1d3d"/></svg>
   <div class="b" style="position:absolute;left:530px;top:350px;width:140px;text-align:center;color:#fff;font-size:22px">${esc(s.center)}</div>${nodes}`
}

const T = { funnel, structure, loop }
const dir = process.argv[2]
const { slug, locale, figures } = JSON.parse(fs.readFileSync(path.join(dir, 'figures.json'), 'utf8'))
const rtl = locale === 'he'
const out = path.join(pub, 'blog-media', slug)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 2 })
for (const fig of figures) {
  const brand = `<div class="brand"><i></i>Go Top SEO</div>`
  await page.setContent(base(locale, rtl, T[fig.type](fig, rtl) + brand), { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  const png = await page.screenshot()
  await sharp(png).resize(1200).webp({ quality: 82 }).toFile(path.join(out, `${fig.name}.webp`))
}
await browser.close()
console.log('figures', figures.length, '->', out)
