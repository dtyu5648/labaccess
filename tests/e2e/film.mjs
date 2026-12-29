// 영상이 3.5초쯤이라 그래픽 장치가 없는 CI에서는 저장이 15초를 넘기도 한다. 그래서 넉넉히 기다린다.
// 학생이 하는 순서 그대로: 촬영을 켜고 원판을 당겼다 놓은 뒤, 영상에서 기준 길이와 위치를 찍어 속도를 구하고 표에 적는다.
import { open } from './common.mjs';
const t = await open({ exact: false }), { page, ok, press, until } = t; await t.go('lab/billiards-mechanics/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(700);
const S = () => page.evaluate(() => ({ ...window.__lab.state })), view = async l => { await page.locator('.v-top .seg').first().getByRole('button', { name: l }).click(); await page.waitForTimeout(250); }, B = n => page.getByRole('button', { name: n, exact: true });
const spot = p => page.evaluate(q => window.__lab.locate(q), p), pull = async (id, dx, dy) => { const p = await spot(id); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + dx, p.y + dy, { steps: 6 }); await page.waitForTimeout(100); await page.mouse.up(); await page.waitForTimeout(200); };
// 시점이 옮겨 가는 동안에는 위치를 재지 않는다. 느린 기기에서는 0.3초 동안 한 장면도 안 그려질 수 있어, 시간이 아니라 그려진 장면 수로 멈춤을 확인한다.
const still = () => until(async () => { const a = await spot('puck1'); await page.evaluate(() => new Promise(done => { let n = 6; const f = () => (n-- ? requestAnimationFrame(f) : done()); f(); })); const b = await spot('puck1'); return Math.hypot(a.x - b.x, a.y - b.y) < 0.01; }, 30000);
ok('정확한 계산값은 처음에 숨김', !(await page.locator('[data-out]').count()));
await page.locator('.runs button').nth(2).click(); await page.waitForTimeout(300); await view('전체 장치'); await press('air.power'); await until(async () => (await S()).blower); await view(/수직 위/);
{ await still(); const where = () => page.evaluate(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return { box: [b.left, b.top, b.width, b.height].map(Math.round), t: Math.round(performance.now()), guide: document.querySelector('ol.guide .now')?.textContent?.slice(0, 30) }; }), a = { ...await spot('puck1'), ...await where() };
  await page.waitForTimeout(1300); const b = { ...await spot('puck1'), ...await where() }, gone = Math.hypot(a.x - b.x, a.y - b.y); ok('고른 시점을 안내가 바꾸지 않음', gone < 1, gone < 1 ? '' : JSON.stringify([a, b])); }
