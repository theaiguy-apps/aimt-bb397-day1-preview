#!/usr/bin/env node
// Checks the built page against the source. Exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const SOURCE_HTML = process.env.SOURCE_HTML || path.resolve(TOOLS, 'original.html');
const META_JSON = process.env.META_JSON || path.resolve(TOOLS, 'meta.json');
const OUT = path.join(ROOT, 'build-your-ai-employee/day-1');
const URL = 'https://aimarketing.team/build-your-ai-employee/day-1/';

const src = fs.readFileSync(SOURCE_HTML, 'utf8');
const built = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const meta = JSON.parse(fs.readFileSync(META_JSON, 'utf8'));

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
};

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function visibleText(html) {
  const body = html.slice(html.indexOf('<body'));
  return decode(body
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ').trim();
}
const hrefs = (html) => [...html.matchAll(/\shref="([^"]*)"/g)].map((m) => m[1]);
const bodyOf = (html) => html.slice(html.indexOf('<body'));

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  return null;
}
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

console.log('── (a) visible text');
const tSrc = visibleText(src), tOut = visibleText(built);
check(tSrc === tOut, 'visible text identical', `(${tSrc.length} chars)`);
if (tSrc !== tOut) {
  let i = 0; while (tSrc[i] === tOut[i]) i++;
  console.log('   first diff at', i, '\n   src:', tSrc.slice(i - 40, i + 60), '\n   out:', tOut.slice(i - 40, i + 60));
}

console.log('── (b) links');
const hSrc = hrefs(bodyOf(src)), hOut = hrefs(bodyOf(built));
check(JSON.stringify(hSrc) === JSON.stringify(hOut), 'body hrefs identical (same set, same order)', `(${hSrc.length} links)`);
check(JSON.stringify([...new Set(hrefs(src))].sort()) === JSON.stringify([...new Set(hrefs(built).filter((h) => hrefs(src).includes(h)))].sort()),
  'every source href still present');

console.log('── (b2) DOM unchanged apart from the allowed edits');
const head = built.match(/<head>[\s\S]*?<\/head>/)[0];
let restored = built;
const descTag = `<meta name="description" content="`;
const afterDesc = restored.indexOf('>', restored.indexOf(descTag)) + 1;
restored = restored.slice(0, afterDesc) + '\n' + restored.slice(restored.indexOf('<style>', afterDesc));
restored = restored
  .replace(/<title>[^<]*<\/title>/, (src.match(/<title>[^<]*<\/title>/) || [''])[0])
  .replace(/<meta name="description" content="[^"]*">/, (src.match(/<meta name="description" content="[^"]*">/) || [''])[0])
  .replace(/ src="img\/([\w-]+\.webp)" width="\d+" height="\d+" loading="lazy" decoding="async"/g,
    (_, f) => ` src="data:image/webp;base64,${fs.readFileSync(path.join(OUT, 'img', f)).toString('base64')}"`);
check(restored === src, 'reverting head additions + img extraction reproduces original.html byte-for-byte');

console.log('── (c) head tags');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const has = (re, label) => check(re.test(head), label);
const metaTag = (attr, key, val) => new RegExp(`<meta ${attr}="${key.replace(/[:]/g, '\\:')}" content="${val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">`);
has(new RegExp(`<title>${esc(meta.title)}</title>`), 'title = meta.json title');
has(metaTag('name', 'description', esc(meta.description)), 'meta description = meta.json description');
const info = (same, label) => console.log(`${same ? 'PASS' : 'INFO'}  ${label}${same ? '' : '  (differs: new text supplied via meta.json)'}`);
info(meta.title === src.match(/<title>([^<]*)<\/title>/)[1], 'meta.json title equals source <title>');
info(meta.description === src.match(/<meta name="description" content="([^"]*)">/)[1], 'meta.json description equals source description');
has(new RegExp(`<link rel="canonical" href="${URL}">`), 'canonical');
has(metaTag('name', 'robots', 'index,follow,max-image-preview:large'), 'robots');
has(metaTag('name', 'theme-color', '#e90d41'), 'theme-color #e90d41');
for (const [k, v] of [
  ['og:type', 'website'], ['og:site_name', esc(meta.site_name)], ['og:title', esc(meta.og_title)],
  ['og:description', esc(meta.og_description)], ['og:url', URL], ['og:locale', 'en_US'],
  ['og:image', URL + 'og-image.png'], ['og:image:width', '1200'], ['og:image:height', '630'],
  ['og:image:alt', esc(meta.og_image_alt)], ['og:image:type', 'image/png'],
]) has(metaTag('property', k, v), k);
for (const [k, v] of [
  ['twitter:card', 'summary_large_image'], ['twitter:title', esc(meta.twitter_title)],
  ['twitter:description', esc(meta.twitter_description)], ['twitter:image', URL + 'og-image.png'],
  ['twitter:image:alt', esc(meta.og_image_alt)],
]) has(metaTag('name', k, v), k);
has(/<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/, 'icon svg');
has(/<link rel="icon" href="favicon\.ico"[^>]*>/, 'icon ico');
has(/<link rel="icon" href="favicon-32\.png"[^>]*>/, 'icon png 32');
has(/<link rel="apple-touch-icon" href="apple-touch-icon\.png"[^>]*>/, 'apple-touch-icon');
has(/<link rel="manifest" href="site\.webmanifest">/, 'manifest link');
check(!/name="author"/.test(head), 'no meta author');
const ldm = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
let ld = null; try { ld = ldm && JSON.parse(ldm[1]); } catch {}
check(ld && ld['@type'] === 'WebPage' && ld.name === meta.title && ld.description === meta.description && ld.url === URL && ld.inLanguage === 'en'
  && Object.keys(ld).sort().join() === ['@context', '@type', 'description', 'inLanguage', 'name', 'url'].join(),
  'JSON-LD WebPage with only name, description, url, inLanguage');
