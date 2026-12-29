// ChatGPT Edu가 만든 "로렌츠힘"을 패키지 밖에서 비교한다. 코일의 자기장은 비오–사바르 합으로, 평형각은 두 토크의 차를 이분법으로 풀어 구한다.
import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { derive } from '../src/core/data';
import { exitCheck, screen } from '../src/core/exit';
import { scoped } from '../src/core/library-scope';
import { manualOf, measuredPairs, runMany, scenariosOf } from '../src/core/whatif';
import { load, runner } from './helpers';

const p = load('lorentz-current-balance'), call = runner(p), RAD = Math.PI / 180;
/** 한 축 위의 두 고리(간격 R)가 한가운데에 만드는 자기장. 고리를 720조각으로 나눠 더한다. */
const field = (i: number, R: number, N: number) => { let B = 0; const n = 720; for (const z of [-R / 2, R / 2]) for (let k = 0; k < n; k++) { const a = (2 * Math.PI * k) / n, l = [-R * Math.sin(a), R * Math.cos(a)], r = [-R * Math.cos(a), -R * Math.sin(a)]; B += (1e-7 * N * i * (l[0] * r[1] - l[1] * r[0]) * ((2 * Math.PI) / n)) / (r[0] ** 2 + r[1] ** 2 + z * z) ** 1.5; } return Math.abs(B) * Math.sign(i); };
/** 6 I w d B cosθ = M g (r + D/2) sin(θ − θ₀) */
const rise = (q: { i: number; I: number; R: number; N: number; w: number; d: number; L: number; M: number; a: number; t0?: number }) => { const B = field(q.i, q.R, q.N), t0 = q.t0 ?? 0, f = (t: number) => 6 * q.I * q.w * q.d * B * Math.cos(t) - q.M * 9.81 * q.a * Math.sin(t - t0); let lo = -1.5, hi = 1.5; for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; } return 1000 * q.L * Math.tan(lo); };
const G = { R: 0.0645, N: 280, w: 0.022, d: 0.11, L: 0.135, M: 0.065, a: 0.0035 + 0.001 };
const wires = (b: number, c = 1) => [['ps.p1plus', c > 0 ? 'hc.a' : 'hc.b'], ['ps.p1com', c > 0 ? 'hc.b' : 'hc.a'], ['ps.p2com', b > 0 ? 'beam.a' : 'beam.b'], ['ps.p2minus', b > 0 ? 'beam.b' : 'beam.a']];
const at = async (i: number, I: number, trim = 0) => ((await call('compute', { state: { ...defaults(p.experiment), power: true, output: true, trim, setCoil: Math.abs(i), setBeam: Math.abs(I) }, t: 0, wires: wires(I < 0 ? -1 : 1, i < 0 ? -1 : 1), placements: { 'stand.slot': 'balance' } })) as any).outputs;

