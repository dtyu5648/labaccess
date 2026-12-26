import { exitCheck, screen } from './exit';
import { defaults } from './control';
import { scoped } from './library-scope';
import type { Analysis, DesignResult, FitResult, Pkg, Row, State } from './types';

export type Call = <T = any>(method: string, args?: unknown, limit?: number) => Promise<T>;
export interface RefCase { pkg: string; run?: string; name: string; state: State; expect: Record<string, number> }
export interface CheckCase { id: string; pkg: string; run: string; expected: string; detail: string; rows: Record<string, number | null>[] }
export interface CheckOut { id: string; pkg: string; expected: string; detail: string; found: string[]; ok: boolean }
export interface DesignOut { pkg: string; run: string; target: string; label: string; start: number; uniform: number; advised: number; trials: number; budget: number; failUniform: number; failAdvised: number }

export async function reference(p: Pkg, cases: RefCase[], call: Call) {
  const out: { name: string; output: string; expected: number; got: number; diff: number }[] = [];
  for (const c of cases) {
    const run = p.experiment.runs?.find(r => r.id === c.run), pr = p.interaction.presets.find(q => q.id === (run?.preset ?? p.interaction.start)) ?? p.interaction.presets[0];
    const r = await call('compute', { state: { ...defaults(p.experiment), ...pr.state, ...run?.state, ...c.state }, t: 0, wires: pr.wires ?? [], placements: pr.placements ?? {} });
    for (const [k, v] of Object.entries(c.expect)) out.push({ name: c.name, output: k, expected: v, got: Number(r.outputs[k]), diff: Math.abs(Number(r.outputs[k]) - v) / Math.max(Math.abs(v), 1e-9) });
  }
  return out;
}
/** 정상 데이터에서는 확보 완료·판단 불가 말고 다른 표시가 나오면 오탐으로 센다. */
export async function checks(p: Pkg, cases: CheckCase[], call: Call): Promise<CheckOut[]> {
  const out: CheckOut[] = [];
  for (const c of cases) {
    const { x, rules } = scoped(p, c.run), rows: Row[] = c.rows.map((values, i) => ({ id: String(i), values, raw: '' })), pre = screen(x, rules, rows);
    let fit: FitResult | null = null, nominal = {};
    if (x.analysis) { nominal = await call('nominal', { analysis: x.analysis, run: c.run }); if (pre.points.length) fit = await call('fit', { analysis: x.analysis, points: pre.points, run: c.run }, 8000); }
    const found = exitCheck(x, rules, rows, fit, nominal, pre).findings.filter(f => !['ok', 'unknown'].includes(f.status)).map(f => f.rule);
    out.push({ id: c.id, pkg: c.pkg, expected: c.expected, detail: c.detail, found, ok: c.expected === 'normal' ? !found.length : found.includes(c.expected) });
  }
  return out;
}
export function rng(seed: number) { let s = seed >>> 0; const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) }; }
const spread = (a: Analysis, n: number) => Array.from({ length: n }, (_, i) => { const c = a.candidates, q = n === 1 ? 0.5 : i / (n - 1), v = c.scale === 'log' ? c.min * (c.max / c.min) ** q : c.min + (c.max - c.min) * q; return c.round ? Math.round(v / c.round) * c.round : v; });

/** 같은 횟수를 더 잴 때 고른 간격과 추천 조건 중 어느 쪽이 참값에 가까운지 합성 데이터로 비교한다. */
export async function designTest(p: Pkg, run: string, call: Call, o: { trials: number; start: number; budget: number; vary: number; seed: number }, tick?: (n: number) => void): Promise<DesignOut[]> {
  const { x } = scoped(p, run), a = x.analysis!, g = rng(o.seed), err = { start: [] as number[][], uniform: [] as number[][], advised: [] as number[][] }; let fu = 0, fa = 0;
  for (let t = 0; t < o.trials; t++) {
    const truth: Record<string, number> = {}; for (const q of a.parameters) truth[q.id] = Math.min(q.max, Math.max(q.min, q.init * (1 + (2 * g.u() - 1) * Math.min(o.vary, q.priorRel ?? 0.3))));
    const T = await call<Record<string, number>>('nominal', { analysis: { ...a, parameters: a.parameters.map(q => ({ ...q, init: truth[q.id] })) }, run });
    const measure = async (xs: number[]) => { const y = await call<number[]>('predictAt', { xs, params: truth, run }); return xs.map((v, i) => ({ x: v, y: y[i] + g.n() * Math.hypot((a.relNoise ?? 0) * y[i], a.absNoise ?? 0) })); };
    const first = await measure(spread(a, o.start)), fit = (points: any[]) => call<FitResult>('fit', { analysis: a, points, run }, 8000), f0 = await fit(first);
    const c = a.candidates, uni = Array.from({ length: o.budget }, (_, i) => { const q = (i + 0.5) / o.budget, v = c.scale === 'log' ? c.min * (c.max / c.min) ** q : c.min + (c.max - c.min) * q; return c.round ? Math.round(v / c.round) * c.round : v; });
    const d = await call<DesignResult>('design', { analysis: a, points: first, budget: o.budget, fitted: f0, run }, 8000), adv = d.suggestions.flatMap(s => Array(s.repeats).fill(s.x));
    const [u, v] = [await fit([...first, ...(await measure(uni))]), await fit([...first, ...(await measure(adv))])];
    const e = (f: FitResult) => a.targets.map(q => (f.ok && !f.atBound?.length ? Math.abs(f.targets[q.id].value / T[q.id] - 1) : NaN));
    if (e(u).some(Number.isNaN)) fu++; if (e(v).some(Number.isNaN)) fa++;
    err.start.push(e(f0)); err.uniform.push(e(u)); err.advised.push(e(v)); tick?.(t + 1);
  }
  // 실패한 시도까지 공평하게 보려고 중앙값을 쓰고, 추정 실패는 무한대로 둔다.
  const med = (l: number[][], k: number) => { const s = l.map(q => (Number.isNaN(q[k]) ? Infinity : q[k])).sort((p, q) => p - q); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
  return a.targets.map((q, k) => ({ pkg: p.manifest.id, run, target: q.id, label: q.label, start: med(err.start, k), uniform: med(err.uniform, k), advised: med(err.advised, k), trials: o.trials, budget: o.budget, failUniform: fu, failAdvised: fa }));
}