await B('촬영 시작').click(); await B('촬영 끝내기').click(); await page.waitForTimeout(300); ok('움직임이 없으면 영상이 남지 않음', !(await page.getByTestId('film').count()));
await B('촬영 시작').click(); await pull('puck1', -55, 5); const s = await S(); ok('촬영이 저절로 끝나고 분석이 열림', await until(async () => page.getByTestId('film').count(), 45000)); await t.shot('film-open');
const n = Number((await page.getByTestId('frame').innerText()).split('/')[1]); ok('60 fps로 저장', n > 20, `${n + 1}프레임`);
for (const p of [[9, 11.48, 23.72], [19, 11.48, 23.72]]) { const q = await spot(p); await page.mouse.click(q.x, q.y); await page.waitForTimeout(80); }
ok('기준 길이 두 점', await page.locator('.film-svg path.rul').count() === 2);
{ const q = await spot('puck1'); await page.mouse.click(q.x, q.y); } ok('자동 추적', await until(async () => (await page.locator('.film-svg circle').count()) > 20));
const T = await page.evaluate(async () => 0), val = async () => parseFloat((await page.getByTestId('fit-x').locator('b').innerText())), at = async f => page.getByRole('slider', { name: '프레임' }).fill(String(f));
ok('충돌이 섞인 구간이면 알려 줌', await page.getByText(/벗어났습니다/).count() === 1); void T;
await at(7); await B('지금부터').click(); await at(7 + Math.floor(0.13 / s.speed1 * 60)); await B('지금까지').click(); await page.waitForTimeout(100);
const v = await val(), want = s.speed1 * Math.cos(s.angle1 * Math.PI / 180); ok('기울기에서 구한 속도가 실제 속도와 5% 안에서 같음', Math.abs(v / want - 1) < 0.05, `${v} / ${want.toFixed(3)} m/s`); await t.shot('film-fit');
ok('x와 y를 함께 구하고 맞는 칸을 권함', await page.getByLabel('x 값을 넣을 칸').inputValue() === 'u1x' && await page.getByLabel('y 값을 넣을 칸').inputValue() === 'u1y', await page.getByTestId('fit-y').locator('b').innerText());
await B('표의 칸에 넣기').click(); ok('두 칸에 한 번에 들어감', Number(await page.locator('[data-col=u1x]').inputValue()) === v && (await page.locator('[data-col=u1y]').inputValue()) !== '');
await B('직접 찍기').click(); await B('질점 추가').click(); await at(0); const c = await page.locator('.film-svg circle').count(); for (const k of [0, 1, 2]) { const q = await spot('puck2'); await page.mouse.click(q.x + k * 0, q.y); await page.waitForTimeout(60); } ok('직접 찍으면 다음 프레임으로 넘어감', (await page.getByTestId('frame').innerText()).startsWith('3 ') && await page.locator('.film-svg circle').count() === c + 3);
await page.locator('[data-col=m1]').fill('0.05'); await B('이 줄을 표에 저장').click(); { const s = await page.getByTestId('saved').innerText(); ok('저장하자마자 빈칸을 알려 줌', s.includes('원판 1 충돌 후 x 속도') && !s.includes('원판 1 질량'), s.replaceAll('\n', ' ')); await t.shot('film-saved'); } await page.getByRole('link', { name: 'Exit Check로 확인' }).first().click(); await page.waitForSelector('.verdict'); ok('Exit Check가 가상 측정값을 보여 줌', await page.getByRole('button', { name: /^가상 측정값/ }).getAttribute('aria-pressed') === 'true');
await t.go('lab/billiards-mechanics/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(500); ok('영상을 닫으면 실험으로 돌아감', await B('영상 분석').count() === 1);
await t.go('lab/billiards-mechanics/in'); await page.getByRole('button', { name: /^가상 측정값/ }).click(); ok('측정 기록에 한 줄', (await page.locator('table.data tbody tr').count()) === 1 && (await page.locator('table.data tbody tr').innerText()).length > 0); await t.shot('film-table');
await t.go('lab/billiards-mechanics/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(500); ok('다녀와도 영상이 남음', await B('영상 분석').count() === 1);
// 늦게 켠 촬영
await view('전체 장치'); await press('timer.reset'); await view(/수직 위/); await still(); await pull('puck1', -14, 1); ok('놓은 원판이 움직임', await until(async () => page.evaluate(() => window.__lab.outputs.elapsed > 0.2), 20000)); await B('촬영 시작').click(); await until(async () => page.getByTestId('film').count(), 45000); { const a = await page.evaluate(() => window.__lab.outputs.elapsed); ok('늦게 켜면 앞부분이 없음', a > 0.15, `${a.toFixed(2)}초부터`); }
// 시점이 옮겨 가는 도중에 촬영하거나 물체를 잡아도 화면이 비스듬히 굳지 않는다. 움직임을 줄이지 않은 화면에서만 생기는 일이라 따로 연다.
{ const u = await open({ exact: false, calm: false }), q = u.page; await u.go('lab/billiards-mechanics/pre'); await q.waitForFunction(() => window.__lab); await q.waitForTimeout(500); await q.locator('.runs button').nth(2).click(); await q.waitForTimeout(500);
  const go = l => q.locator('.v-top .seg').first().getByRole('button', { name: l }).click(), pose = () => q.evaluate(() => { const a = window.__lab.locate('puck1'), b = window.__lab.locate('puck2'); return [a.x, a.y, b.x, b.y]; }), far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  // 느린 기기에서는 한동안 한 장면도 안 그려질 수 있어, 이동이 끝났는지를 직접 보고 몇 장면을 더 기다린다.
  const frames = () => q.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); }), rest = async () => { await q.waitForFunction(() => !window.__lab.tween, null, { timeout: 60000 }); await frames(); return pose(); };
  await go(/수직 위/); const want = await rest(); await go('전자저울'); await rest();
  // 두 번의 누름 사이에 장면이 몇 번만 그려지게 한 번에 누른다.
  await q.evaluate(async () => { const b = r => [...document.querySelectorAll('button')].find(e => r.test(e.textContent)); b(/수직 위/).click(); for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); b(/^촬영 시작$/).click(); });
  await frames(); const got = await pose(); ok('시점이 옮겨 가는 도중에 촬영해도 반듯함', far(want, got) < 1, far(want, got).toFixed(1)); await u.close(false); }
// 계기를 읽어 적는 실험
await t.go('lab/magnetic-field/pre'); await page.waitForFunction(() => window.__lab?.pkg.manifest.id === 'magnetic-field'); ok('움직임이 없는 실험에는 촬영이 없음', !(await B('촬영 시작').count()));
await page.getByRole('button', { name: /읽은 값 적기/ }).click(); await page.locator('.rowform input').first().fill('10'); await page.locator('.rowform input').last().fill('0.8'); await t.shot('read'); await B('이 줄을 표에 저장').click(); ok('읽은 값이 저장됨', await page.getByRole('button', { name: '읽은 값 적기 (1)' }).count() === 1);
ok('콘솔 오류 없음', !t.errors.length, t.errors.join()); await t.close();
