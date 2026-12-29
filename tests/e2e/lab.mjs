import { open } from './common.mjs';
const t = await open(), { page, ok, read, press, drag, until } = t;
await t.go('lab/magnetic-field/pre'); await t.lab3d();
// 느린 컴퓨터에서는 첫 계산이 늦게 도착하므로 값이 나온 뒤에 조작한다.
const shown = async k => { const v = (await read())[k]; return v && v !== '—'; }; await until(() => shown('bx'), 15000);
ok('첫 계산값이 나옴', await shown('bx'), (await page.locator('.v-err').allTextContents()).join() || (await read()).bx);
let a = await read(); await drag('holder', 50); await until(async () => (await read()).bx !== a.bx); let b = await read(); ok('3D 센서 홀더를 끌면 자기장이 바뀜', a.bx !== '—' && b.bx !== '—' && a.bx !== b.bx, `${a.bx} → ${b.bx}`);
await drag('ps.i', 21); await until(async () => (await read()).amp !== b.amp); let c = await read(); ok('3D 다이얼을 돌리면 전류가 바뀜', c.amp !== b.amp, `${b.amp} → ${c.amp}`);
await press('ps.on'); ok('3D 출력 버튼을 끄면 전류 0', await until(async () => (await read()).amp === '0 A'));
await page.getByRole('tab', { name: '안내' }).click(); await page.getByRole('button', { name: '빈 트랙에서 시작' }).click(); await t.lab3d();
await press('SOL'); await press('p30'); ok('솔레노이드를 자리에 놓음', await until(() => page.evaluate(() => window.__lab.placements.p30 === 'SOL')));
for (const [p, q] of [['ps.pos', 'dmm.a'], ['dmm.com', 'sol.a'], ['sol.b', 'ps.neg']]) { await press(p); await press(q); }
ok('단자를 눌러 전선 3개를 이음', await until(() => page.evaluate(() => window.__lab.wires.length === 3)));
for (const k of ['ps.on', 'dmm.on', 'if.zero']) await press(k);
const cur = page.getByLabel(/전류 설정/).first(); await cur.focus(); for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowRight');
ok('직접 만든 회로에 0.485 A가 흐름', await until(async () => (await read()).amp === '485 mA'), (await read()).amp); await t.shot('wired');
b = await read(); await page.getByRole('button', { name: '경량', exact: true }).click(); await page.waitForTimeout(400); ok('경량 화면이 같은 상태를 보여 줌', JSON.stringify(await read()) === JSON.stringify(b)); await t.shot('flat');
await page.getByLabel(/센서 홀더 위치/).first().focus(); for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300); c = await read(); ok('경량 화면에서 바꾼 값', c.bx !== b.bx);
await page.getByRole('button', { name: '3D', exact: true }).click(); await page.waitForTimeout(800); ok('3D로 돌아와도 같은 상태', JSON.stringify(await read()) === JSON.stringify(c));
await page.locator('.runs button').nth(3).click(); await until(() => page.evaluate(() => window.__lab.placements.p35 === 'COIL2')); await page.waitForTimeout(300); await t.shot('opposed');
await t.go('lab/rlc-dev-sample/pre'); await page.waitForFunction(() => window.__lab?.pkg.manifest.id === 'rlc-dev-sample'); await t.lab3d(); await until(() => shown('gain'), 15000); a = await read(); await drag('fg.freq', 70); ok('RLC: 주파수 다이얼로 이득이 바뀜', await until(async () => (await read()).gain !== a.gain), `${a.gain} → ${(await read()).gain}`); await t.shot('rlc');
await t.go('lab/cooling-spec-example/pre'); await page.waitForFunction(() => window.__lab?.pkg.manifest.id === 'cooling-spec-example'); await t.lab3d(); await press('meter.go'); ok('냉각: 시작하면 시간이 흐름', await until(async () => parseFloat((await read()).temp) < 79)); await t.shot('cooling');
// 흔한 노트북 화면에서 예습 화면이 넘치거나 아래 단추가 잘리지 않는다.
{ const over = []; for (const id of ['magnetic-field', 'billiards-mechanics', 'energy-calorimetry', 'lorentz-current-balance', 'albumin-biuret-standard-curve']) { await t.go(`lab/${id}/pre`); await page.waitForSelector('.readout'); const n = await page.locator('.runs button').count(); for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720]]) { await page.setViewportSize({ width, height }); for (let i = 0; i < Math.max(1, n); i++) { if (n) await page.locator('.runs button').nth(i).click(); await page.waitForTimeout(100); const [a, b] = await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.querySelector('.readout').getBoundingClientRect().bottom - innerHeight]); if (a > 1 || b > 1) over.push(`${id} ${i + 1} ${width}x${height}: ${a}, ${Math.round(b)}`); } } } await page.setViewportSize({ width: 1440, height: 900 }); ok('예습 화면이 노트북 화면에 다 들어옴', !over.length, over.join(' / ')); }
ok('콘솔 오류 없음', !t.errors.length, t.errors.join(' | ')); ok('없는 파일을 요청하지 않음', !t.bad.length, t.bad.join(' ')); await t.close();
