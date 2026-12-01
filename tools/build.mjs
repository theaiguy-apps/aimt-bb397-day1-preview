#!/usr/bin/env node
// Regenerates build-your-ai-employee/day-1/ from tools/original.html (content) + tools/meta.json (head strings)
// + tools/kit/ (AIMT brand kit v2: tokens.css, fonts.css, mark.svg) + tools/page.css (page styles).
//   node tools/build.mjs              HTML, fonts, manifest; renders icons + OG image only if any are missing
//   node tools/build.mjs --render     also re-render every icon and og-image.png
//   node tools/build.mjs --no-render  never render
// Env overrides: SOURCE_HTML, META_JSON, BRAND_KIT (font source dir), PLAYWRIGHT_CORE, CHROME_PATH
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const KIT = path.join(TOOLS, 'kit');
const SOURCE_HTML = process.env.SOURCE_HTML || path.join(TOOLS, 'original.html');
const META_JSON = process.env.META_JSON || path.join(TOOLS, 'meta.json');
const BRAND_KIT = process.env.BRAND_KIT || '/workspace/brand/aimt-brand-kit';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const OUT = path.join(ROOT, 'build-your-ai-employee/day-1');
const PAGE_PATH = '/build-your-ai-employee/day-1/';
const ORIGIN = 'https://aimarketing.team';
const IMG_NAMES = ['layout-a.webp', 'layout-b.webp'];
const FORCE_RENDER = process.argv.includes('--render');
const NO_RENDER = process.argv.includes('--no-render');

const OLD_BRAND = 'Purely Personal · AI Employee Challenge';
const NEW_BRAND = 'AI Marketing Team Challenge';
const OLD_FOOT = 'Purely Personal · Day 1 · Build the Brain';
const NEW_FOOT = 'AI Marketing Team Challenge · Day 1 · Build the Brain';
const OLD_SCRIPT_NOTE = '/* ── Purely Personal · shared behaviours';
const NEW_SCRIPT_NOTE = '/* ── AI Marketing Team Challenge · shared behaviours';

const C = { bk: '#070605', au: '#D9B56B', au2: '#F3E2B0', au3: '#8F6B2E', foil: '#EBD39A', hair: 'rgba(217,181,107,.28)' };

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function replaceExactly(html, from, to, count, label) {
  const n = html.split(from).length - 1;
  if (n !== count) throw new Error(`${label}: expected ${count} occurrence(s) of ${JSON.stringify(from)}, found ${n}`);
  return html.split(from).join(to);
}

function webpSize(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') throw new Error('not a WebP');
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
  }
  throw new Error('unknown WebP chunk ' + chunk);
}

function pngSize(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('ascii', 12, 16) !== 'IHDR') throw new Error('not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readMeta() {
  let meta;
  try { meta = JSON.parse(fs.readFileSync(META_JSON, 'utf8')); }
  catch (e) { throw new Error(`meta.json at ${META_JSON} is missing or not valid JSON: ${e.message}`); }
  const required = ['title', 'description', 'og_title', 'og_description', 'twitter_title', 'twitter_description',
    'site_name', 'og_image_alt', 'og_image_kicker', 'og_image_headline', 'og_image_brand'];
  const missing = required.filter((k) => typeof meta[k] !== 'string' || !meta[k].trim());
  if (missing.length) throw new Error('meta.json missing keys: ' + missing.join(', '));
  return meta;
}

// @font-face blocks from the kit's fonts.css: file name + whether it covers Basic Latin (worth preloading).
function readFontFaces() {
  const css = fs.readFileSync(path.join(KIT, 'fonts.css'), 'utf8');
  const faces = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map((m) => {
    const file = (m[1].match(/url\(fonts\/([\w.-]+\.woff2)\)/) || [])[1];
    if (!file) throw new Error('fonts.css: @font-face without a fonts/*.woff2 url');
    return {
      file,
      family: m[1].match(/font-family:'([^']+)'/)[1],
      style: m[1].match(/font-style:(\w+)/)[1],
      latin: /U\+0000-00FF/.test(m[1]),
    };
  });
  return { css, faces };
}

