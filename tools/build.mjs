#!/usr/bin/env node
// Regenerates build-your-ai-employee/day-1/ from the source page + meta.json.
//   node build.mjs              full build (HTML, images, icons, OG image)
//   node build.mjs --no-render  skip the Chrome-rendered PNG/ICO assets
// Env overrides: SOURCE_HTML, META_JSON, PLAYWRIGHT_CORE, CHROME_PATH
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const SOURCE_HTML = process.env.SOURCE_HTML || path.resolve(TOOLS, 'original.html');
const META_JSON = process.env.META_JSON || path.resolve(TOOLS, 'meta.json');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const OUT = path.join(ROOT, 'build-your-ai-employee/day-1');
const PAGE_PATH = '/build-your-ai-employee/day-1/';
const ORIGIN = 'https://aimarketing.team';
const IMG_NAMES = ['layout-a.webp', 'layout-b.webp'];
const RENDER = !process.argv.includes('--no-render');

const BRAND = {
  red: '#e90d41', red100: '#ffdde5', ink: '#0d0d0f', paper: '#fbfbf9',
};

const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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

function headBlock(meta) {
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
  return [
    `<link rel="canonical" href="${url}">`,
    `<meta name="robots" content="index,follow,max-image-preview:large">`,
    `<meta name="theme-color" content="${BRAND.red}">`,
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
  ].join('\n');
}

function buildHtml(src, meta) {
  let html = src;

  const titleRe = /<title>[^<]*<\/title>/;
  const descRe = /<meta name="description" content="[^"]*">/;
  if (!titleRe.test(html) || !descRe.test(html)) throw new Error('source <title> / meta description not found');
  html = html.replace(titleRe, () => `<title>${esc(meta.title)}</title>`);
  html = html.replace(descRe, () => `<meta name="description" content="${esc(meta.description)}">`);
  html = html.replace(descRe, (m) => `${m}\n${headBlock(meta)}`);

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

// ── brand assets ────────────────────────────────────────────
// .dot on the page: 11px red circle + 4px #ffdde5 ring, so inner/outer radius = 5.5/9.5.
function dotSvg(size, bg) {
  const c = size / 2;
  const outer = bg ? size * 0.36 : c;
  const inner = outer * (5.5 / 9.5);
  const rect = bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `${rect}<circle cx="${c}" cy="${c}" r="${outer}" fill="${BRAND.red100}"/>` +
    `<circle cx="${c}" cy="${c}" r="${inner}" fill="${BRAND.red}"/></svg>`;
}

function ogHtml(meta, fontsUrl) {
  const headline = esc(meta.og_image_headline);
  const accent = meta.og_image_accent ? esc(meta.og_image_accent) : '';
  const idx = accent ? headline.lastIndexOf(accent) : -1;
  const headlineHtml = idx < 0 ? headline
    : headline.slice(0, idx) + `<em>${accent}</em>` + headline.slice(idx + accent.length);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${esc(fontsUrl)}">
<style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1200px;height:630px;overflow:hidden}
body{
  color:${BRAND.ink};
  background:
    radial-gradient(900px 420px at 88% -8%,rgba(233,13,65,.07),transparent 60%),
    repeating-linear-gradient(0deg,transparent 0 47px,rgba(13,13,15,.045) 47px 48px),
    repeating-linear-gradient(90deg,transparent 0 47px,rgba(13,13,15,.045) 47px 48px),
    ${BRAND.paper};
  padding:84px 96px 72px;display:flex;flex-direction:column;
}
.kick{display:flex;align-items:center;gap:22px;font-family:'JetBrains Mono',monospace;font-weight:500;
  font-size:24px;letter-spacing:.2em;text-transform:uppercase;color:${BRAND.red}}
.dot{width:24px;height:24px;border-radius:50%;background:${BRAND.red};box-shadow:0 0 0 9px ${BRAND.red100};flex:none;margin-left:9px}
h1{font-family:'Rethink Sans',sans-serif;font-weight:800;font-size:92px;line-height:1.02;letter-spacing:-.032em;
  margin-top:52px;max-width:15ch}
h1 em{font-style:normal;color:${BRAND.red}}
.brand{margin-top:auto;display:flex;align-items:center;gap:18px;padding-top:28px;border-top:2px solid #e7e9ec;
  font-family:'Rethink Sans',sans-serif;font-weight:800;font-size:30px;letter-spacing:-.012em}
