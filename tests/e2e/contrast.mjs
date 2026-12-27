// 고대비 화면에서 모든 글자가 바탕과 7:1 이상 차이 나는지 자동으로 본다. 저시력 사용자의 시험은 아니다.
import { readFileSync } from 'node:fs';
import { open } from './common.mjs';
const os = await open({ contrast: 'more' }); await os.go(''); const auto = await os.page.evaluate(() => document.documentElement.dataset.contrast); await os.close(false);
const t = await open({ exact: false }), { page, ok } = t, axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8'); ok('기기의 고대비 설정을 따름', auto === 'on');
const root = () => page.evaluate(() => document.documentElement.dataset.contrast), sw = page.getByRole('switch', { name: '고대비 화면' });
await t.go(''); await page.waitForSelector('.labs'); ok('처음에는 보통 화면', (await root()) !== 'on');
await sw.focus(); await page.keyboard.press('Space'); ok('키보드로 고대비를 켬', (await root()) === 'on'); await page.reload(); await page.waitForSelector('.labs'); ok('새로고침해도 고대비가 남음', (await root()) === 'on');

const check = async name => { await page.evaluate(axe); const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], rules: { 'color-contrast-enhanced': { enabled: true } }, iframes: false }).catch(e => ({ violations: [{ id: String(e), nodes: [{ target: '', any: [] }] }] }))); ok(`고대비 7:1 ${name}`, !r.violations.length, r.violations.map(q => `${q.id}×${q.nodes.length} ${q.nodes.slice(0, 4).map(n => `${n.target} ${n.any[0]?.data?.contrastRatio ?? ''}`).join(', ')}`).join(' / ')); };
for (const h of ['', 'make', 'verify', 'lab/magnetic-field/pre', 'lab/magnetic-field/in', 'lab/magnetic-field/exit', 'lab/magnetic-field/post', 'lab/magnetic-field/whatif', 'lab/magnetic-field/about', 'lab/billiards-mechanics/pre', 'lab/albumin-biuret-standard-curve/pre']) { await t.go(h); await page.waitForTimeout(900); await check(h || '목록'); await t.shot(`hc-${h.replaceAll('/', '-') || 'home'}`); }
// 값이 있어야 나오는 표, 그래프, 점검 카드도 본다.
await t.go('lab/magnetic-field/in'); await page.getByRole('button', { name: /시험용 가상 데이터/ }).click(); await page.getByRole('button', { name: /불러오기$/ }).nth(1).click(); await page.waitForTimeout(300); await check('CSV 창'); await page.getByRole('button', { name: /줄 추가$/ }).last().click(); await page.waitForTimeout(500); await page.locator('.data input').nth(1).fill(''); await page.keyboard.press('Tab'); await page.waitForTimeout(300); await check('값이 있는 표'); await t.shot('hc-in-data');
await t.go('lab/magnetic-field/exit'); await page.waitForTimeout(1500); await check('값이 있는 점검'); await t.shot('hc-exit-data');
await t.go('lab/magnetic-field/in'); await page.getByRole('button', { name: /시험용 가상 데이터/ }).click(); await page.locator('.data input').nth(1).fill('300'); await page.keyboard.press('Tab'); await page.waitForTimeout(300); await t.go('lab/magnetic-field/exit'); await page.waitForSelector('.cmp'); await page.waitForTimeout(500); await check('고치기 전후 비교'); await t.shot('hc-compare');

await t.go('lab/magnetic-field/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(800); for (const n of ['조작', '연결', '안내']) { await page.getByRole('tab', { name: n }).click(); await page.waitForTimeout(150); await check(`${n} 탭`); }
await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(300); ok('휴대폰 폭에서 가로로 넘치지 않음', (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1); await t.shot('hc-phone');
ok('콘솔 오류 없음', !t.errors.length, t.errors.join()); await t.close();