function shipFonts({ css, faces }) {
  const dir = path.join(OUT, 'fonts');
  fs.mkdirSync(dir, { recursive: true });
  for (const { file } of faces) {
    const from = path.join(BRAND_KIT, 'fonts', file);
    const to = path.join(dir, file);
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
    else if (!fs.existsSync(to)) throw new Error(`font ${file} not found in ${BRAND_KIT}/fonts or ${dir}`);
  }
  // fonts.css sits next to index.html, so url(fonts/…) resolves to day-1/fonts/… from the page.
  const out = css.replace(/^\/\*[^*]*\*\//, '/* AI Marketing Team, local web fonts (brand kit v2). Paths are relative to this file: day-1/fonts/. */');
  fs.writeFileSync(path.join(OUT, 'fonts.css'), out);
}

function markSvg() {
  return fs.readFileSync(path.join(KIT, 'mark.svg'), 'utf8').trim();
}

function headBlock(meta, faces) {
  const url = ORIGIN + PAGE_PATH;
  const ogImage = url + 'og-image.png';
  const ld = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: meta.title,
    description: meta.description,
    url,
    inLanguage: 'en',
  }, null, 2).replace(/</g, '\\u003c');
  const css = fs.readFileSync(path.join(KIT, 'tokens.css'), 'utf8').trim() + '\n' + fs.readFileSync(path.join(TOOLS, 'page.css'), 'utf8').trim();
  if (/<\/style/i.test(css)) throw new Error('page CSS contains </style');
  return [
    `<link rel="canonical" href="${url}">`,
    `<meta name="robots" content="index,follow,max-image-preview:large">`,
    `<meta name="theme-color" content="${C.bk}">`,
    `<meta name="color-scheme" content="dark">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(meta.site_name)}">`,
    `<meta property="og:title" content="${esc(meta.og_title)}">`,
    `<meta property="og:description" content="${esc(meta.og_description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:locale" content="en_US">`,
    `<meta property="og:image" content="${ogImage}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(meta.og_image_alt)}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(meta.twitter_title)}">`,
    `<meta name="twitter:description" content="${esc(meta.twitter_description)}">`,
    `<meta name="twitter:image" content="${ogImage}">`,
    `<meta name="twitter:image:alt" content="${esc(meta.og_image_alt)}">`,
    `<link rel="icon" href="favicon.svg" type="image/svg+xml">`,
    `<link rel="icon" href="favicon.ico" sizes="16x16 32x32 48x48">`,
    `<link rel="icon" href="favicon-32.png" type="image/png" sizes="32x32">`,
    `<link rel="icon" href="favicon-192.png" type="image/png" sizes="192x192">`,
    `<link rel="apple-touch-icon" href="apple-touch-icon.png" sizes="180x180">`,
    `<link rel="manifest" href="site.webmanifest">`,
    `<script type="application/ld+json">\n${ld}\n</script>`,
    ...faces.filter((f) => f.latin).map((f) => `<link rel="preload" href="fonts/${f.file}" as="font" type="font/woff2" crossorigin>`),
    `<link rel="stylesheet" href="fonts.css">`,
    `<style>\n${css}\n</style>`,
  ].join('\n');
}

function buildHtml(src, meta, faces) {
  let html = src;

  const styleRe = /<style>[\s\S]*?<\/style>\n?/g;
  if ((html.match(styleRe) || []).length !== 1) throw new Error('expected exactly one <style> block in the source');
  html = html.replace(styleRe, '');

  const titleRe = /<title>[^<]*<\/title>/;
  const descRe = /<meta name="description" content="[^"]*">/;
  if (!titleRe.test(html) || !descRe.test(html)) throw new Error('source <title> / meta description not found');
  html = html.replace(titleRe, () => `<title>${esc(meta.title)}</title>`);
  html = html.replace(descRe, () => `<meta name="description" content="${esc(meta.description)}">`);
  html = html.replace(descRe, (m) => `${m}\n${headBlock(meta, faces)}`);

  // The only text edits allowed by the brief.
  html = replaceExactly(html, `>${OLD_BRAND}<`, `>${NEW_BRAND}<`, 1, 'header brand line');
  html = replaceExactly(html, `>${OLD_FOOT}<`, `>${NEW_FOOT}<`, 1, 'footer brand line');
  html = replaceExactly(html, OLD_SCRIPT_NOTE, NEW_SCRIPT_NOTE, 1, 'script comment');
  if (/Purely Personal/.test(html)) throw new Error('old brand "Purely Personal" still present');

  const mark = markSvg().replace(/\n/g, '')
    .replace('<svg ', '<svg class="mk" width="36" height="36" aria-hidden="true" focusable="false" ');
  html = replaceExactly(html, '<span class="dot"></span>', mark, 1, 'header mark');

  // Spacing now lives in page.css; the empty hidden div keeps its display:none.
  const bodyAt = html.indexOf('<body');
  html = html.slice(0, bodyAt) + html.slice(bodyAt).replace(/ style="([^"]*)"/g, (m, v) => (v === 'display:none' ? m : ''));

  const images = [];
  html = html.replace(/ src="data:image\/webp;base64,([A-Za-z0-9+/=]+)"/g, (_, b64) => {
    const name = IMG_NAMES[images.length];
    if (!name) throw new Error('more data:image/webp images than expected');
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.toString('base64') !== b64) throw new Error(`${name}: base64 did not round-trip`);
    const { width, height } = webpSize(bytes);
    images.push({ name, bytes, width, height });
    return ` src="img/${name}" width="${width}" height="${height}" loading="lazy" decoding="async"`;
  });
  if (images.length !== IMG_NAMES.length) throw new Error(`expected ${IMG_NAMES.length} webp images, found ${images.length}`);
  return { html, images };
}

