// 합성 데이터로 Exit Check의 사슬(무엇이 → 못 하게 되는 분석 → 해결 방법)과 What-if Lab을 시험한다. 실제 측정값이 아니다.
import { expect, test } from 'vitest';
import { fmt } from '../src/core/data';
import { exitCheck, screen } from '../src/core/exit';
import { analysesOf, judgeAnalyses, plan, short } from '../src/core/goals';
import { scoped } from '../src/core/library-scope';
import type { Row } from '../src/core/types';
import { gap, direction, manualOf, measuredPairs, outsideOf, runMany, scenariosOf } from '../src/core/whatif';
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
test('구간의 처음과 끝이 같으면 그 한 점을 쟀는지 본다', () => {
  const x = load('cooling-spec-example').experiment, rule = { id: 'z', type: 'coverage', label: '처음', goal: x.objectives[0].id, severity: 'missing', source: '', why: '', column: 'time', min: '0', max: '0', count: 1 } as any, look = (r: typeof good) => exitCheck(x, [rule], rowsOf(r), null, {}, screen(x, [rule], rowsOf(r))).findings.find(f => f.rule === 'z')!;
  const zero = [{ ...good[0], time: 0 }, ...good.slice(1)], none = good.map(q => ({ ...q, time: q.time + 1 })); expect(look(zero).status).toBe('ok'); expect(look(none).status).toBe('missing'); expect(look(none).measure[0].x).toBe(0);
});
test('끝자리만 다른 두 값의 차이는 0으로 본다', () => { expect(gap(1, 1 - 3.3e-16)).toBe(0); expect(gap(1, 1.001)).toBeCloseTo(0.001, 12); expect(gap(0, 1e-12)).toBe(1e-12); });
test('규칙이 가리킨 필수 측정이 빠지면 그 분석을 할 수 있다고 하지 않는다', () => {
  const rules = [{ id: 'sign', affects: ['reverse'] }, { id: 'other' }] as any, anas = ['reverse', 'slope'].map(id => ({ id, label: id, state: 'yes', text: '모두 됩니다.' })) as any, f = (rule: string, status: string) => [{ rule, status, label: '음의 방향' }] as any;
  const r = short(rules, anas, f('sign', 'missing')); expect(r.map(a => a.state)).toEqual(['partial', 'yes']); expect(r[0].text).toContain('음의 방향');
  expect(short(rules, anas, f('sign', 'ok'))).toEqual(anas); expect(short(rules, anas, f('other', 'missing'))).toEqual(anas);
});
test('추정값이 허용 범위의 끝에 걸리면 단위를 확인하라고 하고, 곡선과의 차이를 정상이라고 하지 않는다', async () => {
  const { x, rules, r } = await check('cooling-spec-example', 'main', rowsOf(good)); expect(r.findings.find(f => f.rule === 'residual')!.status).toBe('normal');
  const rows = rowsOf(good), pre = screen(x, rules, rows), fit = await runner(load('cooling-spec-example'))('fit', { analysis: x.analysis, points: pre.points, run: 'main' }) as any, id = x.analysis!.parameters[0].id;
  const est = { id: 'e', type: 'estimable', label: '추정', goal: x.objectives[0].id, severity: 'check', source: '', why: '' } as any, bad = exitCheck(x, [est], rows, { ...fit, atBound: [id] }, {}, pre).findings;
  expect(bad.find(f => f.rule === 'residual')!.status).toBe('unknown'); expect(bad.find(f => f.rule === 'e')!.detail).toContain('단위');
});
test('한 줄만 크게 틀려 추정이 끝에 걸려도 그 줄을 짚는다', async () => {
  const p = load('cooling-spec-example'), { x, rules, r } = await check('cooling-spec-example', 'main', rowsOf(good.map((q, i) => (i === 8 ? { ...q, temp: q.temp * 10 } : q)))); void p; void r;
  const rows = rowsOf(good.map((q, i) => (i === 8 ? { ...q, temp: 90 } : q))), pre = screen(x, rules, rows), clean = rowsOf(good), fit = await runner(p)('fit', { analysis: x.analysis, points: screen(x, rules, clean).points, run: 'main' }) as any, f = exitCheck(x, [], rows, { ...fit, atBound: [x.analysis!.parameters[0].id] }, {}, { ...pre, excluded: {} }).findings.find(q => q.rule === 'residual')!;
  expect(f.status).toBe('check'); expect(f.rows).toEqual(['r8']);
});
test('빈칸 없이 조건이 달라 쓰지 않는 줄은 분석을 "일부만"으로 만들지 않는다', () => {
  const x = { columns: [{ id: 'n' }, { id: 'y' }], derived: [{ id: 'std', label: '표준', expr: 'y/(1-min(1,abs(n-1)))' }] } as any, a = [{ id: 'a', label: 'a', needs: ['std'] }] as any, st = (l: any[]) => judgeAnalyses(x, a, rowsOf(l), {}, null)[0].state;
  expect(st([{ n: 1, y: 2 }, { n: 2, y: 3 }])).toBe('yes'); expect(st([{ n: 1, y: 2 }, { n: 1, y: null }])).toBe('partial'); expect(st([{ n: 2, y: 2 }])).toBe('no');
});
test('0이 들어 있는 범위에서는 단위 실수라고 단정하지 않는다', async () => {
  // 멈춰 있어야 할 원판 2가 0.055 m/s로 움직인 기록(합성). 100으로 나누면 늘 범위에 들지만, 단위 실수가 아니라 다시 재야 할 수 있다.
  const p = load('billiards-mechanics'), run = p.experiment.runs![2].id, cols = p.experiment.columns, row = Object.fromEntries(cols.map(c => [c.id, null])) as Record<string, number | null>;
  const { rules, r } = await check('billiards-mechanics', run, rowsOf([{ ...row, m1: 0.05, m2: 0.05, u1x: 0.5, u1y: 0, v1x: 0.125, v1y: -0.217, u2x: 0.055, u2y: 0, v2x: 0.375, v2y: 0.217 }])), f = r.findings.find(q => q.rule === rules.find(k => k.id.startsWith('stationaryx'))!.id)!;
  expect(f.status).toBe('check'); expect(f.detail).toContain('cm/s'); expect(f.detail).toContain('단위가 맞으면 다시 재세요'); expect(f.when).toBe('now'); expect(f.fixes.map(q => q.text).join()).not.toContain('다시 재지 않아도');
  // 0이 들지 않은 범위는 전과 같다: 질량 50 g을 50 kg으로 적은 기록.
  const g = (await check('billiards-mechanics', run, rowsOf([{ ...row, m1: 50 }]))).r.findings.find(q => q.column === 'm1' || (q.rows.length && q.status === 'format'))!; expect(g.status).toBe('format'); expect(g.fixes[0].text).toContain('다시 재지 않아도');
});
