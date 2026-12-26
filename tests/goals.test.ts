// 합성 데이터로 Exit Check의 사슬(무엇이 → 못 하게 되는 분석 → 해결 방법)과 What-if Lab을 시험한다. 실제 측정값이 아니다.
import { expect, test } from 'vitest';
import { fmt } from '../src/core/data';
import { exitCheck, screen } from '../src/core/exit';
import { analysesOf, plan } from '../src/core/goals';
import { scoped } from '../src/core/library-scope';
import type { Row } from '../src/core/types';
import { direction, manualOf, measuredPairs, outsideOf, runMany, scenariosOf } from '../src/core/whatif';
import { load, runner } from './helpers';

const rowsOf = (l: Record<string, number | null>[], bad: Record<number, Record<string, string>> = {}): Row[] => l.map((v, i) => ({ id: `r${i}`, values: v, raw: '', ...(bad[i] && { bad: bad[i] }) }));
const check = async (id: string, run: string, rows: Row[]) => {
  const p = load(id), call = runner(p), { x, rules } = scoped(p, run), pre = screen(x, rules, rows), a = x.analysis;
  const nominal = a ? await call('nominal', { analysis: a, run }) : {}, fit = a && pre.points.length ? await call('fit', { analysis: a, points: pre.points, run }) : null;
  return { x, rules, r: exitCheck(x, rules, rows, fit, nominal, pre) };
};
const cool = (t: number) => 22 + 58 * Math.exp(-t / 30), good = [0, 0, 0, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 105, 120].map((t, i) => ({ time: t, trial: 1, temp: Math.round((cool(t) + [0.1, -0.1, 0][i % 3]) * 10) / 10 }));

