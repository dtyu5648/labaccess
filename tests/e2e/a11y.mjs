// 마우스를 한 번도 쓰지 않는다. Tab으로 닿는 요소만 쓰고, 화면 읽기 프로그램이 읽을 이름과 글자가 있는지 본다.
import { open } from './common.mjs';
const t = await open({ exact: false }), { page, ok, until } = t, B = (n, exact = true) => page.getByRole('button', { name: n, exact }), K = k => page.keyboard.press(k);
const reach = async (l, key) => { const h = await l.first().elementHandle({ timeout: 30000 }); for (const k of ['Tab', 'Shift+Tab']) for (let i = 0; i < 110; i++) { if (await h.evaluate(e => e === document.activeElement)) { if (key) { await K(key); await page.waitForTimeout(120); } return true; } await K(k); } throw new Error(`Tab으로 닿지 않음: ${l}`); };
const S = () => page.evaluate(() => ({ ...window.__lab.state })), type = async (l, v) => { await reach(l); await K('Control+a'); await page.keyboard.type(String(v)); await K('Enter'); await page.waitForTimeout(100); };
await t.go('lab/billiards-mechanics/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(600);
await reach(page.locator('.runs button').nth(2), 'Enter'); await reach(page.getByRole('tab', { name: '조작' }), 'Enter');
await reach(page.getByRole('switch', { name: /송풍 전원/ }), 'Space'); ok('키보드로 송풍기를 켬', (await S()).blower === true);
await reach(page.getByLabel(/X축.*직접 입력/), null); await type(page.getByLabel(/X축.*직접 입력/), 0); await type(page.getByLabel(/Y축.*직접 입력/), 0); ok('키보드로 수평을 맞춤', (await S()).levelX === 0 && (await S()).levelY === 0);
await reach(page.getByText('계기 화면을 글자로 읽기'), 'Enter'); const dd = await page.locator('.readings').innerText(); ok('계기 값을 글자로 읽음', /\d/.test(dd), dd.replaceAll('\n', ' ').slice(0, 120));
await reach(B('촬영용 수직 위 보기'), 'Enter'); await page.waitForTimeout(500); await reach(B('촬영 시작'), 'Enter');
await reach(page.getByText(/숫자로 출발시키기/), 'Enter'); await type(page.getByLabel(/원판 1 출발 속력 직접 입력/), 0.6); await reach(page.locator('.varpanel details').getByRole('switch').first(), 'Space');
ok('키보드로 원판을 출발시켜 촬영함', await until(async () => page.getByTestId('film').count(), 45000)); const s = await S();
const point = async p => { const q = await page.evaluate(k => window.__lab.locate(k), p), box = await page.locator('.canvas').boundingBox(), i = await page.locator('.key-point i').boundingBox(); let dx = Math.round(q.x - i.x - i.width / 2), dy = Math.round(q.y - i.y - i.height / 2); void box; for (const [d, a, b] of [[dx, 'ArrowRight', 'ArrowLeft'], [dy, 'ArrowDown', 'ArrowUp']]) { const k = d > 0 ? a : b, n = Math.abs(d); for (let j = 0; j < Math.floor(n / 12); j++) await K(k); for (let j = 0; j < n % 12; j++) await K(`Shift+${k}`); } await K('Enter'); await page.waitForTimeout(120); };
await reach(page.locator('.key-point')); ok('십자선에 할 일이 적혀 있음', /기준 길이.*화살표/.test(await page.locator('.key-point').getAttribute('aria-label'))); await point([9, 11.48, 23.72]); await t.shot('a11y-point'); await point([19, 11.48, 23.72]); await point('puck1');
ok('십자선으로 자동 추적까지 함', await until(async () => (await page.locator('.film-svg circle').count()) > 20)); ok('다 찍으면 초점이 다음 단계로 감', await page.evaluate(() => document.activeElement?.id === 'film-graph'));
const slider = page.getByRole('slider', { name: '프레임' }), step = async (n, l) => { await reach(slider); for (let i = 0; i < n; i++) await K('ArrowRight'); await reach(l, 'Enter'); };
await step(7, B('지금부터')); await step(Math.floor(0.13 / s.speed1 * 60), B('지금까지')); const v = parseFloat(await page.getByTestId('fit-x').locator('b').innerText()), want = s.speed1 * Math.cos(s.angle1 * Math.PI / 180);
ok('키보드로 구한 속도가 5% 안에서 같음', Math.abs(v / want - 1) < 0.05, `${v} / ${want.toFixed(3)} m/s`); await reach(B('표의 칸에 넣기'), 'Enter'); await reach(B('이 줄을 표에 저장'), 'Enter'); ok('키보드로 표에 저장', await page.getByTestId('saved').count() === 1);
await t.go('lab/magnetic-field/pre'); await page.waitForFunction(() => window.__lab?.pkg.manifest.id === 'magnetic-field', null, { timeout: 60000 }); await page.waitForTimeout(500); await reach(B('경량'), 'Enter'); await page.waitForTimeout(400); const fig = await page.locator('figcaption').allInnerTexts(); ok('경량 화면의 계기도 글자로 읽힘', fig.length > 0 && fig.every(q => /: .+/.test(q)), fig.join(' | '));
// axe-core가 있으면 화면마다 WCAG 2.1 A·AA 자동 점검을 한다.
if (process.env.AXE) for (const h of ['', 'make', 'verify', 'lab/billiards-mechanics/pre', 'lab/magnetic-field/pre', 'lab/magnetic-field/in', 'lab/magnetic-field/exit', 'lab/magnetic-field/post', 'lab/magnetic-field/whatif', 'lab/magnetic-field/about', 'lab/albumin-biuret-standard-curve/pre', 'lab/albumin-biuret-standard-curve/whatif', 'lab/lorentz-current-balance/pre']) {
  await t.go(h); await page.waitForTimeout(900); await page.evaluate(await (await import('node:fs')).promises.readFile(process.env.AXE, 'utf8')); const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], iframes: false }));
  ok(`axe ${h || '목록'}`, !r.violations.length, r.violations.map(q => `${q.id}×${q.nodes.length} ${q.nodes[0].target} ${q.nodes[0].any[0]?.message ?? ''}`).join(' / '));
}
// 글자를 두 배로 키워도 가로로 잘리지 않는지
await page.setViewportSize({ width: 720, height: 450 }); for (const h of ['', 'make', 'lab/billiards-mechanics/pre', 'lab/magnetic-field/in', 'lab/magnetic-field/exit', 'lab/magnetic-field/whatif']) { await t.go(h); await page.waitForTimeout(400); const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`200% 확대에서 가로로 넘치지 않음: ${h || '목록'}`, w <= 1, `${w}px`); }
ok('콘솔 오류 없음', !t.errors.length, t.errors.join()); await t.close();
