// Blog cover renderer v2: HTML+SVG rendered in headless Chromium, no AI image model, no network.
// node render.mjs jobs.json outDir   (jobs: [{slug, locale, title, motif?}])
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.resolve(here, '../../public')
const RTL = new Set(['he'])
const MOTIFS = ['serp', 'local', 'ai', 'growth']
const bar = (w, o = 0.18) => `<i style="display:block;height:12px;width:${w}%;border-radius:6px;background:rgba(15,23,42,${o})"></i>`

function scene(motif) {
  if (motif === 'local') return `
    <div class="card map"><svg viewBox="0 0 520 380" width="520" height="380">
      <defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#e8f1fb"/><stop offset="1" stop-color="#cfe2f7"/></linearGradient></defs>
      <rect width="520" height="380" rx="22" fill="url(#g)"/>
      <path d="M0 250 C120 200 200 280 320 220 S470 180 520 210 L520 380 L0 380Z" fill="#bcd6f2"/>
      <path d="M-10 120 L540 60 M60 -10 L190 390 M330 -10 L400 390" stroke="#fff" stroke-width="14" opacity=".85"/>
      <path d="M-10 300 L540 250" stroke="#fff" stroke-width="9" opacity=".7"/>
      ${[[150, 150, 1], [330, 110, 0], [380, 250, 0], [90, 280, 0]].map(([x, y, hot]) => `
        <g transform="translate(${x} ${y})"><ellipse cx="0" cy="52" rx="${hot ? 18 : 13}" ry="5" fill="rgba(15,23,42,.18)"/>
        <path d="M0 50 C-${hot ? 34 : 24} 12 -${hot ? 30 : 22} -${hot ? 30 : 22} 0 -${hot ? 30 : 22} C${hot ? 30 : 22} -${hot ? 30 : 22} ${hot ? 34 : 24} 12 0 50Z" fill="${hot ? '#f0b03f' : '#0086f5'}" transform="${hot ? 'scale(1.25) translate(0 -12)' : ''}"/>
        <circle cx="0" cy="${hot ? -16 : -4}" r="${hot ? 11 : 8}" fill="#fff"/></g>`).join('')}
    </svg></div>
    <div class="chip c1"><b>#1</b><span>${bar(70)}${bar(45, .1)}</span></div>
    <div class="chip c2"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.8L5.7 21l1.7-7L2 9.2l7.1-.6z" fill="#f0b03f"/></svg><span>${bar(60)}${bar(35, .1)}</span></div>`
  if (motif === 'ai') return `
    <div class="card chat">
      <div class="row"><div class="av"></div><div class="b">${bar(90)}${bar(70, .12)}</div></div>
      <div class="row me"><div class="b blue">${bar(60, .5)}</div></div>
      <div class="row"><div class="av spark"><svg width="26" height="26" viewBox="0 0 24 24"><path d="M12 2l2.2 6.3L21 10l-6.3 2.2L12 19l-2.2-6.8L3 10l6.8-1.7z" fill="#fff"/></svg></div><div class="b">${bar(95)}${bar(80, .12)}${bar(55, .12)}
        <div class="cite"><u>1</u><span>${bar(70, .25)}</span></div></div></div>
    </div>
    <div class="chip c1"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M12 2l2.2 6.3L21 10l-6.3 2.2L12 19l-2.2-6.8L3 10l6.8-1.7z" fill="#f0b03f"/></svg><span>${bar(70)}${bar(40, .1)}</span></div>`
  if (motif === 'growth') return `
    <div class="card dash">
      <div class="kpis">${[['#0086f5', 82], ['#f0b03f', 64], ['#22c55e', 91]].map(([c, w]) => `<div class="kpi"><i style="background:${c}"></i>${bar(w, .2)}</div>`).join('')}</div>
      <svg viewBox="0 0 480 250" width="480" height="250">
        <defs><linearGradient id="a" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0086f5" stop-opacity=".35"/><stop offset="1" stop-color="#0086f5" stop-opacity="0"/></linearGradient></defs>
        <path d="M0 215 C60 205 90 190 130 170 S210 150 250 120 S340 80 380 60 S450 30 480 14 L480 250 L0 250Z" fill="url(#a)"/>
        <path d="M0 215 C60 205 90 190 130 170 S210 150 250 120 S340 80 380 60 S450 30 480 14" fill="none" stroke="#0086f5" stroke-width="7" stroke-linecap="round"/>
        <circle cx="480" cy="14" r="13" fill="#f0b03f" stroke="#fff" stroke-width="5"/>
      </svg></div>
    <div class="chip c1"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 16l6-6 4 4 6-8" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${bar(65)}${bar(40, .1)}</span></div>`
  // serp (default)
  return `
    <div class="card serp">
      <div class="sb"><svg width="26" height="26" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.5" fill="none" stroke="#64748b" stroke-width="2.6"/><path d="M15 15l6 6" stroke="#64748b" stroke-width="2.6" stroke-linecap="round"/></svg>${bar(46, .22)}</div>
      ${[1, 2, 3, 4].map((n) => `<div class="res ${n === 1 ? 'top' : ''}"><em>${n === 1 ? '#1' : ''}</em><div>${bar(n === 1 ? 62 : 55 - n * 4, n === 1 ? .55 : .3)}${bar(92, .12)}${bar(74, .12)}</div></div>`).join('')}
    </div>
    <div class="chip c1"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 16l6-6 4 4 6-8" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${bar(65)}${bar(40, .1)}</span></div>
    <div class="chip c2"><svg width="30" height="30" viewBox="0 0 24 24"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.8L5.7 21l1.7-7L2 9.2l7.1-.6z" fill="#f0b03f"/></svg><span>${bar(60)}${bar(35, .1)}</span></div>`
}

