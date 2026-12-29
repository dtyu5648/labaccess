import { readFileSync } from 'node:fs';
import { open } from './common.mjs';
const t = await open(), { page, ok, until } = t;
await t.go('lab/magnetic-field/in');
// 위치는 mm, 자기장은 G로 적힌 실측 CSV를 흉내 낸다(합성). 단위를 고르면 cm·mT로 바뀌어야 한다.
const f = (p, x0 = 15.2) => { const u = p - x0, c = v => v / Math.hypot(1.6, v); return (4 * Math.PI * 1e-2 * 630 / 11.4 / 2) * (c(u + 5.7) - c(u - 5.7)) * 0.49; };
const rows = Array.from({ length: 25 }, (_, i) => 3 + i / 2).filter(p => p < 8.4 || p > 11.2), csv = ['위치 (mm),전류 (mA),자기장 (G)', ...rows.map((p, i) => `${p * 10},490,${i === 2 ? '' : (f(p) * 10).toFixed(2)}`)].join('\n');
await page.locator('input[type=file]').setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from('\ufeff' + csv) });
const units = await page.locator('.map tbody select[aria-label$="단위"]').evaluateAll(l => l.map(e => e.value)); ok('CSV 머리글에서 단위를 읽음', units.join() === 'mm,mA,G', units.join()); await t.shot('mapping');
await page.locator('.modal .btn.primary').click(); await page.waitForTimeout(200);
ok('첫 줄이 기준 단위로 바뀜', (await page.locator('.data tbody tr').first().locator('input').evaluateAll(l => l.map(e => e.value))).filter(Boolean).slice(0, 2).join() === '3,0.49');
await page.getByRole('link', { name: 'Exit Check로 확인' }).click(); await page.waitForSelector('.verdict'); await until(() => page.locator('.sug tbody tr').count());
const say = await page.locator('.findings').innerText(); ok('카드 제목이 빠진 것을 말함', say.includes('빠진 값: 자기장 x성분') && say.includes('모자란 측정: ') && !say.includes('빈칸 없음')); ok('빈칸을 찾음', say.includes('꼭 필요한 값이 빠진 줄이 1개')); ok('빠진 위치를 찾음', /8\.5 cm/.test(say)); ok('빠진 필수 측정을 먼저 추천', (await page.locator('.sug').innerText()).includes('빠진 필수 측정')); await t.shot('exit');
await page.getByRole('button', { name: '이 결과 저장' }).click(); await page.getByRole('button', { name: '추천 측정을 기록표로 보내기' }).click(); await page.waitForSelector('.todo');
// 추천받은 점을 실제로 채운다.
for (let guard = 0; guard < 40; guard++) {
  const chip = page.locator('.todo .chip').first(); if (!(await chip.count())) break; const p = parseFloat(await chip.innerText()); await chip.click();
  const r = page.locator('.data tbody tr').last().locator('input'); await r.nth(2).fill('0.49'); await r.nth(2).blur(); await r.nth(3).fill(f(p).toFixed(3)); await r.nth(3).blur();
}
// 한 칸만 비면 분석 목록과 항목의 설명이 같은 말을 해야 한다.
const agree = async () => page.evaluate(() => { const txt = e => e?.textContent.trim() ?? '', head = [...document.querySelectorAll('h2')].map(txt).find(s => s.startsWith('지금 데이터로 할 수 있는 분석')) ?? '', stop = [...document.querySelectorAll('dt')].filter(e => txt(e) === '못 하게 되는 분석').map(e => txt(e.nextElementSibling)); return { head, stop }; });
await t.go('lab/magnetic-field/exit'); await page.waitForSelector('.verdict'); await page.waitForTimeout(600); { const q = await agree(), n = Number(q.head.match(/할 수 없음 (\d+)/)?.[1]); ok('막힌 분석이 없으면 "못 하게 되는 분석"도 없음', Number.isFinite(n) && n > 0 === q.stop.length > 0, `${q.head} | ${q.stop.length}`); }
await t.go('lab/magnetic-field/in'); await page.waitForTimeout(400);
const blank = page.locator('td.blank input'); if (await blank.count()) { await blank.first().fill(f(4).toFixed(3)); await blank.first().blur(); }
await t.go('lab/magnetic-field/exit'); await page.waitForSelector('.verdict'); ok('채운 뒤 데이터 누락이 사라짐', await until(async () => !(await page.locator('.verdict').innerText()).includes('데이터 누락')), (await page.locator('.verdict').innerText()).replace('\n', ': ')); await t.shot('exit2');
await page.waitForTimeout(500); await page.reload(); await page.waitForSelector('.verdict'); ok('새로고침해도 데이터가 남음', /실측값 (2[5-9]|3\d)/.test((await page.locator('main .seg').first().innerText()).replace(/\s+/g, ' ')), (await page.locator('main .seg').first().innerText()).replace(/\s+/g, ' '));
await t.go('lab/magnetic-field/in'); const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV 내려받기' }).click()]); ok('CSV를 내려받음', /measured\.csv$/.test(d.suggestedFilename()));
await t.go('lab/magnetic-field/post'); await page.waitForSelector('.chart svg'); await page.waitForTimeout(500); ok('이론값과의 차이를 계산', (await page.locator('main').innerText()).includes('RMSE')); await t.shot('post');
await t.go('lab/magnetic-field/about'); await page.waitForTimeout(400); await t.shot('about');
await t.go('make'); await t.shot('make'); const [z] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'LabAccess 스킬 내려받기' }).click()]); ok('스킬을 내려받음', z.suggestedFilename() === 'labaccess-kit.zip'); if (process.env.SHOTS) await z.saveAs(`${process.env.SHOTS}/labaccess-kit.zip`);
// 그래프의 빗금은 규칙이 보는 열이 가로축과 같을 때만 그린다. 로렌츠힘의 가로축은 전류의 곱이라 천칭 전류의 빈 구간을 칠하면 틀린 자리가 된다.
{ const at = async (id, name) => { await t.go(`lab/${id}/in`); await page.waitForFunction(() => document.querySelector('.lab-head h1')?.textContent.includes('로렌츠힘')); await page.waitForTimeout(300); await page.locator('input[type=file]').setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: readFileSync(name) }); await page.waitForSelector('.modal'); await page.locator('.modal .btn.primary').click(); await page.waitForTimeout(300); await t.go(`lab/${id}/exit`); await page.waitForSelector('.verdict'); await page.waitForTimeout(800); return page.locator('.key-zone').count(); };
  const n = await at('lorentz-current-balance', 'packages/lorentz-current-balance/assets/합성-누락된조건.csv'); ok('가로축이 다른 규칙은 빗금을 그리지 않음', n === 0 && /1\.50? A/.test(await page.locator('.findings').first().innerText())); await t.shot('zone-lorentz');
  // 할 일이 첫 화면에 보이고, 되는 분석은 접히며, 그래프의 글자가 줄어들지 않는다.
  const y = async () => (await page.locator('.chain .fix').first().boundingBox()).y, small = () => page.locator('.chart svg').first().evaluate(s => { const b = s.getBoundingClientRect(), l = [...s.querySelectorAll('text')], k = b.width / s.viewBox.baseVal.width; return [Math.min(...l.map(e => parseFloat(getComputedStyle(e).fontSize) * k)), l.every(e => { const q = e.getBoundingClientRect(); return q.left >= b.left - 1 && q.right <= b.right + 1; })]; });
  for (const [width, height] of [[1440, 900], [390, 844]]) { await page.setViewportSize({ width, height }); await page.waitForTimeout(400); const a = await y(), [px, inside] = await small(); ok(`해결 방법이 첫 화면에 보임 ${width}x${height}`, a < height - 60, `${Math.round(a)}px`); ok(`그래프 글자가 12px 이상이고 잘리지 않음 ${width}`, px >= 12 && inside, `${px.toFixed(1)}px`); }
  await page.setViewportSize({ width: 1440, height: 900 }); ok('막힌 분석은 펼치고 되는 분석은 접음', await page.locator('.can li.no').first().isVisible() && !(await page.locator('.can li.yes').first().isVisible())); }
ok('콘솔 오류 없음', !t.errors.length, t.errors.join(' | ')); await t.close();
