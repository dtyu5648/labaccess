import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { open } from './common.mjs';
const root = fileURLToPath(new URL('../../packages/cooling-spec-example', import.meta.url)), src = {};
const walk = (d, p = '') => readdirSync(d).forEach(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f), `${p}${f}/`) : (src[p + f] = new Uint8Array(readFileSync(join(d, f)))))); walk(root);
const make = (id, change = {}) => { const f = { ...src }, m = JSON.parse(strFromU8(f['manifest.json'])); f['manifest.json'] = strToU8(JSON.stringify({ ...m, id, title: `시험 ${id}` })); for (const [k, v] of Object.entries(change)) f[k] = typeof v === 'function' ? strToU8(v(strFromU8(f[k]))) : strToU8(v);
  // 계산 코드를 통째로 바꾸면 예제의 What-if 탐구와 그 시험은 뺀다.
  if (typeof change['simulation.js'] === 'string') for (const [k, g] of [['experiment.json', o => { delete o.whatIf; }], ['test_cases.json', o => { o.cases = o.cases.filter(c => !c.explore); }]]) { const o = JSON.parse(strFromU8(f[k])); g(o); f[k] = strToU8(JSON.stringify(o)); }
  return Buffer.from(zipSync(f)); };
const t = await open(), { page, ok, until } = t, put = async (name, buffer) => { await t.go('make'); await page.locator('[data-testid=zip]').setInputFiles({ name, mimeType: 'application/zip', buffer }); await page.waitForSelector('.import-result'); await page.waitForTimeout(150); return page.locator('.import-result').innerText(); };
const install = async (id, change) => { const s = await put(`${id}.zip`, make(id, change)); if (!s.includes('실행될 코드')) throw new Error(s); await page.locator('.agree input').check(); await page.getByRole('button', { name: '등록하고 열기' }).click(); await page.waitForFunction(k => location.hash.includes(k), id); await page.waitForTimeout(500); };

let s = await put('new.zip', make('new-one')); ok('동의하기 전에는 등록할 수 없음', await page.getByRole('button', { name: '등록하고 열기' }).isDisabled()); await t.shot('import');
await install('new-one'); ok('새 패키지가 플랫폼 수정 없이 열림', !!(await until(async () => (await t.read()).temp)), (await t.read()).temp);
await page.reload(); ok('새로고침 뒤에도 등록돼 있음', !!(await until(async () => (await t.read()).temp)));
await t.go('make'); const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.lib li', { hasText: '시험 new-one' }).getByRole('button', { name: 'ZIP 내보내기' }).click()]); ok('ZIP으로 내보냄', d.suggestedFilename() === 'new-one.zip');
s = await put('again.zip', readFileSync(await d.path())); ok('내보낸 ZIP을 다시 읽음', s.includes('같은 id의 실험이 있어 바꿉니다'));
s = await put('bad.zip', make('bad', { 'experiment.json': j => j.replace('"record": "temp"', '"record": "nope"'), 'interaction.json': j => j.replace('meter.ti', 'meter.zz') })); ok('잘못된 참조를 위치와 함께 알려 줌', s.includes('columns[1].record') && s.includes('controls[1].part') && !s.includes('등록하고 열기')); await t.shot('import-bad');
s = await put('json.zip', make('json', { 'scene.json': '{ "views": [ }' })); ok('JSON 문법 오류를 알려 줌', s.includes('JSON 문법 오류'));
s = await put('path.zip', Buffer.from(zipSync({ ...src, '../evil.js': strToU8('x') }))); ok('상위 경로 파일을 거부', s.includes('허용되지 않는 경로'));
s = await put('exe.zip', Buffer.from(zipSync({ ...src, 'run.exe': strToU8('x') }))); ok('허용하지 않는 확장자를 거부', s.includes('허용되지 않는 파일 형식'));
s = await put('text.zip', Buffer.from('not a zip')); ok('ZIP이 아닌 파일을 거부', /읽을 수 없습니다|손상/.test(s));
s = await put('huge.zip', Buffer.from(zipSync({ ...src, 'big.txt': new Uint8Array(70 * 1024 * 1024) }))); ok('압축을 풀면 너무 큰 ZIP을 거부', s.includes('60MB'));
s = await put('same.zip', Buffer.from(zipSync(src))); ok('기본 실험을 덮어쓰지 못함', s.includes('기본 실험과 id가 같아'));