test('빈칸은 못 하게 되는 분석과 해결 방법까지 이어진다', async () => {
  const { r } = await check('cooling-spec-example', 'main', rowsOf(good.map((q, i) => (i === 5 ? { ...q, temp: null } : q))));
  const f = r.findings.find(q => q.type === 'required' && q.status === 'missing')!;
  expect(f.affects.length).toBeGreaterThan(0); expect(f.fixes.length).toBeGreaterThan(0); expect(r.findings[0].rank).toBeGreaterThanOrEqual(f.rank);
});
test('있을 수 없는 값과 숫자가 아닌 글을 따로 알린다', async () => {
  const a = await check('cooling-spec-example', 'main', rowsOf(good.map((q, i) => (i === 5 ? { ...q, temp: -400, time: -5 } : q)))); expect(a.r.findings.some(f => f.status === 'impossible')).toBe(true);
  const b = await check('cooling-spec-example', 'main', rowsOf(good.map((q, i) => (i === 5 ? { ...q, temp: null } : q)), { 5: { temp: '칠십' } })); expect(b.r.findings.some(f => f.status === 'format')).toBe(true);
});
test('데이터가 없으면 할 수 있는 분석이 없다', async () => { const { r } = await check('magnetic-field', 'solenoid', []); expect(r.analyses.length).toBeGreaterThan(0); expect(r.analyses.every(a => a.state === 'no')).toBe(true); });
test('이론에서 조금 벗어났다는 까닭만으로 오류라고 하지 않는다', async () => {
  // 모델에 없는 완만한 차이(최대 0.4 °C)를 더한다. 확인은 권할 수 있지만 오류나 불가능으로 부르면 안 된다.
  const { r } = await check('cooling-spec-example', 'main', rowsOf(good.map(q => ({ ...q, temp: q.temp + 0.4 * Math.sin(q.time / 25) }))));
  expect(r.findings.filter(f => ['error', 'impossible', 'format'].includes(f.status)).map(f => f.label)).toEqual([]);
});
/** 새 항목을 적지 않은 패키지. 예전 규격으로 만든 ZIP은 이렇게 들어온다. */
const old = () => { const p = load('billiards-mechanics'); delete p.experiment.analyses; delete p.experiment.whatIf; return p; };
test('새 항목이 없는 예전 패키지에서도 분석 목록과 점검이 된다', async () => {
  const p = old();
  for (const run of p.experiment.runs!.map(r => r.id)) { const { x, rules } = scoped(p, run); expect(analysesOf(x, rules).length, run).toBeGreaterThan(0); }
});
test('추가 측정은 남은 횟수를 넘지 않고 근거를 밝힌다', async () => {
  const p = load('cooling-spec-example'), call = runner(p), { x, rules } = scoped(p, 'main'), rows = rowsOf(good.slice(0, 6)), pre = screen(x, rules, rows), nominal = await call('nominal', { analysis: x.analysis }), fit = await call('fit', { analysis: x.analysis, points: pre.points });
  const r = exitCheck(x, rules, rows, fit, nominal, pre), design = await call('design', { analysis: x.analysis, points: pre.points, budget: 4, fitted: fit }), { steps } = plan(x, rules, r.findings, design, 4, 3);
  expect(steps.length).toBeGreaterThan(0); expect(steps.reduce((n, s) => n + s.times, 0)).toBeLessThanOrEqual(4); expect(steps.every(s => s.why && s.improves.length && s.minutes === s.times * 3)).toBe(true);
  expect(plan(x, rules, r.findings, null, 4, 3).steps.every(s => s.basis === 'rule')).toBe(true);
});
test('What-if는 compute와 같은 물리를 쓴다', async () => {
  const p = load('cooling-spec-example'), w = scenariosOf(p.experiment, 'main')[0], call = runner(p), [a, b] = await runMany(call as any, p.experiment, w, 'main', [manualOf(w), { ...manualOf(w), vol: 400 }]);
  expect(b.results.tau).toBeCloseTo(a.results.tau! * 2, 9); expect(direction(a.results.temp, b.results.temp)).toBe('up'); expect(direction(100, 100.5)).toBe('same');
  expect(outsideOf(w, { ...manualOf(w), vol: 500 })).toEqual(['물의 양']); expect(measuredPairs(p.experiment, w, rowsOf(good)).length).toBe(good.length);
});
test('패키지가 탐구를 적지 않으면 모델이 있는 세부 실험에서만 열린다', async () => {
  const p = old(), n = Object.fromEntries(p.experiment.runs!.map(r => [r.id, scenariosOf(scoped(p, r.id).x, r.id)])); expect(Object.keys(n).filter(k => n[k].length)).toEqual(['wall']);
  const w = n.wall[0], x = scoped(p, 'wall').x, [a, b] = await runMany(runner(p) as any, x, w, 'wall', [manualOf(w), { eWall: 0.35 }]); expect(b.results['@y']! / a.results['@y']!).toBeCloseTo(0.5, 9);
});
test('자릿수를 잘못 적은 패키지에서도 멈추지 않는다', () => { for (const d of [0, -3, 500, NaN]) expect(() => fmt(24.53, '°C', d)).not.toThrow(); });
test('빠진 필수 측정은 계산으로만 고른 측정보다 먼저 한다', () => {
  const x = load('cooling-spec-example').experiment, f = { rule: 'm', type: 'coverage', label: '빠진 구간', status: 'missing', detail: '', goal: 'o1', source: '', rows: [], measure: [{ x: 300, label: '300 s', times: 1 }], affects: [], fixes: [], when: 'now', rank: 70 } as any, d = { suggestions: [{ x: 7, repeats: 2, reason: '', must: false }] } as any;
  const { steps, left } = plan(x, [{ id: 'm', type: 'coverage', column: 'other' } as any], [f], d, 2, 1); expect(steps.map(s => s.basis)).toEqual(['rule', 'math']); expect(left[0].basis).toBe('math'); expect(fmt(1500, 's')).toBe('1500 s'); expect(fmt(0.0015, 's')).toBe('1.5 ms');
});
