// 느린 컴퓨터: 첫 화면에서 주 스레드가 오래 막혀도 계산이 멈춘 것으로 잘못 판단하지 않아야 한다.
import { open } from './common.mjs';
const t = await open(), { page, ok, read, until } = t;
await t.ctx.addInitScript(() => { if (self !== top) return; new MutationObserver(() => { if (document.querySelector('iframe[sandbox]') && !window.__slow) { window.__slow = 1; addEventListener('message', () => setTimeout(() => { const e = performance.now() + 4000; while (performance.now() < e); }, 0), { once: true }); } }).observe(document, { childList: true, subtree: true }); });
await t.go('lab/magnetic-field/pre');
ok('4초 동안 막혀도 첫 계산값이 나옴', await until(async () => { const v = (await read()).bx; return v && v !== '—'; }, 15000), (await read()).bx);
ok('오류 안내가 뜨지 않음', !(await page.locator('.v-err').count()), (await page.locator('.v-err').allTextContents()).join());
await t.close();