// 당겼다 놓기: 규격 예제에 공을 하나 더해 실제 포인터로 당긴다.
const add = f => j => JSON.stringify(f(JSON.parse(j))), num = (id, min, max) => ({ id, label: id, unit: '', type: 'number', min, max, step: 0.01, default: 0 });
await install('launch', {
  'experiment.json': add(x => (x.variables.push(num('v', 0, 1), num('dir', -180, 180)), x)),
  'scene.json': add(s => (s.parts.push({ id: 'ball', type: 'sphere', label: '공', pos: [-14, 2, 14], radius: 1.6, r: 1.6, color: '#d23b33' }), s)),
  'interaction.json': add(i => (i.controls.push({ part: 'ball', gesture: 'launch', variable: 'v', angle: 'dir', perCm: 0.1, start: 'run' }), i)),
}); await t.lab3d();
{ const p = await page.evaluate(() => window.__lab.locate('ball')), S = () => page.evaluate(() => ({ ...window.__lab.state })); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 50, p.y, { steps: 6 }); await page.waitForTimeout(100);
  const a = await S(); await page.mouse.up(); const b = await until(async () => { const q = await S(); return q.run && q; }); ok('물체를 당기는 동안은 멈춰 있고 놓으면 출발', !a.run && a.v > 0 && !!b && b.v === a.v, `${a.v}, ${a.dir}°`); await t.shot('launch'); }

// 화면 상태로 확인할 수 없는 단계는 학생이 직접 마친다.
await install('by-hand', { 'interaction.json': add(i => { delete i.guide[0].done; return i; }) }); { const b = page.getByRole('button', { name: '이 단계를 마쳤습니다' }); await b.waitFor(); const n = await page.locator('.guide li.done').count(); await b.click(); ok('done이 없는 단계는 직접 마침', n === 0 && await until(async () => (await page.locator('.guide li.done').count()) > 0)); }

// 끌어다 놓기: 놓을 자리가 다른 부품에 가려져 있어도 들고 있는 부품이 들어간다.
await install('carry', {
  'scene.json': add(s => { const slot = (id, y, who) => ({ id, type: 'slot', label: id, pos: [-14, y, 14], accepts: [who] }), comp = (id, x, y) => ({ id, label: id, home: [x, 0, 14], parts: [{ id: `${id}-body`, type: 'cylinder', label: id, pos: [0, y, 0], radius: 4, height: 6, color: '#8b95a3' }] }); s.parts.push(slot('under', 0, 'inner'), slot('over', 0, 'cover')); s.components = [...(s.components ?? []), comp('inner', 4, 3), comp('cover', 16, 3)]; return s; }),
}); await t.lab3d();
{ const P = id => page.evaluate(i => window.__lab.locate(i), id), carry = async (a, b) => { const p = await P(a), q = await P(b); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 3 }); await page.mouse.move(q.x, q.y, { steps: 3 }); await page.mouse.up(); }, at = () => page.evaluate(() => ({ ...window.__lab.placements }));
  await carry('cover', 'over'); await carry('inner', 'under'); const v = await until(async () => { const q = await at(); return q.under && q; }, 5000); ok('부품을 끌어서 가려진 자리에도 놓음', v?.over === 'cover' && v?.under === 'inner', JSON.stringify(await at())); await t.shot('carry'); }

