// 한 점만 틀리게 적은 합성 자료에서 그 줄을 짚는지 본다. 잡음은 패키지에 적힌 크기, 참값은 설계값에서 조금씩 바꾼다.
import { expect, test } from 'vitest';
import { rng } from '../src/core/bench';
import { exitCheck, screen } from '../src/core/exit';
import { scoped } from '../src/core/library-scope';
import type { Row } from '../src/core/types';
import { load, runner } from './helpers';

const N = 25, p = load('magnetic-field'), call = runner(p);
for (const run of p.experiment.runs!.map(r => r.id)) test(`${run}: 자릿수나 값을 잘못 적은 한 줄을 짚고, 정상 자료는 걸지 않는다`, async () => {
  const { x, rules } = scoped(p, run), a = x.analysis!, plan = rules.find(r => r.type === 'range' && r.column === 'amp')!, amp = (Number(plan.min) + Number(plan.max)) / 2, g = rng(77), nominal = await call('nominal', { analysis: a, run }), hit: Record<string, number> = { 1: 0, 10: 0, 0.1: 0, 1.3: 0 }; let loud = 0;
  const xs = Array.from({ length: 23 }, (_, i) => a.candidates.min + ((a.candidates.max - a.candidates.min) * i) / 22);
  for (const k of [...Object.keys(hit), 'rough']) for (let t = 0; t < N; t++) {
    const params = Object.fromEntries(a.parameters.map(q => [q.id, nominal[q.id] * (1 + 0.05 * g.n() * (q.priorRel ?? 0.3))])), y: number[] = await call('predictAt', { xs, params, run });
    // 가장 큰 값의 30%보다 큰 곳에서 한 줄을 고른다. 0에 가까운 값은 10배가 되어도 잡음과 구별되지 않는다.
    const top = Math.max(...y.map(Math.abs)), big = y.map((v, i) => (Math.abs(v) > 0.3 * top ? i : -1)).filter(i => i >= 0), at = big[Math.floor(g.u() * big.length)];
    const rows: Row[] = y.map((v, i) => { const m = v + g.n() * (k === 'rough' ? 2 : 1) * Math.hypot((a.relNoise ?? 0) * v, a.absNoise ?? 0); return { id: `r${i}`, raw: '', values: { pos: xs[i], trial: 1, amp, bx: (i === at && k !== 'rough' ? Number(k) : 1) * m * amp } }; });
    const pre = screen(x, rules, rows), fit = await call('fit', { analysis: a, points: pre.points, run }), r = exitCheck(x, rules, rows, fit, nominal, pre);
    if (k === 'rough') { if (r.findings.some(f => f.type === 'residual' && f.status === 'check')) loud++; continue; }
    if (r.findings.some(f => f.rows.includes(`r${at}`) && !['ok', 'normal'].includes(f.status)) || pre.excluded?.[`r${at}`]) hit[k]++; if (k === '1' && r.findings.some(f => f.type === 'residual' && f.status !== 'normal')) hit[k]++;
  }
  console.log(run, JSON.stringify(hit), '잡음 2배에서 경고', loud); expect(loud).toBeLessThanOrEqual(1); expect(hit['1']).toBe(0); for (const k of ['10', '0.1', '1.3']) expect(hit[k], k).toBeGreaterThanOrEqual(N * 0.9);
}, 60000);
// 분석의 x가 계산값이면 그 값으로 다시 재라고 하지 않고, 여러 열의 같은 숫자를 한 측정으로 합치지 않는다.
test('계산값을 x로 쓰는 분석에서는 그 값을 재라고 하지 않는다', async () => {
  const { x: x0, rules } = scoped(p, 'solenoid'), x = { ...x0, derived: [...x0.derived!, { id: 'posm', label: '위치 (m)', unit: 'm', expr: 'pos/100' }], analysis: { ...x0.analysis!, x: 'posm', candidates: { min: 0.03, max: 0.15, count: 25 } } }, xs = Array.from({ length: 23 }, (_, i) => 0.03 + i * 0.005);
  // 매개변수를 맞춘 뒤의 곡선 대신 평평한 trend를 직접 넣어 한 줄만 벗어나게 한다.
  const rows: Row[] = xs.map((v, i) => ({ id: `r${i}`, raw: '', values: { pos: v * 100, trial: 1, amp: 0.5, bx: (i === 9 ? 2 : 1) * 0.5 } })), pre = screen(x, rules, rows), flat = xs.map(v => ({ x: v, y: 1 }));
  const fit = { ok: true, params: { x0: 15, S: 1 }, se: {}, targets: { x0: { value: 15, se: 0.01 }, S: { value: 1, se: 0.001 } }, rmse: 0, n: 23, curve: flat, trend: pre.points.map(q => ({ x: q.x, y: 1 })) }, f = exitCheck(x, rules, rows, fit, { x0: 15, S: 1 }, pre).findings.find(q => q.type === 'residual')!;
  expect(f.status).toBe('check'); expect(f.rows).toEqual(['r9']); expect(f.measure).toEqual([]); expect(f.fixes.map(q => q.text).join()).not.toContain('메울 수 없습니다');
});