.bar{width:40px;height:4px;background:${BRAND.red};flex:none}
</style></head><body>
<div class="kick"><span class="dot"></span><span>${esc(meta.og_image_kicker)}</span></div>
<h1>${headlineHtml}</h1>
<div class="brand"><span class="bar"></span><span>${esc(meta.og_image_brand)}</span></div>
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

function loadPlaywright() {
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
  return null;
}

async function renderWithPlaywright(pw, jobs) {
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    for (const job of jobs) {
      const page = await browser.newPage({ viewport: { width: job.width, height: job.height }, deviceScaleFactor: 1 });
      await page.setContent(job.html, { waitUntil: 'networkidle' });
      if (job.fonts) {
        const ok = await page.evaluate(async (fonts) => {
          await Promise.all(fonts.map((f) => document.fonts.load(f)));
          await document.fonts.ready;
          return fonts.map((f) => document.fonts.check(f));
        }, job.fonts);
        if (ok.includes(false)) throw new Error(`${job.out}: web fonts failed to load (${job.fonts.join(', ')})`);
      }
      await page.screenshot({ path: job.out, omitBackground: !!job.transparent, clip: { x: 0, y: 0, width: job.width, height: job.height } });
      await page.close();
    }
  } finally { await browser.close(); }
}

function renderWithChromeCli(jobs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb397-'));
  for (const [i, job] of jobs.entries()) {
    const file = path.join(tmp, `job${i}.html`);
    fs.writeFileSync(file, job.html);
    execFileSync(CHROME, [
      '--headless=new', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1',
      ...(job.transparent ? ['--default-background-color=00000000'] : []),
      '--virtual-time-budget=10000', `--window-size=${job.width},${job.height}`,
      `--screenshot=${job.out}`, pathToFileURL(file).href,
    ], { stdio: 'ignore' });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

async function renderAssets(meta, fontsUrl) {
  const wrap = (svg, size) => `<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent;width:${size}px;height:${size}px;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bb397-ico-'));
  const icon = (size, bg, out) => ({ width: size, height: size, transparent: !bg, html: wrap(dotSvg(size, bg), size), out });
  const jobs = [
    icon(16, null, path.join(tmp, 'ico-16.png')),
    icon(32, null, path.join(tmp, 'ico-32.png')),
    icon(48, null, path.join(tmp, 'ico-48.png')),
    icon(32, null, path.join(OUT, 'favicon-32.png')),
    icon(192, BRAND.paper, path.join(OUT, 'favicon-192.png')),
    icon(512, BRAND.paper, path.join(OUT, 'favicon-512.png')),
    icon(180, BRAND.paper, path.join(OUT, 'apple-touch-icon.png')),
    { width: 1200, height: 630, html: ogHtml(meta, fontsUrl), out: path.join(OUT, 'og-image.png'),
      fonts: ['800 92px "Rethink Sans"', '500 24px "JetBrains Mono"'] },
  ];
  const found = loadPlaywright();
  if (found) {
    console.log('render: playwright-core from', found.from);
    await renderWithPlaywright(found.pw, jobs);
  } else {
    console.log('render: playwright-core not found, using google-chrome --headless CLI');
    renderWithChromeCli(jobs);
  }
  const ico = icoFromPngs([16, 32, 48].map((s) => fs.readFileSync(path.join(tmp, `ico-${s}.png`))));
  fs.writeFileSync(path.join(OUT, 'favicon.ico'), ico);
  fs.rmSync(tmp, { recursive: true, force: true });
}

async function main() {
  const src = fs.readFileSync(SOURCE_HTML, 'utf8');
  const meta = readMeta();
  const fontsUrl = (src.match(/@import url\('([^']+)'\)/) || [])[1];
  if (!fontsUrl) throw new Error('Google Fonts @import not found in source');

  const { html, images } = buildHtml(src, meta);
  fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  for (const img of images) {
    fs.writeFileSync(path.join(OUT, 'img', img.name), img.bytes);
    console.log(`img/${img.name}  ${img.width}x${img.height}  ${img.bytes.length} bytes`);
  }

  fs.writeFileSync(path.join(OUT, 'favicon.svg'), dotSvg(64, null) + '\n');
  fs.writeFileSync(path.join(OUT, 'site.webmanifest'), JSON.stringify({
    name: meta.title,
    short_name: meta.short_name || 'Day 1',
    start_url: './',
    scope: './',
    display: 'browser',
    theme_color: BRAND.red,
    background_color: BRAND.paper,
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

  if (RENDER) await renderAssets(meta, fontsUrl);
  console.log('built', path.relative(ROOT, path.join(OUT, 'index.html')));
}

main().catch((e) => { console.error('build failed:', e.message); process.exit(1); });