const mf = JSON.parse(fs.readFileSync(path.join(OUT, 'site.webmanifest'), 'utf8'));
check(mf.name === meta.title && ['192x192', '512x512'].every((s) => mf.icons.some((i) => i.sizes === s)), 'site.webmanifest name + 192/512 icons');

console.log('── (d) image + icon files');
const imgTags = [...built.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
const srcImgTags = [...src.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
check(!/data:image\/webp/.test(built), 'no base64 webp left in page');
for (const [i, name] of ['layout-a.webp', 'layout-b.webp'].entries()) {
  const file = path.join(OUT, 'img', name);
  const exists = fs.existsSync(file);
  const buf = exists ? fs.readFileSync(file) : Buffer.alloc(0);
  const dim = exists ? webpSize(buf) : null;
  const tag = imgTags[i] || '';
  const b64 = (srcImgTags[i] || '').match(/base64,([^"]+)"/)?.[1];
  check(exists && dim, `img/${name} exists, valid WebP`, dim ? `${dim.width}x${dim.height}, ${buf.length} bytes` : '');
  check(b64 && Buffer.from(b64, 'base64').equals(buf), `img/${name} byte-identical to embedded base64`);
  check(dim && tag.includes(`src="img/${name}"`) && tag.includes(`width="${dim.width}"`) && tag.includes(`height="${dim.height}"`)
    && tag.includes('loading="lazy"') && tag.includes('decoding="async"'), `<img> ${i + 1} points at img/${name} with width/height/lazy/async`);
  const attrs = (t) => t.replace(/ src="[^"]*"| width="\d+"| height="\d+"| loading="lazy"| decoding="async"/g, '');
  check(attrs(tag) === attrs(srcImgTags[i] || ''), `<img> ${i + 1} alt/class unchanged`);
}
const icons = { 'favicon-32.png': 32, 'favicon-192.png': 192, 'favicon-512.png': 512, 'apple-touch-icon.png': 180 };
for (const [f, s] of Object.entries(icons)) {
  const p = path.join(OUT, f);
  const d = fs.existsSync(p) && pngSize(fs.readFileSync(p));
  check(d && d.width === s && d.height === s, `${f} ${s}x${s}`);
}
{
  const buf = fs.readFileSync(path.join(ROOT, 'build-your-ai-employee/day-1/apple-touch-icon.png'));
  check(pngSize(buf).colorType === 2, 'apple-touch-icon.png is opaque (RGB, no alpha)');
}
{
  const p = path.join(OUT, 'favicon.ico');
  const buf = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
  const n = buf.length > 6 ? buf.readUInt16LE(4) : 0;
  const sizes = [...Array(n)].map((_, i) => buf[6 + i * 16] || 256);
  check(buf.readUInt16LE?.(2) === 1 && sizes.join() === '16,32,48', 'favicon.ico contains 16/32/48', `[${sizes.join(', ')}]`);
}
check(fs.existsSync(path.join(OUT, 'favicon.svg')) && fs.readFileSync(path.join(OUT, 'favicon.svg'), 'utf8').includes('#e90d41'), 'favicon.svg (red dot)');

console.log('── (e) OG image');
{
  const p = path.join(OUT, 'og-image.png');
  const d = fs.existsSync(p) && pngSize(fs.readFileSync(p));
  check(d && d.width === 1200 && d.height === 630, 'og-image.png is 1200x630', d ? `${d.width}x${d.height}` : 'missing');
  const pageText = visibleText(src);
  check(pageText.includes(meta.og_image_headline.replace(/\s+/g, ' ')), 'OG headline appears verbatim on page');
  check(pageText.includes(meta.og_image_brand), 'OG brand line appears verbatim on page');
  check(meta.og_image_kicker.split(' · ').every((part) => pageText.includes(part)), 'OG kicker parts appear verbatim on page');
}

console.log('── preview root');
const rootIdx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
check(/<meta name="robots" content="noindex">/.test(rootIdx) && /href="build-your-ai-employee\/day-1\/"/.test(rootIdx)
  && hrefs(rootIdx).length === 1, 'root index.html: noindex + single relative link');
check(fs.existsSync(path.join(ROOT, '.nojekyll')), '.nojekyll');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
