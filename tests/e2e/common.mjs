// 빌드한 dist를 저장소 하위 경로(/labaccess/)로 띄우고 실제 Chromium으로 조작한다. GitHub Pages와 같은 정적 제공 조건이다.
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = fileURLToPath(new URL('../../dist', import.meta.url)), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
export async function open({ calm = true, exact = true, ...options } = {}) {
  const hits = [], bad = [];
  const srv = createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]); hits.push(u); const f = join(DIST, u.replace(/^\/labaccess\//, '/').replace(/\/$/, '/index.html'));
    if (!u.startsWith('/labaccess/') || !f.startsWith(DIST) || !existsSync(f)) { bad.push(u); r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPE[extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f));
  });
  await new Promise(ok => srv.listen(0, ok));
  const other = { firefox, webkit }[process.env.BROWSER]; // 기본은 Chromium. BROWSER=firefox, webkit으로 다른 엔진에서도 돌린다.
  const browser = other ? await other.launch(process.env.BROWSER === 'firefox' ? { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } } : {}) : await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...options }), page = await ctx.newPage(), errors = [];
  if (calm) await ctx.addInitScript(() => { try { localStorage.setItem('la-calm', '1'); } catch { /* 격리된 iframe */ } });
  if (exact) await ctx.addInitScript(() => { try { localStorage.setItem('la-exact', '1'); } catch { /* 격리된 iframe */ } });
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const base = `http://localhost:${srv.address().port}/labaccess/`; let failed = 0;
  const ok = (name, v, more = '') => { if (!v) failed++; console.log(`${v ? 'PASS' : 'FAIL'} ${name}${more !== '' ? ` (${more})` : ''}`); };
  const go = async h => { await page.goto(`${base}#/${h}`); await page.waitForTimeout(300); };
  const read = async () => Object.fromEntries(await page.locator('[data-out]').evaluateAll(l => l.map(e => [e.dataset.out, e.textContent])));
  const until = async (f, ms = 6000) => { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await f(); if (v) return v; await page.waitForTimeout(80); } return v; };
  const at = async id => { const p = await page.evaluate(i => window.__lab.locate(i), id); if (!p) throw new Error(`3D 부품 없음: ${id}`); return p; };
  const press = async id => { const p = await at(id); await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); };
  const drag = async (id, dx, dy = 0) => { const p = await at(id); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + dx, p.y + dy, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(120); };
  const lab3d = async () => { await page.waitForFunction(() => window.__lab); await until(async () => Object.keys(await read()).length); await page.getByRole('tab', { name: '조작' }).click(); await page.waitForTimeout(700); await page.locator('.v-top .seg').first().locator('button').first().click(); await page.waitForTimeout(250); };
  const close = async (exit = true) => { await browser.close(); srv.close(); if (!exit) return; console.log(failed ? `실패 ${failed}건` : '모두 통과'); process.exit(failed ? 1 : 0); };
  return { page, ctx, base, hits, bad, errors, ok, go, read, until, at, press, drag, lab3d, close, shot: n => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, `${n}.png`), fullPage: true }) };
}
