#!/usr/bin/env node
// Checks the built, restyled page against tools/original.html and the BB-397 brief. Exit code 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const SOURCE_HTML = process.env.SOURCE_HTML || path.join(TOOLS, 'original.html');
const META_JSON = process.env.META_JSON || path.join(TOOLS, 'meta.json');
const OUT = path.join(ROOT, 'build-your-ai-employee/day-1');
const URL = 'https://aimarketing.team/build-your-ai-employee/day-1/';
const BRAND = 'AI Marketing Team Challenge';
const SUBSTITUTIONS = [
  ['Purely Personal · AI Employee Challenge', BRAND],
  ['Purely Personal · Day 1 · Build the Brain', 'AI Marketing Team Challenge · Day 1 · Build the Brain'],
];
const SOURCE_TITLE = 'Day 1 · The Brain and the Hands';
const SOURCE_DESC = 'Day 1: build the brain of your AI employee in three steps, install twelve skills, publish one post.';

const src = fs.readFileSync(SOURCE_HTML, 'utf8');
const built = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
const meta = JSON.parse(fs.readFileSync(META_JSON, 'utf8'));

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
  return ok;
};

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const bodyOf = (html) => html.slice(html.indexOf('<body'));
const headOf = (html) => (html.match(/<head>[\s\S]*?<\/head>/) || [''])[0];
function visibleText(html) {
  return decode(bodyOf(html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ').trim();
}
const hrefs = (html) => [...html.matchAll(/\shref="([^"]*)"/g)].map((m) => decode(m[1]));
const scripts = (html) => [...bodyOf(html).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const allCss = (html) => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

function webpSize(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
  return null;
}
function pngSize(buf) {
  if (buf.length < 26 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

console.log('── 1. visible text');
{
  let tSrc = visibleText(src);
  for (const [from, to] of SUBSTITUTIONS) tSrc = tSrc.split(from).join(to);
  const tOut = visibleText(built);
  if (!check(tSrc === tOut, 'visible text equals source after the two brand substitutions', `(${tOut.length} chars)`)) {
    let i = 0; while (i < tSrc.length && tSrc[i] === tOut[i]) i++;
    console.log(`   first diff at char ${i}\n   want: …${tSrc.slice(Math.max(0, i - 50), i + 70)}…\n   got:  …${tOut.slice(Math.max(0, i - 50), i + 70)}…`);
  }
  for (const id of ['prog', 'start', 'project', 'brain', 'skills', 'post', 'homework']) {
    check(new RegExp(`\\sid="${id}"`).test(built), `id="${id}" kept`);
  }
  const ord = (html) => [...bodyOf(html).matchAll(/<section id="(\w+)"/g)].map((m) => m[1]).join();
  check(ord(built) === ord(src), 'section order unchanged', `(${ord(built)})`);
  const copies = (html) => (bodyOf(html).match(/<button class="copy">Copy<\/button>/g) || []).length;
  const pres = (html) => [...bodyOf(html).matchAll(/<pre>([\s\S]*?)<\/pre>/g)].map((m) => m[1]);
  check(copies(built) === 6 && copies(src) === 6, '6 copy buttons', `(${copies(built)})`);
  check(JSON.stringify(pres(built)) === JSON.stringify(pres(src)), '<pre> contents byte-identical');
  const alts = (html) => [...html.matchAll(/\s(?:alt|aria-label)="([^"]*)"/g)].map((m) => m[1]);
  check(JSON.stringify(alts(built)) === JSON.stringify(alts(src)), 'alt / aria-label text unchanged');
}

console.log('── 2. links');
{
  const sBody = hrefs(bodyOf(src)), oBody = hrefs(bodyOf(built));
  check(JSON.stringify(sBody) === JSON.stringify(oBody), 'body hrefs identical to source (same set, same order)', `(${oBody.length} links)`);
  const missing = [...new Set(hrefs(src))].filter((h) => !hrefs(built).includes(h));
  check(missing.length === 0, 'no source href missing or changed', missing.join(' '));
  const extraOk = (h) => h === URL || /^(favicon(-\d+)?\.(svg|ico|png)|apple-touch-icon\.png|site\.webmanifest|fonts\.css|fonts\/[\w-]+\.woff2)$/.test(h);
  const extra = hrefs(headOf(built)).filter((h) => !extraOk(h));
  check(extra.length === 0, 'head hrefs limited to canonical, icons, manifest and local fonts', extra.join(' '));
  for (const h of ['#start', '#brain', '#skills', '#post', '#homework', 'https://day-1-icp-exercise.vercel.app/',
    'https://day-1-voice-dna.vercel.app/', 'https://day-1-business-brain-exercise.vercel.app/',
    'https://drive.google.com/drive/folders/1YTjyWhJBYzlJpJ7ibc2tZwBto0HgEiL8?usp=drive_link']) {
    check(oBody.includes(h), `link ${h}`);
  }
  const external = [...built.matchAll(/(?:src|href)="(https?:[^"]*)"|url\(\s*['"]?(https?:[^)'"]*)/g)].map((m) => m[1] || m[2])
    .filter((u) => !sBody.includes(u) && u !== URL);
  check(external.length === 0, 'no external resources besides the source links', external.join(' '));
}

console.log('── 3. brand line');
{
  const t = visibleText(built);
  check(t.includes(BRAND), `visible text contains "${BRAND}"`);
  check(!t.includes('Purely Personal'), 'visible text has no "Purely Personal"');
  check(!built.includes('Purely Personal'), 'built file has no "Purely Personal" anywhere (incl. script comment)');
  const sScript = scripts(src), oScript = scripts(built);
  check(sScript.length === oScript.length && oScript.every((s, i) => s === sScript[i].replace('/* ── Purely Personal · shared behaviours', '/* ── AI Marketing Team Challenge · shared behaviours')),
    'inline script identical to source apart from the comment brand');
}

console.log('── 4. head');
{
  const head = headOf(built);
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const has = (re, label) => check(re.test(head), label);
  const metaTag = (attr, key, val) => new RegExp(`<meta ${attr}="${rx(key)}" content="${rx(val)}">`);
  check(meta.title === SOURCE_TITLE && meta.description === SOURCE_DESC
    && meta.og_title === SOURCE_TITLE && meta.twitter_title === SOURCE_TITLE
    && meta.og_description === SOURCE_DESC && meta.twitter_description === SOURCE_DESC, 'meta.json title/description strings are the source strings');
  check(meta.site_name === BRAND && meta.og_image_brand === BRAND && meta.og_image_alt.endsWith(BRAND), 'meta.json brand fields use the new brand line');
  has(new RegExp(`<title>${rx(esc(SOURCE_TITLE))}</title>`), 'title = source title');
  has(metaTag('name', 'description', esc(SOURCE_DESC)), 'meta description = source description');
  has(new RegExp(`<link rel="canonical" href="${rx(URL)}">`), 'canonical');
  has(metaTag('name', 'robots', 'index,follow,max-image-preview:large'), 'robots index,follow,max-image-preview:large');
  check(!/noindex/.test(head), 'page is not noindex');
  has(metaTag('name', 'theme-color', '#070605'), 'theme-color #070605');
  for (const [k, v] of [
    ['og:type', 'website'], ['og:site_name', esc(BRAND)], ['og:title', esc(SOURCE_TITLE)],
    ['og:description', esc(SOURCE_DESC)], ['og:url', URL], ['og:locale', 'en_US'],
    ['og:image', URL + 'og-image.png'], ['og:image:width', '1200'], ['og:image:height', '630'],
    ['og:image:alt', esc(meta.og_image_alt)], ['og:image:type', 'image/png'],
  ]) has(metaTag('property', k, v), k);
  for (const [k, v] of [
    ['twitter:card', 'summary_large_image'], ['twitter:title', esc(SOURCE_TITLE)],
    ['twitter:description', esc(SOURCE_DESC)], ['twitter:image', URL + 'og-image.png'],
    ['twitter:image:alt', esc(meta.og_image_alt)],
  ]) has(metaTag('name', k, v), k);
  has(/<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/, 'icon svg');
  has(/<link rel="icon" href="favicon\.ico" sizes="16x16 32x32 48x48">/, 'icon ico');
  has(/<link rel="icon" href="favicon-32\.png" type="image\/png" sizes="32x32">/, 'icon png 32');
  has(/<link rel="icon" href="favicon-192\.png" type="image\/png" sizes="192x192">/, 'icon png 192');
  has(/<link rel="apple-touch-icon" href="apple-touch-icon\.png" sizes="180x180">/, 'apple-touch-icon');
  has(/<link rel="manifest" href="site\.webmanifest">/, 'manifest link');
  check(!/name="author"/.test(built), 'no meta author');
  const ldm = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || [];
  let ld = null; try { ld = ldm.length === 1 && JSON.parse(ldm[0].replace(/<\/?script[^>]*>/g, '')); } catch {}
  check(ld && ld['@type'] === 'WebPage' && ld.name === SOURCE_TITLE && ld.description === SOURCE_DESC && ld.url === URL && ld.inLanguage === 'en'
    && Object.keys(ld).sort().join() === ['@context', '@type', 'description', 'inLanguage', 'name', 'url'].join(),
  'JSON-LD: one WebPage with only name, description, url, inLanguage');
  const mf = JSON.parse(fs.readFileSync(path.join(OUT, 'site.webmanifest'), 'utf8'));
  check(mf.name === SOURCE_TITLE && mf.theme_color === '#070605' && mf.background_color === '#070605'
    && ['192x192', '512x512'].every((s) => mf.icons.some((i) => i.sizes === s)), 'site.webmanifest: name, #070605 colours, 192/512 icons');
}

console.log('── 4b. brand CSS rules');
{
  const css = allCss(built);
  check(!/@import|fonts\.googleapis|fonts\.gstatic/i.test(built), 'no @import / Google Fonts');
  check(!/\bInter\b|Rethink|JetBrains|sans-serif|system-ui/i.test(css), 'no Inter / Rethink Sans / JetBrains Mono / sans-serif in CSS');
  const families = [...css.matchAll(/font-family\s*:\s*([^;}]+)/g), ...css.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}]+)/g)].map((m) => m[1]);
  const okFamily = (f) => /var\(--(font-display|font-caps|c|r|mono)\)/.test(f) || /^\s*"Cormorant Garamond"|^\s*"Cinzel"|^\s*Georgia|^\s*'Times/.test(f)
    || /^ui-monospace, SFMono-Regular, Menlo, Consolas, monospace$/.test(f.trim());
  const bad = families.filter((f) => !okFamily(f));
  check(bad.length === 0, 'every font declaration uses Cormorant, Cinzel or (pre/code only) the system mono stack', bad.join(' | '));
  const monoUsers = [...css.matchAll(/([^{}]+)\{[^}]*var\(--mono\)[^}]*\}/g)].map((m) => m[1].trim().split('\n').pop().trim());
  check(monoUsers.every((s) => /^(\.code pre|code\.inl)$/.test(s)), 'system mono only on <pre> and code.inl', monoUsers.join(', '));
  const weights = [...css.matchAll(/font-weight\s*:\s*(\w+)/g)].map((m) => m[1]).filter((w) => !/^(var|300|400|500|inherit)$/.test(w));
  check(weights.length === 0 && !/font-weight\s*:\s*(bold|[6-9]00)/.test(css) && !/--fw-bold/.test(css), 'no bold weights', weights.join(' '));
  const radii = [...css.matchAll(/border-radius\s*:\s*([^;}]+)/g)].map((m) => m[1].trim())
    .filter((r) => !/^(0|var\(--r-(0|1|circle)\))$/.test(r));
  check(radii.length === 0, 'border-radius only 0 / 1px / 50%', radii.join(' '));
  const clips = (css.replace(/-webkit-background-clip/g, '').match(/background-clip\s*:\s*text/g) || []).length;
  check(clips <= 1, 'at most one background-clip:text (foil) rule', `(${clips})`);
  check(/:focus-visible\{outline:1px solid var\(--au\);outline-offset:5px;box-shadow:var\(--sh-focus\)\}/.test(css), 'focus: 1px gold outline, 5px offset, --sh-focus');
  check(/@media \(prefers-reduced-motion:reduce\)\{[^@]*transition:none !important/.test(css), 'prefers-reduced-motion stops motion');
  const tokens = fs.readFileSync(path.join(TOOLS, 'kit/tokens.css'), 'utf8').trim();
  check(css.includes(tokens), 'kit v2 tokens.css :root copied verbatim');
  check(/\.btn\{[^}]*min-height:52px/.test(css) && /\.copy\{[^}]*min-height:44px/.test(css), 'buttons min-height 52px, copy buttons 44px');
}

