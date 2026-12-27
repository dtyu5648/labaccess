// 소리로 듣기가 브라우저 음성에 넘기는 글과 단추의 동작을 본다. 음성은 흉내 낸 것이라 실제 발음은 확인하지 못한다.
import { open } from './common.mjs';
const t = await open({ exact: false }), { page, ok, until } = t;
await t.ctx.addInitScript(() => {
  const said = (window.__said = []), queue = []; window.__voices = [{ lang: 'en-US', localService: true, name: 'en' }, { lang: 'ko-KR', localService: false, name: 'far' }, { lang: 'ko-KR', localService: true, name: 'near' }];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { get speaking() { return queue.length > 0; }, pending: false, getVoices: () => window.__voices, speak(u) { queue.push(u); said.push({ text: u.text, lang: u.lang, voice: u.voice?.name }); if (!window.__mute) setTimeout(() => u.onstart?.(), 0); }, cancel() { queue.length = 0; window.__cancelled = (window.__cancelled ?? 0) + 1; } } });
  window.__finish = () => queue.splice(0).forEach(u => u.onend?.());
});
await t.go('lab/magnetic-field/pre'); await page.waitForFunction(() => window.__lab); await page.waitForTimeout(800); await page.getByRole('button', { name: '안내 처음부터' }).click(); await page.waitForTimeout(400);
const listen = page.getByRole('button', { name: '소리로 듣기' }), quit = page.getByRole('button', { name: '그만 듣기' }), said = () => page.evaluate(() => window.__said);
await listen.focus(); await page.keyboard.press('Enter'); let s = await said(); const text = s.map(q => q.text).join(' ');
ok('지금 할 단계를 읽음', /지금 할 단계, 8개 가운데 1번째\. 솔레노이드를/.test(text), text); ok('계기마다 이름과 값을 읽음', /전원 꺼짐/.test(text) && /홀더 \d+\.\d 센티미터/.test(text)); ok('기기 안의 한국어 음성을 먼저 고름', s.every(q => q.lang === 'ko-KR' && q.voice === 'near'));
ok('정확한 계산값은 켜지 않으면 읽지 않음', !/계산값/.test(text)); await quit.click(); ok('다시 누르면 멈춤', (await page.evaluate(() => window.__cancelled)) === 1 && await listen.count() === 1);
await listen.click(); await page.evaluate(() => window.__finish()); ok('다 읽으면 단추가 돌아옴', await until(() => listen.count()));
await listen.click(); await t.go('lab/magnetic-field/in'); ok('다른 단계로 가면 멈춤', (await page.evaluate(() => window.__cancelled)) === 2);
await t.go('lab/albumin-biuret-standard-curve/pre'); await page.waitForTimeout(1200); await page.evaluate(() => { window.__said.length = 0; }); await page.getByLabel('정확한 계산값 보기').check(); await listen.click(); s = await said(); ok('다른 실험도 읽고 켜 둔 계산값을 읽음', s.some(q => /계산값/.test(q.text)) && s.every(q => !/암페어/.test(q.text)), s.map(q => q.text).join(' ')); await quit.click();
await page.evaluate(() => { window.__voices.length = 1; window.__said.length = 0; }); await listen.click(); ok('한국어 음성이 없으면 알려 줌', /한국어 음성이 없습니다/.test(await page.locator('.v-hint').innerText()) && !(await said()).length);
await page.evaluate(() => { window.__voices.length = 0; window.__mute = true; }); await listen.click(); ok('소리가 나지 않으면 알려 줌', await until(async () => /소리를 내지 못했습니다/.test((await page.locator('.v-hint').allInnerTexts()).join()), 7000) && await listen.count() === 1);
ok('콘솔 오류 없음', !t.errors.length, t.errors.join()); await t.close();