function html(job, logo) {
  const rtl = RTL.has(job.locale)
  const motif = job.motif || MOTIFS[parseInt(crypto.createHash('sha256').update(job.slug).digest('hex').slice(0, 8), 16) % MOTIFS.length]
  const len = [...job.title].length
  const size = len > 70 ? 60 : len > 48 ? 70 : 82
  const f = (n) => pathToFileURL(path.join(pub, 'fonts', n)).href
  return `<!doctype html><html lang="${job.locale}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
@font-face{font-family:NS;src:url(${f('NotoSans-Regular.ttf')})}
@font-face{font-family:NSH;src:url(${f('NotoSansHebrew-Regular.ttf')})}
@font-face{font-family:NJ;src:url(${f('NotoSansJP-Regular.woff')})}
@font-face{font-family:NK;src:url(${f('NotoSansKR-Regular.woff')})}
*{box-sizing:border-box;margin:0}
body{width:1600px;height:900px;overflow:hidden;font-family:NS,NSH,NJ,NK,sans-serif;position:relative;
 background:radial-gradient(900px 700px at ${rtl ? '15%' : '85%'} 30%,rgba(0,134,245,.55),transparent 70%),radial-gradient(700px 500px at ${rtl ? '90%' : '10%'} 100%,rgba(240,176,63,.22),transparent 70%),linear-gradient(135deg,#0b1224,#0f1d3d 60%,#0a3a78)}
body:before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:64px 64px;mask-image:radial-gradient(circle at 50% 50%,#000 20%,transparent 85%)}
.txt{position:absolute;top:0;bottom:0;${rtl ? 'right' : 'left'}:110px;width:760px;display:flex;flex-direction:column;justify-content:center;gap:34px}
.brand{position:absolute;top:70px;${rtl ? 'right' : 'left'}:110px;display:flex;align-items:center;gap:16px;color:#fff;font:600 30px/1 NS,sans-serif;letter-spacing:.5px}
.brand img{width:54px;height:54px;border-radius:14px;background:#fff;padding:5px}
h1{color:#fff;font-weight:400;font-size:${size}px;line-height:1.22;-webkit-text-stroke:1.6px #fff;letter-spacing:${['ja', 'ko', 'he'].includes(job.locale) ? '0' : '-.5px'};text-wrap:balance;word-break:${job.locale === 'ko' ? 'keep-all' : 'normal'}}
.bar{width:110px;height:10px;border-radius:5px;background:linear-gradient(90deg,#f0b03f,#ffd27a)}
.scene{position:absolute;top:150px;${rtl ? 'left' : 'right'}:90px;width:560px;height:600px;transform:rotate(${rtl ? 2 : -2}deg)}
.card{position:absolute;background:#fff;border-radius:26px;box-shadow:0 40px 90px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.4) inset;overflow:hidden}
.card.map{top:80px;left:20px;width:520px;height:380px;border-radius:22px}
.card.serp{top:50px;left:20px;width:520px;padding:30px;display:flex;flex-direction:column;gap:22px}
.serp .sb{height:62px;border-radius:31px;background:#eef2f7;display:flex;align-items:center;gap:14px;padding:0 22px}.serp .sb i{flex:1}
.serp .res{display:flex;gap:14px;align-items:flex-start;padding:16px;border-radius:16px}.serp .res>div{flex:1;display:flex;flex-direction:column;gap:11px}
.serp .res.top{background:linear-gradient(135deg,#fff8e6,#ffefc2);box-shadow:0 0 0 2px #f0b03f inset}.serp em{font:700 22px/1 NS;font-style:normal;color:#b97800;width:44px;margin-top:-2px}
.card.chat{top:40px;left:20px;width:520px;padding:30px;display:flex;flex-direction:column;gap:26px}
.chat .row{display:flex;gap:14px;align-items:flex-start}.chat .row.me{justify-content:flex-end}.chat .av{width:46px;height:46px;border-radius:50%;background:#cbd5e1;flex:none}
.chat .av.spark{background:linear-gradient(135deg,#0086f5,#6a5cff);display:grid;place-items:center}
.chat .b{background:#eef2f7;border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:11px;flex:1}.chat .b.blue{flex:none;width:300px;background:#0086f5}
.chat .cite{display:flex;gap:10px;align-items:center;margin-top:6px}.chat .cite u{text-decoration:none;font:700 15px/1 NS;background:#f0b03f;color:#0f172a;border-radius:7px;padding:5px 8px}.chat .cite span{flex:1}
.card.dash{top:60px;left:20px;width:520px;padding:28px;display:flex;flex-direction:column;gap:24px}
.dash .kpis{display:flex;gap:14px}.dash .kpi{flex:1;background:#eef2f7;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px}.dash .kpi i:first-child{width:34px;height:10px;border-radius:5px}
.chip{position:absolute;display:flex;gap:14px;align-items:center;background:#fff;border-radius:20px;padding:18px 22px;box-shadow:0 24px 60px rgba(0,0,0,.4);width:250px}.chip span{flex:1;display:flex;flex-direction:column;gap:9px}.chip b{font:700 28px/1 NS;color:#b97800}
.chip.c1{bottom:110px;${rtl ? 'right' : 'left'}:-20px}.chip.c2{top:20px;${rtl ? 'left' : 'right'}:-10px;width:230px}
</style></head><body>
<div class="brand"><img src="${logo}"><span>Go Top SEO</span></div>
<div class="txt"><div class="bar"></div><h1>${job.title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</h1></div>
<div class="scene">${scene(motif)}</div></body></html>`
}

const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const outDir = process.argv[3]
fs.mkdirSync(outDir, { recursive: true })
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(pub, 'gotop-primary.png')).toString('base64')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
for (const job of jobs) {
  await page.setContent(html(job, logo), { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path.join(outDir, `${job.slug}.png`) })
}
await browser.close()
console.log('rendered', jobs.length)