test('로렌츠힘: 눈금이 따로 푼 토크 평형과 같고 전류를 뒤집으면 반대로 움직인다', async () => {
  let n = 0, stops = 0;
  for (const i of [-2.5, -0.5, 0, 0.5, 1.5, 2.5]) for (const I of [-2, -0.75, 0, 0.25, 1, 2]) for (const trim of [-3, 0, 2]) {
    const o = await at(i, I, trim), y = rise({ ...G, i, I, t0: trim * RAD }); expect(o.coilAmp).toBeCloseTo(i, 9); expect(o.beamAmp).toBeCloseTo(I, 9);
    if (Math.abs(y) < 22) { n++; expect(o.atStop).toBe(false); expect(Math.abs(o.rulerPosition - 25 - y), `${i} ${I} ${trim}`).toBeLessThan(1e-3); } else { stops++; expect(o.atStop).toBe(true); }
  }
  expect(n).toBeGreaterThan(90); expect(n + stops).toBe(108);
});
test('로렌츠힘: What-if가 조건의 끝까지 따로 푼 평형과 같다', async () => {
  const w = scenariosOf(p.experiment, 'main')[0], m = manualOf(w), list: Record<string, number>[] = [m]; for (const q of w.inputs) for (const f of [0, 0.3, 1]) list.push({ ...m, [q.id]: q.min + f * (q.max - q.min) });
  const out = await runMany(call as any, p.experiment, w, 'main', list); list.forEach((v, k) => { const r = out[k].results, y = rise({ i: v.ihc, I: v.ib, R: v.radius, N: v.turns, w: v.gain / 6, d: 1, L: 1, M: 1, a: 1 }); expect(Math.abs(r.deltaMm! - y), JSON.stringify(v)).toBeLessThan(1e-3); expect(Math.abs(r.fieldMt! - 1000 * field(v.ihc, v.radius, v.turns))).toBeLessThan(1e-6); });
});
const dims = { w: 0.022, d: 0.11, L: 0.135, D: 0.002, r: 0.0035, R: 0.0645, M: 0.065, NHC: 280 };
/** 매뉴얼의 45칸과 반전, 대조를 0.5 mm 눈금으로 읽은 합성 자료 */
const table = async (change: (v: Record<string, number | null>, k: number) => Record<string, number | null> = v => v) => { const a: [number, number][] = [[0, 0], [0, 1], [0.5, -1]]; for (const i of [0.5, 1, 1.5, 2, 2.5]) for (let k = 0; k <= 8; k++) a.push([i, k / 4]); const rows = []; for (const [k, [ihc, ib]] of a.entries()) { const o = await at(ihc, ib); rows.push({ id: `${k}`, raw: '', values: change({ ihc, ib, y: Math.round(o.rulerPosition * 2) / 2, y0: 25, free: 1, ...(k ? {} : dims) }, k) }); } return rows as any[]; };
const check = async (rows: any[]) => { const { x, rules } = scoped(p, 'main'), pre = screen(x, rules, rows), nom = await call('nominal', { analysis: x.analysis }), fit = pre.points.length ? await call('fit', { analysis: x.analysis, points: pre.points }) : null; return { fit, bad: exitCheck(x, rules, rows, fit as any, nom, pre).findings.filter(f => !['ok', 'normal'].includes(f.status)) }; };
test('로렌츠힘: 기록표를 다 채우면 경고 없이 이론 기울기를 되찾는다', async () => {
  const rows = await table(), { fit, bad } = await check(rows), th = derive(p.experiment, rows[0]).sTheory!; expect(th).toBeCloseTo(rise({ ...G, i: 1, I: 1 }), 3); expect(Math.abs(fit.params.slope / th - 1)).toBeLessThan(0.01); expect(bad.map(f => `${f.status} ${f.rule}`)).toEqual([]);
  const w = scenariosOf(p.experiment, 'main')[0], full = rows.slice(3, 6).map(q => ({ ...q, values: { ...q.values, ...dims } })), q = measuredPairs(p.experiment, w, full)[2], [o] = await runMany(call as any, p.experiment, w, 'main', [{ ...manualOf(w), ...q.inputs }]); expect(Math.abs(q.results.deltaMm! - o.results.deltaMm!)).toBeLessThan(0.3);
});
test('로렌츠힘: 넣은 문제를 찾고, 정상인 자료는 의심하지 않는다', async () => {
  const has = async (want: string[], f?: any, cut: (r: any[]) => any[] = r => r) => { const { bad } = await check(cut(await table(f))), got = bad.map(b => `${b.status} ${b.rule}`); for (const w of want) expect(got).toContain(w); };
  await has(['missing plan_3'], undefined, r => r.filter(q => q.values.ihc !== 1.5)); await has(['missing polarity'], undefined, r => r.filter((_, k) => k !== 2)); await has(['note control_on', 'note control_off'], undefined, r => r.slice(2)); await has(['error beam_units'], (v: any) => ({ ...v, ib: v.ib * 1000 }));
  await has(['missing fixed_coil_low'], undefined, r => r.filter(q => !(q.values.ihc === 0.5 && q.values.ib === 0))); await has(['missing reference'], (v: any) => ({ ...v, y0: null })); await has(['format w_units', 'format M_units'], (v: any, k: number) => (k ? v : { ...v, w: 22, M: 65 })); await has(['missing plan_5'], undefined, r => r.slice(0, 41));
});
test('로렌츠힘: 치수를 비우면 계산값의 구간이 아니라 적을 칸을 알려 준다', async () => {
  const blank = Object.fromEntries(Object.keys(dims).map(k => [k, null])), see = async (first: Record<string, number | null>) => (await check(await table((v, k) => ({ ...v, ...(k ? blank : first) })))).bad.find(f => f.rule === 'geometry')!;
  const f = await see(blank); expect(f.status).toBe('missing'); expect(f.fixes.at(-1)!.text).toContain('도선 폭 w'); expect(f.fixes.at(-1)!.text).toContain('코일당 권수 NHC'); expect(JSON.stringify(f)).not.toMatch(/mm\/A²/);
  const g = await see({ ...dims, M: null }); expect(g.detail).toContain('천칭 질량 M.'); expect(g.detail).not.toContain('도선 폭');
});