console.log('── 5. images, icons, fonts');
{
  const imgTags = [...built.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const srcImgTags = [...src.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  check(!/data:image\/webp/.test(built), 'no base64 webp left in page');
  for (const [i, name] of ['layout-a.webp', 'layout-b.webp'].entries()) {
    const file = path.join(OUT, 'img', name);
    const buf = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
    const dim = webpSize(buf);
    const tag = imgTags[i] || '';
    const b64 = (srcImgTags[i] || '').match(/base64,([^"]+)"/)?.[1];
    check(!!dim, `img/${name} exists, valid WebP`, dim ? `${dim.width}x${dim.height}, ${buf.length} bytes` : '');
    check(!!b64 && Buffer.from(b64, 'base64').equals(buf), `img/${name} byte-identical to the data URL in original.html`);
    check(!!dim && tag.includes(`src="img/${name}"`) && tag.includes(`width="${dim.width}"`) && tag.includes(`height="${dim.height}"`)
      && tag.includes('loading="lazy"') && tag.includes('decoding="async"'), `<img> ${i + 1}: img/${name} with width/height/lazy/async`);
    const attrs = (t) => t.replace(/ src="[^"]*"| width="\d+"| height="\d+"| loading="lazy"| decoding="async"/g, '');
    check(attrs(tag) === attrs(srcImgTags[i] || ''), `<img> ${i + 1}: alt/class unchanged`);
  }
  for (const [f, s] of Object.entries({ 'favicon-32.png': 32, 'favicon-192.png': 192, 'favicon-512.png': 512, 'apple-touch-icon.png': 180 })) {
    const p = path.join(OUT, f);
    const d = fs.existsSync(p) && pngSize(fs.readFileSync(p));
    check(d && d.width === s && d.height === s, `${f} ${s}x${s}`);
  }
  const touch = pngSize(fs.readFileSync(path.join(OUT, 'apple-touch-icon.png')));
  check(touch && (touch.colorType === 2 || touch.colorType === 0), 'apple-touch-icon.png is opaque (no alpha channel)');
  {
    const p = path.join(OUT, 'favicon.ico');
    const buf = fs.existsSync(p) ? fs.readFileSync(p) : Buffer.alloc(0);
    const n = buf.length > 6 ? buf.readUInt16LE(4) : 0;
    const sizes = [...Array(n)].map((_, i) => buf[6 + i * 16] || 256);
    check(buf.length > 6 && buf.readUInt16LE(2) === 1 && sizes.join() === '16,32,48', 'favicon.ico contains 16/32/48', `[${sizes.join(', ')}]`);
  }
  const mark = fs.readFileSync(path.join(TOOLS, 'kit/mark.svg'), 'utf8').trim();
  check(fs.readFileSync(path.join(OUT, 'favicon.svg'), 'utf8').trim() === mark, 'favicon.svg is the official kit mark.svg, unchanged');
  const inner = (s) => s.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/\s+/g, '');
  const headerSvg = (bodyOf(built).match(/<header[\s\S]*?<\/header>/)?.[0].match(/<svg[\s\S]*?<\/svg>/) || [''])[0];
  check(headerSvg && inner(headerSvg) === inner(mark) && /aria-hidden="true"/.test(headerSvg), 'header mark is the official mark.svg (aria-hidden)');

  const og = path.join(OUT, 'og-image.png');
  const d = fs.existsSync(og) && pngSize(fs.readFileSync(og));
  check(d && d.width === 1200 && d.height === 630, 'og-image.png is 1200x630', d ? `${d.width}x${d.height}` : 'missing');
  const pageText = visibleText(built);
  check(pageText.includes(meta.og_image_headline), 'OG headline appears verbatim on page');
  check(pageText.includes(meta.og_image_brand), 'OG brand line appears verbatim on page');
  check(meta.og_image_kicker.split(' · ').every((part) => pageText.includes(part)), 'OG kicker parts appear verbatim on page');

  const fontsCss = path.join(OUT, 'fonts.css');
  check(/<link rel="stylesheet" href="fonts\.css">/.test(built) && fs.existsSync(fontsCss), 'page links local fonts.css');
  const urls = fs.existsSync(fontsCss) ? [...fs.readFileSync(fontsCss, 'utf8').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/['"]/g, '')) : [];
  const preloads = [...built.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((m) => m[1]);
  const fontFiles = [...urls.map((u) => path.resolve(OUT, u)), ...preloads.map((u) => path.resolve(OUT, u))];
  const badFonts = fontFiles.filter((f) => !fs.existsSync(f) || fs.readFileSync(f).toString('ascii', 0, 4) !== 'wOF2');
  check(urls.length === 6 && badFonts.length === 0, 'all font files referenced by fonts.css / preloads exist as woff2', `(${urls.length} faces, ${preloads.length} preloads)${badFonts.length ? ' missing: ' + badFonts.join(' ') : ''}`);
}

console.log('── 6. preview root');
{
  const rootIdx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check(/<meta name="robots" content="noindex">/.test(rootIdx) && /href="build-your-ai-employee\/day-1\/"/.test(rootIdx)
    && hrefs(rootIdx).length === 1, 'root index.html: noindex + single relative link');
  check(fs.existsSync(path.join(ROOT, '.nojekyll')), '.nojekyll');
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