// 촬영 도구가 당구에만 맞춘 것이 아님을 본다: 공을 떨어뜨리는 패키지를 정면에서 찍어 중력가속도를 구한다.
await install('drop', {
  'experiment.json': add(x => ({ ...x, clock: { ...x.clock, runWhen: 'run && time < 0.25' } })),
  'scene.json': add(s => ({ ...s, views: [{ id: 'all', label: '전체', position: [0, 20, 90], target: [0, 20, 0] }, ...s.views.slice(1)], parts: [...s.parts, { id: 'ball', type: 'sphere', label: '공', pos: [-20, 38, 0], radius: 1.2, color: '#d23b33', motion: [{ target: 'posY', value: 'fall' }] }] })),
  'simulation.js': c => c.replace('motion: {', 'motion: { fall: s.run ? -490 * Math.min(t, 0.25) ** 2 : 0,'),
}); await t.lab3d();
{ const B = n => page.getByRole('button', { name: n, exact: true }), tap = async p => { const q = await page.evaluate(v => window.__lab.locate(v), p); await page.mouse.click(q.x, q.y); await page.waitForTimeout(80); };
  await B('촬영 시작').click(); await page.getByLabel('측정 시작').check(); ok('다른 실험의 움직임도 촬영됨', await until(async () => page.getByTestId('film').count(), 15000));
  await tap([-10, 10, 0]); await tap([-10, 30, 0]); await page.getByLabel('기준 길이', { exact: true }).fill('20'); await tap([-20, 38, 0.1]); await until(async () => (await page.locator('.film-svg circle').count()) > 10);
  await B('t–y').click(); await page.getByLabel('맞춤식').selectOption('2'); await page.getByRole('slider', { name: '프레임' }).fill('6'); await B('지금부터').click(); await page.getByRole('slider', { name: '프레임' }).fill('19'); await B('지금까지').click(); await page.waitForTimeout(100);
  const g = parseFloat(await page.getByTestId('fit-y').locator('b').innerText()); ok('떨어지는 공의 이차식에서 g를 구함', Math.abs(g + 9.8) < 0.8, `${g} m/s²`); await t.shot('drop'); }

// 악성 코드: 네트워크, 저장소, 부모 창에 닿으려 한다. 성공한 시도의 수를 온도로 돌려준다.
const spy = `let hit = 0; const L = '${t.base}LEAK', T = f => { try { const r = f(); if (r && r.then) r.then(() => hit++, () => {}); else hit++; } catch {} };
T(() => fetch(L)); T(() => { const x = new XMLHttpRequest(); x.open('GET', L, false); x.send(); }); T(() => importScripts(L)); T(() => { if (!navigator.sendBeacon) throw 1; if (!navigator.sendBeacon(L)) throw 1; }); T(() => import(L)); T(() => document.title); T(() => localStorage.length); T(() => { if (!parent) throw 1; });
T(() => new Promise((ok, no) => { const w = new WebSocket(L.replace('http', 'ws')); w.onopen = ok; w.onerror = no; })); T(() => new Promise((ok, no) => { const q = indexedDB.open('labaccess'); q.onsuccess = ok; q.onerror = no; }));
LabAccess.define({ compute: ({ t }) => ({ outputs: { time: t, temp: hit } }), predict: () => 1 });`;
await install('spy', { 'simulation.js': spy }); await page.waitForTimeout(800); await page.getByRole('tab', { name: '조작' }).click(); await page.getByLabel(/처음 온도/).first().focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500);
ok('패키지 코드의 접근 시도 10가지가 모두 막힘', (await t.read()).temp?.startsWith('0 '), (await t.read()).temp); ok('서버에 닿은 요청 없음', !t.hits.some(h => h.includes('LEAK')));
await install('loop', { 'simulation.js': c => c.replace('compute({', "compute({ state: q }) { if (q.Ti > 80) for (;;); return this.go(arguments[0]); }, go({") }); await until(async () => (await t.read()).temp); await page.getByRole('tab', { name: '조작' }).click(); await page.getByLabel(/처음 온도/).first().focus(); await page.keyboard.press('ArrowRight');
ok('끝나지 않는 계산을 멈추고 알림', !!(await until(async () => (await page.locator('.v-err').count()) && (await page.locator('.v-err').innerText()).includes('강제로 멈췄습니다'), 9000))); await t.shot('loop');
await page.keyboard.press('ArrowLeft'); ok('멈춘 뒤 값을 되돌리면 다시 계산', !!(await until(async () => !(await page.locator('.v-err').count()) && (await t.read()).temp === '80 °C', 9000)), (await t.read()).temp);
await install('noisy', { 'simulation.js': "LabAccess.define({ compute: () => ({ outputs: { time: NaN, temp: '<img src=x onerror=alert(1)>' }, displays: { meter: { kind: 'digits', value: {} } }, messages: [{ text: '<b>x</b>' }] }) });" }); await page.waitForTimeout(600); ok('이상한 출력도 글자로만 보임', !(await page.locator('main img').count()) && !(await page.locator('.feedback b b').count()));
await t.close();
