// ChatGPT Edu가 만든 "알부민 농도 재기"를 패키지 밖에서 비교한다. 흡광도는 모두 합성 자료이며 실제 측정값이 아니다.
import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { exitCheck, screen } from '../src/core/exit';
import { plan } from '../src/core/goals';
import { runCases } from '../src/core/bench';
import { runMany } from '../src/core/whatif';
import { load, runner } from './helpers';

const p = load('albumin-biuret-standard-curve'), call = runner(p), x = p.experiment, rules = p.validation.rules, C = [0, 0.125, 0.25, 0.5, 0.75, 1, null];
const at = async (s: Record<string, unknown>, tube?: number, t = 20) => ((await call('compute', { state: { ...defaults(x), power: true, wavelength: 550, filter550: true, lidClosed: true, zeroDial: 4, spanDial: 1, ...s }, t, wires: [], placements: tube ? { sample: `Q${tube}` } : {} })) as any).outputs;
/** 가상 장비의 기울기 0.8과 다른 0.33으로 만든, ±0.008만큼 흩어진 표 */
const table = () => C.map((c, i) => ({ c, tube: i + 1, absorbance: Math.round(((c ?? 0.62) * 0.33 + [0.002, -0.006, 0.008, -0.007, 0.005, -0.004, 0.003][i]) * 1000) / 1000 }) as Record<string, number | null>);
const check = async (l: Record<string, number | null>[]) => { const rows = l.map((values, i) => ({ id: `${i}`, raw: '', values })), pre = screen(x, rules, rows), fit = pre.points.length ? ((await call('fit', { analysis: x.analysis, points: pre.points })) as any) : null, r = exitCheck(x, rules, rows, fit, (await call('nominal', { analysis: x.analysis })) as any, pre); return { r, bad: r.findings.filter(f => !['ok', 'normal'].includes(f.status)).map(f => `${f.status} ${f.rule}`) }; };

test('알부민: 보정하고 읽은 흡광도가 비어-람베르트 식과 같고, 보정 전에는 틀린다', async () => {
  expect((await runCases(p, call)).filter(c => !c.ok)).toEqual([]);
  expect((await at({})).transmittance).toBe(0); expect((await at({}, 1)).transmittance).toBe(100);
  for (const [i, c] of [0.125, 0.25, 0.5, 0.75, 1].entries()) { const o = await at({ absMode: true }, i + 2); expect(o.knownC).toBe(c); expect(o.absorbance).toBeCloseTo(-Math.log10(10 ** (-0.8 * c)), 3); expect((await at({ absMode: true, zeroDial: 0 }, i + 2)).absorbance).toBeLessThan(o.absorbance); }
  for (const s of [{ wavelength: 500 }, { filter550: false }, { lidClosed: false }]) expect((await at({ absMode: true, ...s }, 4)).absorbance).toBeNull(); expect((await at({ absMode: true }, 4, 5)).absorbance).toBeNull(); expect((await at({ absMode: true }, 7)).knownC).toBeNull();
});
test('알부민: What-if가 영점 오차를 넣은 식과 같다', async () => {
  const w = x.whatIf![0], list = [0, 0.125, 0.5, 1.25].flatMap(concentration => [0, 3, 4, 10].map(zeroDial => ({ concentration, zeroDial }))), out = await runMany(call as any, x, w, '', list);
  list.forEach((v, i) => { const T = 100 * 10 ** (-0.8 * v.concentration) + 4 - v.zeroDial; expect(out[i].results.transmittance).toBeCloseTo(T, 9); expect(out[i].results.absorbance).toBeCloseTo(-Math.log10(T / 100), 9); });
});
test('알부민: 정상인 표는 의심하지 않고, 넣은 문제는 찾는다', async () => {
  const ok = await check(table()); expect(ok.bad).toEqual([]); expect(ok.r.analyses.map(a => a.state)).toEqual(ok.r.analyses.map(() => 'yes'));
  const no4 = await check(table().filter(q => q.tube !== 4)); expect(no4.bad).toEqual(['missing needTube4']); expect(plan(x, rules, no4.r.findings, null, 5, 2).steps[0].label).toBe('4번 표준 0.500 g/50 mL의 농도와 흡광도'); expect((await check(table().slice(0, 6))).bad).toEqual(['missing needUnknown']);
  const change = async (f: (q: Record<string, number | null>) => object) => (await check(table().map(q => ({ ...q, ...f(q) }) as Record<string, number | null>))).bad;
  expect(await change(q => ({ absorbance: 100 * 10 ** -q.absorbance! }))).toContain('check absRange'); expect(await change(q => ({ c: q.c && q.c * 20 }))).toContain('error standardLabel'); expect(await change(q => (q.tube === 1 ? { absorbance: 0.05 } : {}))).toEqual(['check blankOffset']); expect(await change(q => (q.tube === 4 ? { absorbance: q.absorbance! * 2 } : {}))).toEqual(['check residual']);
});