// ── rendered assets ─────────────────────────────────────────
function ogHtml(meta, fontsHref) {
  const headline = esc(meta.og_image_headline);
  const accent = meta.og_image_accent ? esc(meta.og_image_accent) : '';
  const idx = accent ? headline.lastIndexOf(accent) : -1;
  const headlineHtml = idx < 0 ? headline
    : headline.slice(0, idx) + `<em>${accent}</em>` + headline.slice(idx + accent.length);
  const mark = markSvg().replace(/\n/g, '').replace('<svg ', '<svg class="mk" width="64" height="64" ');
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${esc(fontsHref)}">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1200px;height:630px;overflow:hidden;background:${C.bk}}
body{position:relative;padding:84px 96px 80px;display:flex;flex-direction:column;color:${C.au2};-webkit-font-smoothing:antialiased}
body::before{content:"";position:absolute;inset:28px;border:1px solid ${C.hair};pointer-events:none}
.kick{display:flex;align-items:center;gap:24px;font:500 28px/1.2 'Cinzel',serif;letter-spacing:.2em;text-transform:uppercase;color:${C.au}}
.kick::before{content:"";width:56px;height:1px;background:${C.au3};flex:none}
h1{margin-top:46px;max-width:1000px;font:300 100px/1.04 'Cormorant Garamond',serif;letter-spacing:-.02em;color:${C.au2};text-wrap:balance}
h1 em{font-style:italic;color:${C.foil}}
.brand{margin-top:auto;display:flex;align-items:center;gap:24px;font:500 28px/1 'Cinzel',serif;letter-spacing:.24em;text-transform:uppercase;color:${C.au2}}
.brand .mk{flex:none;display:block}
</style></head><body>
<div class="kick">${esc(meta.og_image_kicker)}</div>
<h1>${headlineHtml}</h1>
<div class="brand">${mark}<span>${esc(meta.og_image_brand)}</span></div>
</body></html>`;
}

function icoFromPngs(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map((buf) => {
    const { width, height } = pngSize(buf);
    const e = Buffer.alloc(16);
    e.writeUInt8(width >= 256 ? 0 : width, 0); e.writeUInt8(height >= 256 ? 0 : height, 1);
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(offset, 12);
    offset += buf.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs]);
}

export function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    'playwright-core',
    '/workspace/100-days/day02-shots-tool/node_modules/playwright-core',
    ...(() => {
      try {
        const base = '/var/tmp/sand-playwright-runtime';
        return fs.readdirSync(base).map((d) => path.join(base, d, 'node_modules/playwright-core'));
      } catch { return []; }
    })(),
  ].filter(Boolean);
  const req = createRequire(import.meta.url);
  for (const c of candidates) {
    try { return { pw: req(c), from: c }; } catch { /* try next */ }
  }
  throw new Error('playwright-core not found; set PLAYWRIGHT_CORE');
}

async function renderAssets(meta) {
  const { pw, from } = loadPlaywright();
  console.log('render: playwright-core from', from);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb397-'));
  const svg = markSvg();
  const iconHtml = (size) => `<!DOCTYPE html><html><head><style>html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden;background:${C.bk}}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svg}</body></html>`;
  const icons = [
    [16, path.join(tmp, 'ico-16.png')], [32, path.join(tmp, 'ico-32.png')], [48, path.join(tmp, 'ico-48.png')],
    [32, path.join(OUT, 'favicon-32.png')], [192, path.join(OUT, 'favicon-192.png')],
    [512, path.join(OUT, 'favicon-512.png')], [180, path.join(OUT, 'apple-touch-icon.png')],
  ];
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    for (const [size, out] of icons) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      await page.setContent(iconHtml(size));
      await page.screenshot({ path: out, clip: { x: 0, y: 0, width: size, height: size } });
      await page.close();
    }

    const file = path.join(tmp, 'og.html');
    fs.writeFileSync(file, ogHtml(meta, pathToFileURL(path.join(OUT, 'fonts.css')).href));
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    const fonts = ['500 28px "Cinzel"', '300 100px "Cormorant Garamond"', 'italic 300 100px "Cormorant Garamond"'];
    const report = await page.evaluate(async (fonts) => {
      await Promise.all(fonts.map((f) => document.fonts.load(f)));
      await document.fonts.ready;
      const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const h1 = document.querySelector('h1');
      return {
        fonts: fonts.map((f) => document.fonts.check(f)),
        boxes: { kick: box('.kick'), h1: box('h1'), brand: box('.brand') },
        h1Lines: Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)),
        overflow: document.documentElement.scrollWidth > 1200 || document.documentElement.scrollHeight > 630,
      };
    }, fonts);
    if (report.fonts.includes(false)) throw new Error(`og-image: kit fonts failed to load (${fonts.join(', ')})`);
    const { kick, h1, brand } = report.boxes;
    const inside = (b) => b.l >= 80 && b.t >= 60 && b.r <= 1120 && b.b <= 570;
    if (report.overflow || ![kick, h1, brand].every(inside) || h1.b > brand.t - 24 || report.h1Lines > 3) {
      throw new Error('og-image: text clipped or crowded ' + JSON.stringify(report));
    }
    await page.screenshot({ path: path.join(OUT, 'og-image.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } });
    await page.close();
    console.log(`og-image.png  headline ${report.h1Lines} line(s), fonts loaded`);
  } finally { await browser.close(); }

  fs.writeFileSync(path.join(OUT, 'favicon.ico'), icoFromPngs([16, 32, 48].map((s) => fs.readFileSync(path.join(tmp, `ico-${s}.png`)))));
  fs.rmSync(tmp, { recursive: true, force: true });
}

const RENDERED = ['favicon.ico', 'favicon-32.png', 'favicon-192.png', 'favicon-512.png', 'apple-touch-icon.png', 'og-image.png'];

async function main() {
  const src = fs.readFileSync(SOURCE_HTML, 'utf8');
  const meta = readMeta();
  const fonts = readFontFaces();

  const { html, images } = buildHtml(src, meta, fonts.faces);
  fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  for (const img of images) {
    fs.writeFileSync(path.join(OUT, 'img', img.name), img.bytes);
    console.log(`img/${img.name}  ${img.width}x${img.height}  ${img.bytes.length} bytes`);
  }
  shipFonts(fonts);

  fs.writeFileSync(path.join(OUT, 'favicon.svg'), markSvg() + '\n');
  fs.writeFileSync(path.join(OUT, 'site.webmanifest'), JSON.stringify({
    name: meta.title,
    short_name: meta.short_name || 'Day 1',
    start_url: './',
    scope: './',
    display: 'browser',
    theme_color: C.bk,
    background_color: C.bk,
    icons: [
      { src: 'favicon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'favicon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }, null, 2) + '\n');

  fs.writeFileSync(path.join(ROOT, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Preview</title>
</head>
<body>
<p><a href="build-your-ai-employee/day-1/">build-your-ai-employee/day-1/</a></p>
</body>
</html>
`);
  fs.writeFileSync(path.join(ROOT, '.nojekyll'), '');

  const missing = RENDERED.filter((f) => !fs.existsSync(path.join(OUT, f)));
  if (!NO_RENDER && (FORCE_RENDER || missing.length)) await renderAssets(meta);
  else if (missing.length) console.log('skipped rendering; missing:', missing.join(', '));
  console.log('built', path.relative(ROOT, path.join(OUT, 'index.html')));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('build failed:', e.message); process.exit(1); });
}
