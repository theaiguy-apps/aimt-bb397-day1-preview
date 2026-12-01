#!/usr/bin/env node
// Browser QA for the built page: serves the tree on localhost, then at several widths checks
// type floors, overflow, kit fonts, network, copy buttons and reduced motion, and saves screenshots.
//   node tools/qa.mjs [screenshot-dir]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './build.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, '..', 'shots-restyle'));
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const PAGE = `${BASE}/build-your-ai-employee/day-1/`;
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
};

const { pw } = loadPlaywright();
const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const VIEWPORTS = [[375, 812], [390, 844], [768, 1024], [1024, 768], [1180, 900], [1280, 800], [1440, 900]];
try {
  for (const [w, h] of VIEWPORTS) {
    const phone = w < 500;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()} ${m.text()}`); });
    page.on('request', (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:')) problems.push('external request ' + r.url()); });
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    await page.goto(PAGE, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(async () => {
      for (const img of document.images) { img.scrollIntoView({ behavior: 'instant' }); await img.decode().catch(() => {}); }
      scrollTo({ top: 0, behavior: 'instant' });
    });
    const tag = `${w}`;

    const r = await page.evaluate(({ phone, w }) => {
      const fam = (el) => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
      const shown = (el) => {
        const cs = getComputedStyle(el); const rc = el.getBoundingClientRect();
        return cs.visibility !== 'hidden' && rc.width > 1 && rc.height > 1;
      };
      const srOnly = (el) => { const t = el.closest('thead'); return t && getComputedStyle(t).position === 'absolute'; };
      const min = {}; const lows = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        if (!shown(el) || srOnly(el)) continue;
        const f = fam(el); const s = parseFloat(getComputedStyle(el).fontSize);
        if (!(f in min) || s < min[f].size) min[f] = { size: s, el: el.tagName.toLowerCase() + '.' + el.className };
        const floor = f === 'Cinzel' ? 12 : f === 'Cormorant Garamond' ? 15 : 14;
        if (s < floor - 0.01) lows.push(`${f} ${s}px <${el.tagName.toLowerCase()} class="${el.className}">`);
      }
      const bodyFloor = phone ? 19 : w >= 1440 ? 22 : 19;
      const bodySel = '.lede, .sec-lede, section p:not(.shot-c *), section li, td:nth-child(3), .step-d, .note p';
      const bodyLow = [...document.querySelectorAll(bodySel)].filter((el) => shown(el) && !el.closest('.shot-c, .mock'))
        .map((el) => [el, parseFloat(getComputedStyle(el).fontSize)]).filter(([, s]) => s < bodyFloor - 0.01)
        .map(([el, s]) => `${s}px <${el.tagName.toLowerCase()} class="${el.className}">`);
      const p = document.querySelector('section p');
      const lh = parseFloat(getComputedStyle(p).lineHeight) / parseFloat(getComputedStyle(p).fontSize);
      const btns = [...document.querySelectorAll('.btn, .copy, .navlinks a')].filter(shown).map((b) => {
        const rc = b.getBoundingClientRect(); return { cls: b.className || 'nav', h: rc.height, w: rc.width, right: rc.right };
      });
      const radius = [...document.querySelectorAll('body *')].filter((el) => {
        const v = getComputedStyle(el).borderTopLeftRadius; return v !== '0px' && v !== '1px' && v !== '50%' && !el.matches('.step-n, svg *');
      }).map((el) => el.tagName + '.' + el.className);
      const header = document.querySelector('.top').getBoundingClientRect();
      const navWrapped = [...document.querySelectorAll('.navlinks a')].some((a) => a.getBoundingClientRect().height > 50);
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        min, lows, bodyLow, lh,
        smallBtns: btns.filter((b) => b.h < (b.cls.includes('btn') ? 52 : 44) - 0.5).map((b) => `${b.cls} ${b.h}px`),
        offBtns: btns.filter((b) => b.right > innerWidth + 0.5 && !b.cls.includes('nav')).map((b) => b.cls),
        radius: [...new Set(radius)],
        fonts: ['300 20px "Cormorant Garamond"', 'italic 300 20px "Cormorant Garamond"', '400 20px "Cormorant Garamond"', '500 14px "Cinzel"'].map((f) => document.fonts.check(f)),
        loadedFaces: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.style}`),
        headerH: header.height,
        navWrapped,
        imgs: [...document.images].map((i) => i.complete && i.naturalWidth > 0),
        themeColor: document.querySelector('meta[name=theme-color]').content,
        bg: getComputedStyle(document.documentElement).backgroundColor,
      };
    }, { phone, w });

    console.log(`── ${w}x${h}`);
    check(r.overflow <= 0, `${tag}: no horizontal overflow`, `(${r.overflow}px)`);
    check(r.fonts.every(Boolean), `${tag}: kit fonts loaded (Cormorant 300/300i/400, Cinzel 500)`, r.loadedFaces.join(', '));
    check(r.lows.length === 0, `${tag}: type floors (Cormorant ≥15, Cinzel ≥12, mono ≥14)`,
      Object.entries(r.min).map(([f, v]) => `${f} min ${v.size}px`).join('; ') + (r.lows.length ? '\n   ' + r.lows.slice(0, 8).join('\n   ') : ''));
    check(r.bodyLow.length === 0, `${tag}: running copy ≥ ${phone ? 19 : w >= 1440 ? 22 : 19}px`, r.bodyLow.slice(0, 6).join(' | '));
    check(Math.abs(r.lh - 1.65) < 0.01, `${tag}: body line-height 1.65`, `(${r.lh.toFixed(3)})`);
    check(r.smallBtns.length === 0, `${tag}: buttons ≥52px, copy/nav ≥44px`, r.smallBtns.join(', '));
    check(r.offBtns.length === 0, `${tag}: no button overflows the viewport`, r.offBtns.join(', '));
    check(r.radius.length === 0, `${tag}: no rounded corners beyond 1px / 50% numerals`, r.radius.slice(0, 5).join(', '));
    check(!r.navWrapped, `${tag}: nav labels on one line`);
    check(r.imgs.every(Boolean), `${tag}: screenshots load`);

    await page.screenshot({ path: path.join(SHOTS, `${tag}-fold.png`) });
    if (w === 390 || w === 768 || w === 1440) {
      await page.screenshot({ path: path.join(SHOTS, `${tag}-full.png`), fullPage: true });
    }

    if (w === 390 || w === 1440) {
      const copyResults = [];
      const n = await page.locator('button.copy').count();
      for (let i = 0; i < n; i++) {
        const b = page.locator('button.copy').nth(i);
        await b.scrollIntoViewIfNeeded();
        await b.click();
        await page.waitForTimeout(150);
        const state = await b.evaluate((el) => ({ text: el.textContent, done: el.classList.contains('done') }));
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        const want = await b.evaluate((el) => el.closest('.code').querySelector('pre').innerText);
        copyResults.push(state.text === '✓ Copied' && state.done && clip === want);
      }
      const toast = await page.evaluate(() => { const t = document.getElementById('toast'); return t && t.classList.contains('show') && getComputedStyle(t).opacity; });
      check(n === 6 && copyResults.every(Boolean), `${tag}: all 6 copy buttons copy the literal <pre> text`, `[${copyResults.join(', ')}]`);
      check(!!toast, `${tag}: toast shows after copy`);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(250);
      const prog = await page.evaluate(() => parseFloat(document.getElementById('prog').style.width));
      check(prog > 95, `${tag}: progress bar tracks scroll`, `(${prog.toFixed(1)}%)`);
      await page.locator('.navlinks a[href="#skills"]').click();
      await page.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        await wait(100);
        for (let i = 0; i < 40; i++) { const y = scrollY; await wait(200); if (scrollY === y) break; }
      });
      const navTop = await page.evaluate(() => {
        const s = document.getElementById('skills').getBoundingClientRect().top;
        return { s, hdr: document.querySelector('.top').getBoundingClientRect().bottom };
      });
      check(navTop.s >= navTop.hdr - 2 && navTop.s < navTop.hdr + 60, `${tag}: in-page nav lands #skills just below the sticky header`, JSON.stringify(navTop));
      await page.screenshot({ path: path.join(SHOTS, `${tag}-skills.png`) });
    }
    check(problems.length === 0, `${tag}: no console errors, failed or external requests`, problems.slice(0, 5).join(' | '));
    await ctx.close();
  }

  console.log('── reduced motion');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  const rm = await page.evaluate(() => {
    const els = [...document.querySelectorAll('body *')];
    return {
      moving: els.filter((el) => { const cs = getComputedStyle(el); return parseFloat(cs.transitionDuration) > 0 || cs.animationName !== 'none'; }).map((el) => el.className).slice(0, 5),
      hidden: els.filter((el) => { const cs = getComputedStyle(el); return (cs.opacity === '0' || cs.visibility === 'hidden') && !el.closest('#toast'); }).map((el) => el.className).slice(0, 5),
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
    };
  });
  check(rm.moving.length === 0 && rm.scroll === 'auto', 'reduced motion: no transitions/animations, instant scroll', rm.moving.join(', '));
  check(rm.hidden.length === 0, 'reduced motion: nothing hidden', rm.hidden.join(', '));
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`\nscreenshots: ${SHOTS}`);
console.log(failures ? `${failures} QA check(s) FAILED` : 'ALL QA CHECKS PASSED');
process.exit(failures ? 1 : 0);
