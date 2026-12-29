// What-if Lab을 키보드로 끝까지 쓰고, 첫 화면과 고장 난 패키지에서도 사이트가 버티는지 본다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { open } from './common.mjs';
const t = await open(), { page, ok, until } = t, B = n => page.getByRole('button', { name: n, exact: true });
await t.go(''); const home = await page.locator('main').innerText();
ok('첫 화면에 슬로건과 세 가지 가치', ['매뉴얼에서 시작하는 탐구', 'Access More', 'Measure Better', 'Explore Beyond'].every(s => home.includes(s))); ok('첫 화면에 만든 도구를 구분해 적음', home.includes('ChatGPT가 만든 실험이 아닌 예제')); await t.shot('home');
await page.getByRole('link', { name: '전류가 만드는 자기장 What-if Lab' }).click(); await page.waitForSelector('.wi-in');
await page.getByLabel('가설', { exact: true }).fill('전류를 늘리면 자기장이 커진다'); await page.getByLabel('예상하는 변화').selectOption('up');
const s = page.locator('.wi-in input[type=range]').first(); await s.focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight'); ok('키보드로 조건을 바꿈', await page.locator('.wi-in.changed, .wi-in.out').count() === 1);
await B('가상 실험하기').focus(); await page.keyboard.press('Enter'); await page.waitForSelector('.wi .ba'); ok('가설과 결과를 견줌', await until(async () => /가설과 (같|다릅)/.test(await page.locator('.hyp').innerText())), await page.locator('.hyp').innerText());
ok('매뉴얼 조건과 바꾼 조건을 표로 견줌', /매뉴얼 조건[\s\S]*바꾼 조건[\s\S]*차이/.test(await page.locator('.wi .ba').first().innerText())); ok('그래프를 표로도 볼 수 있음', await until(async () => (await page.getByText('그래프를 표로 보기').count()) >= 2));
await page.locator('textarea').last().fill('비례해서 커졌다'); await page.waitForTimeout(500); const [d] = await Promise.all([page.waitForEvent('download'), B('기록 CSV').click()]); const c = readFileSync(await d.path(), 'utf8'); ok('기록 CSV에 가설, 조건, 결과, 검토가 들어감', ['전류를 늘리면', '비례해서', 'outside_model_range'].every(q => c.includes(q)));
await page.reload(); await page.waitForSelector('.wi-in'); ok('새로고침해도 해 본 실험이 남음', (await page.locator('main').innerText()).includes('해 본 실험')|| await page.locator('text=해 본 실험').count() > 0);
await t.shot('whatif');
// 당구: 측정 I에서 질량을 바꿔 충돌 뒤 속도를 견준다.
await t.go('lab/albumin-biuret-standard-curve/whatif'); await page.waitForSelector('.wi-in'); { const s = await page.locator('.wi-in').allInnerTexts(); ok('매뉴얼에 없는 값에만 가정이라고 적음', s.length === 2 && !s[0].includes('가정') && /매뉴얼 0\.5/.test(s[0]) && s[1].includes('가정') && s[1].includes('기준값 4'), s.join(' | ').replaceAll('\n', ' ').slice(0, 200)); }
await t.go('lab/billiards-mechanics/whatif'); await page.waitForSelector('.wi-in'); { const m = page.locator('.wi-in input[type=range]').first(); await m.focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight'); await B('가상 실험하기').click(); ok('당구 측정 I에서 조건을 바꿔 결과를 견줌', await until(async () => /기준 조건[\s\S]*바꾼 조건[\s\S]*차이/.test(await page.locator('.wi .ba').first().innerText().catch(() => '')))); }
// digits를 잘못 적은 패키지(에너지의 모습 1.0.0에서 실제로 있었던 일)
const read = id => { const o = {}, walk = (p, q = '') => readdirSync(p).forEach(f => (statSync(join(p, f)).isDirectory() ? walk(join(p, f), `${q}${f}/`) : (o[q + f] = new Uint8Array(readFileSync(join(p, f)))))); walk(fileURLToPath(new URL(`../../packages/${id}`, import.meta.url))); return o; };
let files = read('cooling-spec-example'); const J = (f, g) => { const o = JSON.parse(new TextDecoder().decode(files[f])); g(o); files[f] = new TextEncoder().encode(JSON.stringify(o)); }; J('manifest.json', o => { o.id = 'zero-digits'; }); J('experiment.json', o => o.outputs.forEach(q => { q.digits = 0; }));
await t.go('make'); await page.locator('[data-testid=zip]').setInputFiles({ name: 'z.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) }); await page.waitForSelector('.import-result'); await page.locator('.agree input').check(); await B('등록하고 열기').click();
ok('digits가 0인 패키지도 값을 보여 줌', await until(async () => /80(\.0)? ?°C/.test(await page.locator('.readout').innerText().catch(() => '')), 20000), (await page.locator('.readout').innerText().catch(() => '')).replaceAll('\n', ' '));
// 탐구를 적지 않은 예전 패키지
files = read('billiards-mechanics'); J('manifest.json', o => { o.id = 'old-spec'; }); J('experiment.json', o => { delete o.whatIf; delete o.analyses; }); J('test_cases.json', o => { o.cases = o.cases.filter(q => !q.explore); }); J('validation.json', o => { for (const r of o.rules ?? []) delete r.affects; });
await t.go('make'); await page.locator('[data-testid=zip]').setInputFiles({ name: 'o.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) }); await page.waitForSelector('.agree input'); await page.locator('.agree input').check(); await B('등록하고 열기').click(); await page.waitForFunction(() => location.hash.includes('old-spec'));
await t.go('lab/old-spec/whatif'); ok('모델이 없는 세부 실험에서는 까닭과 되는 곳을 알림', await until(async () => /모델이 아직 없습니다[\s\S]*철선 충돌에서는 할 수 있습니다/.test(await page.locator('.stage').innerText().catch(() => ''))));
await t.go('lab/billiards-mechanics/whatif'); await page.locator('.runs button').nth(2).click(); await page.getByRole('button', { name: /자유 탐구/ }).click(); { const c = page.getByLabel(/원판 1 질량.* 숫자로 넣기/), type = async v => { await c.fill(v); await c.press('Tab'); await page.waitForTimeout(150); return c.inputValue(); }, a = await type('0.2'), b = await type('0.2'); await page.setViewportSize({ width: 390, height: 844 }); await B('가상 실험하기').click(); { const h = page.getByRole('heading', { name: /결과 비교/ }); await h.waitFor(); await page.waitForTimeout(900); const y = (await h.boundingBox()).y; ok('가상 실험을 하면 결과 제목이 화면에 보임', y >= 0 && y < 422, `${Math.round(y)}px`); } await page.setViewportSize({ width: 1440, height: 900 }); ok('범위를 넘는 수를 거듭 넣어도 칸과 계산값이 같음', a === b && Number(a) < 0.2, `${a}, ${b}`); }
ok('콘솔 오류 없음', !t.errors.length, t.errors.join(' | ')); await t.close();
