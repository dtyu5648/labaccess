// 빠진 값을 찾고, 채우고, 무엇을 할 수 있게 됐는지 보는 흐름. 값은 두 원판의 질량이 같다고 놓고 만든 합성 자료다.
import { readFileSync } from 'node:fs';
import { open } from './common.mjs';
const t = await open(), { page, ok, until } = t, axe = process.env.AXE && readFileSync(process.env.AXE, 'utf8');
const H = ['원판 1 질량 (kg)', '원판 2 저울 질량 (kg)', '원판 1 충돌 전 x 속도 (m/s)', '원판 1 충돌 전 y 속도 (m/s)', '원판 1 충돌 후 x 속도 (m/s)', '원판 1 충돌 후 y 속도 (m/s)', '원판 2 충돌 전 x 속도 (m/s)', '원판 2 충돌 전 y 속도 (m/s)', '원판 2 충돌 후 x 속도 (m/s)', '원판 2 충돌 후 y 속도 (m/s)'];
const rows = [[0.5, 30], [0.45, 40], [0.55, 25], [0.6, 35], [0.4, 50]].map(([u, deg]) => { const a = deg * Math.PI / 180, n = u * Math.cos(a), s = u * Math.sin(a); return [0.05, 0.05, u, 0, '', -s * Math.cos(a), 0, 0, n * Math.cos(a), n * Math.sin(a)].map(v => (v === '' ? '' : v.toFixed(3))); }), speed = [[0.5, 30], [0.45, 40], [0.55, 25], [0.6, 35], [0.4, 50]].map(([u, deg]) => (u * Math.sin(deg * Math.PI / 180) ** 2).toFixed(3));
const at = async p => { await t.go(`lab/billiards-mechanics/${p}`); await page.waitForTimeout(300); await page.locator('.runs button').nth(2).click(); await page.waitForTimeout(300); }, look = async () => { await at('exit'); await page.waitForSelector('.verdict'); await page.waitForTimeout(700); }, cmp = page.locator('.cmp');
await at('in'); await page.locator('input[type=file]').setInputFiles({ name: 'blank.csv', mimeType: 'text/csv', buffer: Buffer.from([H, ...rows].map(r => r.join(',')).join('\n')) }); await page.waitForSelector('.modal'); await page.locator('.modal .btn.primary').click(); await page.waitForTimeout(300);
await look(); ok('처음 볼 때는 비교가 없음', !(await cmp.count())); const before = await page.locator('.can li.no').count(); ok('빠진 값 때문에 못 하는 분석이 있음', before > 0, `${before}개`); await t.shot('compare-before');
await at('in'); const cell = page.locator('table.data tbody input[aria-label*="원판 1 충돌 후 x 속도"]'); ok('빈칸을 표에서 바로 채울 수 있음', await cell.count() === rows.length); for (let i = 0; i < rows.length; i++) { await cell.nth(i).fill(speed[i]); await cell.nth(i).blur(); await page.waitForTimeout(80); }
await look(); ok('채우고 돌아오면 전과 후를 보여 줌', await until(async () => cmp.count(), 5000)); const s = (await cmp.innerText()).replace(/\s+/g, ' '); ok('이제 할 수 있는 분석을 말함', /분석 \d+개를 이제 할 수 있습니다/.test(s) && s.includes('할 수 없음') && s.includes('할 수 있음'), s.slice(0, 260)); ok('해결한 것을 말함', /해결한 것 \d+개/.test(s) && s.includes('빠진 값')); await t.shot('compare-after');
if (axe) { await page.evaluate(axe); const v = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map(q => q.id)); ok('axe 고치기 전과 후', !v.length, v.join()); }
await page.reload(); await page.waitForSelector('.cmp'); ok('새로고침해도 비교가 남음', (await cmp.innerText()).replace(/\s+/g, ' ') === s);
await page.getByRole('button', { name: /^가상 측정값/ }).click(); await page.waitForTimeout(600); ok('다른 종류의 데이터와는 섞지 않음', !(await cmp.count()));
await t.close();
