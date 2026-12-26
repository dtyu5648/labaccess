import { evaluate } from './expr';
import { derive, fmt } from './data';
import type { DesignResult, Experiment, FitResult, Row, Rule } from './types';

export type Status = 'ok' | 'missing' | 'error' | 'check' | 'unknown';
export const STATUS_LABEL: Record<Status, string> = {
  ok: '확보 완료', missing: '필수 데이터 부족', error: '오류 가능성', check: '추가 확인 필요', unknown: '현재 정보로 판단 불가',
};
export interface Finding {
  rule: string; type: string; label: string; status: Status; detail: string; goal: string; why?: string; source: string;
  rows: string[]; measure: { x: number | null; label: string; times: number }[]; zone?: [number, number];
}
export interface Report { findings: Finding[]; goals: { id: string; text: string; status: Status }[]; excluded: Record<string, string>; basis: 'fit' | 'nominal' }

const median = (a: number[]) => { const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
type D = { row: Row; v: Record<string, number | null> };

function groups(ds: D[], by: string[]) {
  const g = new Map<string, D[]>();
  for (const d of ds) {
    const k = by.map(b => d.v[b]); if (k.some(x => x === null)) continue;
    const s = k.map(x => Number((x as number).toPrecision(8))).join('|'); (g.get(s) ?? g.set(s, []).get(s)!).push(d);
  }
  return [...g.values()];
}
/** 모델 없이 볼 수 있는 문제 행을 찾아 추정에서만 뺀다. 원본 데이터는 그대로 둔다. */
export function screen(x: Experiment, rules: Rule[], rows: Row[]) {
  const ds: D[] = rows.map(row => ({ row, v: derive(x, row) })), excluded: Record<string, string> = {};
  const out = new Map<string, { bad: D[]; judged: number; groups: number }>();
  for (const r of rules) {
    if (r.type === 'range') {
      const has = ds.filter(d => d.v[r.column!] !== null);
      const bad = has.filter(d => d.v[r.column!]! < Number(r.min) || d.v[r.column!]! > Number(r.max));
      bad.forEach(d => (excluded[d.row.id] = r.label)); out.set(r.id, { bad, judged: has.length, groups: 0 });
    } else if (r.type === 'saturation') {
      const has = ds.filter(d => d.v[r.column!] !== null), bad = has.filter(d => Math.abs(d.v[r.column!]!) >= r.limit! * 0.995);
      bad.forEach(d => (excluded[d.row.id] = r.label)); out.set(r.id, { bad, judged: has.length, groups: 0 });
    }
  }
  for (const r of rules) if (r.type === 'outlier') {
    const bad: D[] = []; let judged = 0; const gs = groups(ds.filter(d => !excluded[d.row.id]), r.by!);
    for (const g of gs) {
      const h = g.filter(d => d.v[r.column!] !== null); if (h.length < 3) continue;
      judged++; const m = median(h.map(d => d.v[r.column!]!));
      h.forEach(d => { if (Math.abs(d.v[r.column!]! - m) > r.threshold! * Math.abs(m)) bad.push(d); });
    }
    bad.forEach(d => (excluded[d.row.id] = r.label)); out.set(r.id, { bad, judged, groups: gs.length });
  }
  const a = x.analysis;
  const points = a ? ds.filter(d => !excluded[d.row.id] && d.v[a.x] !== null && d.v[a.y] !== null).map(d => ({ x: d.v[a.x]!, y: d.v[a.y]! })) : [];
  return { ds, excluded, screened: out, points };
}

export function exitCheck(x: Experiment, rules: Rule[], rows: Row[], fit: FitResult | null, nominal: Record<string, number>, pre = screen(x, rules, rows)): Report {
  const { ds, excluded, screened } = pre;
  const useFit = !!fit?.ok && !fit.atBound?.length && Object.values(fit.targets).every(t => t.se < 0.15 * Math.abs(t.value));
  const ref: Record<string, number> = useFit ? { ...nominal, ...fit!.params, ...Object.fromEntries(Object.entries(fit!.targets).map(([k, t]) => [k, t.value])) } : nominal;
  const from = useFit ? '데이터로 추정한 값 기준' : '설계값 기준';
  const col = (id?: string) => x.columns.find(c => c.id === id) ?? x.derived?.find(c => c.id === id);
  const F = (id: string | undefined, v: number) => fmt(v, col(id)?.unit ?? '', 4);
  const nice = (v: number) => { const r = x.analysis?.candidates.round; return r ? Math.round(v / r) * r : Number(v.toPrecision(3)); };
  const lineOf = (d: D) => `${rows.indexOf(d.row) + 1}번째 줄`;
  const lines = (b: D[]) => b.slice(0, 5).map(lineOf).join(', ') + (b.length > 5 ? ` 외 ${b.length - 5}개` : '');

  // 범위 오류로 뺀 줄. 단위만 고치면 되살아나므로, 그 때문에 생긴 부족은 따로 재라고 하지 않는다.
  const fixable = new Set(rules.filter(r => r.type === 'range').flatMap(r => screened.get(r.id)?.bad.map(d => d.row.id) ?? []));
  const judge = (r: Rule, clean: D[]): Finding => {
    const base = { rule: r.id, type: r.type, label: r.label, goal: r.goal, why: r.why, source: r.source, rows: [] as string[], measure: [] as Finding['measure'] };
    const ok = (detail: string): Finding => ({ ...base, status: 'ok', detail });
    const no = (detail: string, o: Partial<Finding> = {}): Finding => ({ ...base, status: r.severity, detail, ...o });
    const unk = (detail: string): Finding => ({ ...base, status: 'unknown', detail });
    if (!rows.length) return r.type === 'required' ? { ...base, status: 'missing', detail: '아직 측정값이 없습니다.' } : unk('측정값이 있어야 판단할 수 있습니다.');
    const c = r.column;
    const distinct = () => [...new Set(clean.filter(d => d.v[c!] !== null && (!x.analysis || c !== x.analysis.x || d.v[x.analysis.y] !== null)).map(d => d.v[c!]!))].sort((a, b) => a - b);
    try {
      switch (r.type) {
        case 'required': {
          const bad = ds.filter(d => r.columns!.some(k => d.v[k] === null));
          if (!bad.length) return ok('필수 칸이 모두 채워져 있습니다.');
          const cx = x.columns.find(k => k.role === 'condition')?.id;
          return no(`빈칸이나 숫자가 아닌 값이 ${bad.length}줄 있습니다: ${lines(bad)}`, {
            rows: bad.map(d => d.row.id),
            measure: bad.slice(0, 8).map(d => ({ x: cx ? d.v[cx] : null, times: 1, label: `${cx && d.v[cx] !== null ? F(cx, d.v[cx]!) + '의 ' : lineOf(d) + '의 '}${r.columns!.filter(k => d.v[k] === null).map(k => col(k)!.label).join(', ')}` })),
          });
        }
        case 'repeats': {
          const need = r.count!, gs = groups(clean, r.by!), few = gs.filter(g => g.length < need);
          if (!gs.length) return unk('사용할 수 있는 측정 조건이 없습니다.');
          if (!few.length) return ok(`조건 ${gs.length}개 모두 ${need}회 이상 쟀습니다.`);
          const name = (g: D[]) => r.by!.map(b => F(b, g[0].v[b]!)).join(', ');
          return no(`${few.length}개 조건의 반복이 ${need}회보다 적습니다: ${few.slice(0, 5).map(g => `${name(g)} (${g.length}회)`).join(', ')}`, {
            rows: few.flat().map(d => d.row.id), measure: few.slice(0, 12).map(g => ({ x: g[0].v[r.by![0]], times: need - g.length, label: name(g) })),
          });
        }
        case 'range': {
          const s = screened.get(r.id)!; if (!s.judged) return unk('판단할 값이 없습니다.');
          if (!s.bad.length) return ok(`모든 값이 ${F(c, Number(r.min))}~${F(c, Number(r.max))} 안에 있습니다.`);
          const alt = Object.entries((col(c) as any)?.altUnits ?? {}) as [string, number][];
          const hit = alt.find(([, k]) => s.bad.every(d => d.v[c!]! * k >= Number(r.min) && d.v[c!]! * k <= Number(r.max)));
          const back = alt.find(([, k]) => s.bad.every(d => d.v[c!]! / k >= Number(r.min) && d.v[c!]! / k <= Number(r.max)));
          const hint = hit ? ` ${hit[0]} 단위 값을 ${(col(c) as any).unit}로 적었을 가능성이 있습니다.` : back ? ` ${back[0]} 단위로 잘못 불러왔을 가능성이 있습니다.` : ' 실제로 그 조건에서 쟀는지 확인하세요.';
          return no(`계획한 범위를 벗어난 값이 ${s.bad.length}개 있습니다: ${lines(s.bad)}.${hint}`, { rows: s.bad.map(d => d.row.id) });
        }
        case 'outlier': {
          const s = screened.get(r.id)!;
          if (!s.judged) return unk('같은 조건을 3번 이상 잰 데이터가 없어 이상값을 가려낼 수 없습니다.');
          if (!s.bad.length) return ok(`반복 측정이 중앙값의 ±${r.threshold! * 100}% 안에 있습니다.${s.judged < s.groups ? ` 반복이 3회 미만인 조건 ${s.groups - s.judged}개는 판단하지 못했습니다.` : ''}`);
          const cx = r.by![0];
          return no(`같은 조건의 중앙값에서 ${r.threshold! * 100}% 넘게 벗어난 값이 있습니다: ${lines(s.bad)}. 지우지 말고 다시 재서 확인하세요.`, {
            rows: s.bad.map(d => d.row.id), measure: [...new Set(s.bad.map(d => d.v[cx]!))].map(v => ({ x: v, times: 1, label: F(cx, v) })),
          });
        }
        case 'saturation': {
          const s = screened.get(r.id)!; if (!s.judged) return unk('판단할 값이 없습니다.');
          return s.bad.length ? no(`측정 한계 ${F(c, r.limit!)}에 닿은 값이 ${s.bad.length}개 있습니다: ${lines(s.bad)}. 화면 밖으로 잘렸는지 확인하세요.`, { rows: s.bad.map(d => d.row.id) }) : ok(`측정 한계 ${F(c, r.limit!)}에 닿은 값이 없습니다.`);
        }
        case 'coverage': {
          const lo = Number(evaluate(r.min!, ref)), hi = Number(evaluate(r.max!, ref)); if (!(lo < hi)) return unk('기준 구간을 계산할 수 없습니다.');
          const all = distinct(), inn = all.filter(v => v >= lo && v <= hi), text = `${F(c, lo)}~${F(c, hi)} (${from})`;
          if (inn.length >= r.count!) return ok(`${text} 안에 서로 다른 측정점이 ${inn.length}개 있습니다.`);
          const pts = [...inn], add: number[] = [];
          while (add.length < r.count! - inn.length && add.length < 20) {
            const e = [lo, ...pts, hi].sort((a, b) => a - b); let g = 0, at = (lo + hi) / 2;
            for (let i = 1; i < e.length; i++) if (e[i] - e[i - 1] > g) { g = e[i] - e[i - 1]; at = (e[i] + e[i - 1]) / 2; }
            const n = nice(at), v = n >= lo && n <= hi && !pts.includes(n) ? n : at; pts.push(v); add.push(v);
          }
          return no(`${text} 안에 측정점이 ${inn.length}개뿐입니다. 최소 ${r.count}개가 필요합니다.`, { zone: [lo, hi], measure: add.sort((a, b) => a - b).map(v => ({ x: v, times: 1, label: F(c, v) })) });
        }
        case 'both_sides': {
          const m = Number(evaluate(r.center!, ref)), all = distinct(), L = all.filter(v => v < m).length, R = all.filter(v => v > m).length;
          if (L >= r.minEach! && R >= r.minEach!) return ok(`${F(c, m)} (${from})의 아래쪽 ${L}개, 위쪽 ${R}개를 쟀습니다.`);
          const side = L < r.minEach! ? (R < r.minEach! ? '양쪽' : '아래쪽') : '위쪽', w = Number(x.analysis ? (x.analysis.candidates.max - x.analysis.candidates.min) * 0.08 : m * 0.1);
          const ms: Finding['measure'] = [];
          if (L < r.minEach!) ms.push({ x: nice(m - w), times: 1, label: F(c, nice(m - w)) });
          if (R < r.minEach!) ms.push({ x: nice(m + w), times: 1, label: F(c, nice(m + w)) });
          return no(`${F(c, m)} (${from})의 ${side} 측정점이 부족합니다. 한쪽에 최소 ${r.minEach}개가 필요한데 아래쪽 ${L}개, 위쪽 ${R}개입니다.`, { measure: ms });
        }
        case 'spacing': {
          const lo = Number(evaluate(r.min!, ref)), hi = Number(evaluate(r.max!, ref)), all = distinct().filter(v => v >= lo && v <= hi);
          if (r.maxGap) { // 등간격 계획: lo에서 hi까지 maxGap 간격으로 빠진 점을 찾는다.
            // 범위 밖은 계획에 넣지 않고, 계획보다 촘촘히 잰 곳은 정확히 그 값이 아니어도 된다.
            const gap = r.maxGap, n = Math.floor((hi - lo) / gap + 1e-6), near = (v: number) => { const a = all.filter(q => q <= v).at(-1), b = all.find(q => q >= v); return a !== undefined && b !== undefined && b - a <= gap * 1.001; }, plan = Array.from({ length: n + 1 }, (_, i) => Number((lo + i * r.maxGap!).toPrecision(10))), miss = plan.filter(v => !all.some(q => Math.abs(q - v) <= gap * 0.3) && !near(v));
            const say = `${F(c, lo)}~${F(c, hi)}, ${F(c, r.maxGap)} 간격 ${plan.length}점`;
            return miss.length ? no(`계획(${say}) 가운데 ${miss.length}점이 없습니다: ${miss.slice(0, 6).map(v => F(c, v)).join(', ')}${miss.length > 6 ? ' 등' : ''}`, { zone: [miss[0], miss.at(-1)! > miss[0] ? miss.at(-1)! : miss[0] + r.maxGap], measure: miss.slice(0, 40).map(v => ({ x: v, times: 1, label: F(c, v) })) }) : ok(`계획(${say})을 모두 쟀습니다.`);
          }
          if (all.length < 2) return unk('간격을 볼 만큼 측정점이 없습니다.');
          let g = 0, i0 = 1; for (let i = 1; i < all.length; i++) { const q = all[i] / all[i - 1]; if (q > g) { g = q; i0 = i; } }
          if (g <= r.maxRatio!) return ok(`이웃한 측정점의 간격이 모두 ${r.maxRatio}배 이하입니다.`);
          const at = nice(Math.sqrt(all[i0] * all[i0 - 1]));
          return no(`${F(c, all[i0 - 1])}와 ${F(c, all[i0])} 사이가 ${g.toFixed(2)}배로 넓습니다. 기준은 ${r.maxRatio}배입니다.`, { zone: [all[i0 - 1], all[i0]], measure: [{ x: at, times: 1, label: F(c, at) }] });
        }
        case 'estimable': {
          if (!fit) return unk('추정 계산을 하지 못했습니다.');
          if (!fit.ok) return { ...base, status: r.severity === 'missing' ? 'missing' : 'unknown', detail: fit.reason ?? '추정할 수 없습니다.' };
          if (fit.atBound?.length) return unk(`추정값이 허용 범위의 끝에 걸렸습니다 (${fit.atBound.join(', ')}). 데이터나 모델이 맞는지 확인하세요.`);
          const t = x.analysis!.targets.map(q => ({ q, ...fit.targets[q.id] })), rel = (q: { value: number; se: number }) => q.se / Math.abs(q.value);
          const say = t.map(q => `${q.q.label} ${fmt(q.value, q.q.unit ?? '', 4)} (상대 표준오차 ${(rel(q) * 100).toFixed(1)}%, 기준 ${(q.q.relSE * 100).toFixed(1)}%)`).join(', ');
          return t.every(q => rel(q) <= q.q.relSE) ? ok(say) : no(`아직 기준보다 불확실합니다. ${say}`);
        }
      }
    } catch (e) { return unk((e as Error).message); }
    return unk('지원하지 않는 규칙입니다.');
  };
  const kept = ds.filter(d => !excluded[d.row.id]), restored = ds.filter(d => !excluded[d.row.id] || fixable.has(d.row.id));
  const findings = rules.map((r): Finding => {
    const f = judge(r, kept);
    if (!fixable.size || !['repeats', 'coverage', 'both_sides', 'spacing'].includes(r.type) || f.status === 'ok' || judge(r, restored).status !== 'ok') return f;
    return { ...f, status: 'unknown', detail: '오류 가능성이 있는 줄을 빼면 모자랍니다. 그 줄을 먼저 바로잡으면 채워집니다.', measure: [], zone: undefined };
  });
  const order: Status[] = ['missing', 'error', 'check', 'unknown', 'ok'];
  const goals = x.objectives.map(g => {
    const f = findings.filter(q => q.goal === g.id);
    return { id: g.id, text: g.text, status: f.length ? order.find(s => f.some(q => q.status === s))! : ('unknown' as Status) };
  });
  return { findings, goals, excluded, basis: useFit ? 'fit' : 'nominal' };
}
/** 부족한 필수 측정의 조건 목록. 추천이 이 조건을 먼저 채우게 한다. */
export const mustX = (r: Report, cond: string, rules: Rule[]) => [...new Set(r.findings.filter(f => f.status === 'missing' && (f.type === 'required' || rules.some(q => q.id === f.rule && (q.column === cond || q.by?.[0] === cond)))).flatMap(f => f.measure).flatMap(m => (m.x === null ? [] : [m.x])))];
export const designNote = (d: DesignResult) => (d.basis === 'fit' ? '지금 데이터로 추정한 값을 바탕으로 계산했습니다.' : '데이터에서 추정한 값이 아직 불안정해 설계값을 바탕으로 계산했습니다. 몇 점을 더 잰 뒤 다시 확인하세요.');
