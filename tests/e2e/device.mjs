// 학생이 쓰는 순서를 휴대폰·태블릿 크기와 손가락 조작으로 따라간다: 고르기 → 예습 → 값 적기 → 점검 → 분석.
import { devices } from 'playwright';
import { open } from './common.mjs';
let bad = 0; const engine = process.env.BROWSER ?? 'chromium';
for (const name of ['iPhone 13', 'Pixel 7', 'iPad Mini']) {
  const { defaultBrowserType, isMobile, ...d } = devices[name]; void defaultBrowserType;
  const t = await open({ ...d, ...(engine === 'firefox' ? {} : { isMobile }) }), { page, until } = t, ok = (n, v, m) => { if (!v) bad++; t.ok(`${name}: ${n}`, v, m); };
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), tag = name.replace(/\W/g, '').toLowerCase();
  try {
    await t.go(''); await page.waitForSelector('.labs'); ok('첫 화면이 가로로 넘치지 않음', (await wide()) <= 1, `${await wide()}px`); await t.shot(`${tag}-home`);
    await page.getByRole('link', { name: '전류가 만드는 자기장 예습하기' }).tap(); await page.waitForFunction(() => window.__lab); ok('예습이 열림', true); await page.waitForTimeout(800);
    ok('예습이 가로로 넘치지 않음', (await wide()) <= 1, `${await wide()}px`); await page.locator('.canvas').scrollIntoViewIfNeeded(); await t.shot(`${tag}-pre`);
    const id = await page.evaluate(() => window.__lab.pkg.interaction.controls.find(c => c.gesture !== 'set' && window.__lab.pkg.experiment.variables.find(v => v.id === c.variable)?.type === 'toggle')?.part), v = await page.evaluate(p => window.__lab.pkg.interaction.controls.find(c => c.part === p)?.variable, id), get = () => page.evaluate(k => window.__lab.state[k], v), was = await get();
    const near = await page.evaluate(p => window.__lab.locate(p), id); await page.touchscreen.tap(near.x, near.y); ok('3D 스위치를 손가락으로 누름', await until(async () => (await get()) !== was, 4000), `${v}: ${was} → ${await get()}`);
    await t.go('lab/magnetic-field/in'); await page.waitForTimeout(500); ok('기록표가 화면을 밀어내지 않음', (await wide()) <= 1, `${await wide()}px`); await t.shot(`${tag}-in`);
    await t.go('lab/magnetic-field/exit'); await page.waitForTimeout(500); ok('점검이 가로로 넘치지 않음', (await wide()) <= 1, `${await wide()}px`); await t.shot(`${tag}-exit`);
    await t.go('lab/magnetic-field/post'); await page.waitForTimeout(500); ok('분석이 가로로 넘치지 않음', (await wide()) <= 1, `${await wide()}px`);
    ok('콘솔 오류 없음', !t.errors.length, t.errors.join(' | '));
  } catch (e) { ok('끝까지 진행', false, e.message.split('\n')[0]); await t.shot(`${tag}-stop`).catch(() => {}); }
  await t.close(false);
}
console.log(bad ? `실패 ${bad}건` : '모두 통과'); process.exit(bad ? 1 : 0);
