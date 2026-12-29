import { evaluate } from './expr';
import { derive, fmt } from './data';
import { analysesOf, axisOf, baseOf, chain, judgeAnalyses, short, type AnaState, type Chain } from './goals';
import type { DesignResult, Experiment, FitResult, Row, Rule } from './types';

/** 걸린 항목은 일곱 가지로 나눈다. 이론과 다르다는 이유만으로 오류로 부르지 않는다. note는 기록의 문제가 아니라 알아 둘 일이다: 나중에 계산해 넣을 값(computed)과 매뉴얼에 없는 추가 측정(optional). */
export type Status = 'ok' | 'missing' | 'format' | 'impossible' | 'error' | 'check' | 'normal' | 'unknown' | 'note';
export const STATUS_LABEL: Record<Status, string> = {
  missing: '데이터 누락', format: '단위·형식 오류', impossible: '불가능한 값', error: '측정 오류 가능성', check: '추가 확인 필요', unknown: '현재 정보로 판단 불가', normal: '정상적인 실험 오차', ok: '확보 완료', note: '참고',
};
export interface Finding {
  rule: string; type: string; label: string; status: Status; detail: string; goal: string; why?: string; source: string;
  rows: string[]; measure: { x: number | null; label: string; times: number }[]; zone?: [number, number]; column?: string;
}
export interface Report { findings: (Finding & Chain)[]; analyses: AnaState[]; goals: { id: string; text: string; status: Status }[]; excluded: Record<string, string>; basis: 'fit' | 'nominal' }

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
  for (const c of x.columns) if (c.physical) {
    const [lo, hi] = c.physical, bad = ds.filter(d => d.v[c.id] !== null && ((lo !== null && d.v[c.id]! < lo) || (hi !== null && d.v[c.id]! > hi)));
    bad.forEach(d => (excluded[d.row.id] = `${c.label}: 물리적으로 불가능한 값`)); out.set(`physical:${c.id}`, { bad, judged: ds.length, groups: 0 });
  }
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

  // 범위 오류나 이상값으로 뺀 줄. 그 줄을 바로잡거나 다시 재라고 이미 알리므로, 그 때문에 생긴 부족을 빠뜨린 측정으로 또 세지 않는다.
  const fixable = new Set(rules.filter(r => r.type === 'range' || r.type === 'outlier').flatMap(r => screened.get(r.id)?.bad.map(d => d.row.id) ?? []));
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
          // 다른 회차를 분석해야 나오는 값은 실험실에서 재는 값이 아니다. 비어 있어도 빠뜨린 측정으로 세지 않는다.
          const wait = r.columns!.filter(k => x.columns.find(q => q.id === k)?.computed && ds.some(d => d.v[k] === null && !d.row.bad?.[k])), must = r.columns!.filter(k => !wait.includes(k)), bad = ds.filter(d => r.columns!.some(k => d.v[k] === null && (must.includes(k) || d.row.bad?.[k])));
          if (!bad.length && wait.length) return { ...base, status: 'note', detail: `실험실에서 재는 값이 아니라 나중에 계산해 넣을 값입니다. ${wait.map(k => `${col(k)!.label}: ${x.columns.find(q => q.id === k)!.computed}`).join(' ')}` };
          if (!bad.length) return ok('필수 칸이 모두 채워져 있습니다.');
          const cx = x.columns.find(k => k.role === 'condition')?.id;
          // 글자가 들어 있는 칸은 재지 않은 것이 아니라 잘못 적은 것이다.
          const odd = bad.flatMap(d => r.columns!.filter(k => d.v[k] === null && d.row.bad?.[k]).map(k => `${lineOf(d)} ${col(k)!.label} "${d.row.bad![k]}"`));
          if (odd.length && bad.every(d => r.columns!.every(k => d.v[k] !== null || d.row.bad?.[k]))) return no(`숫자로 읽을 수 없는 칸이 있습니다: ${odd.slice(0, 5).join(', ')}`, { status: 'format', rows: bad.map(d => d.row.id) });
          return no(`꼭 필요한 값이 빠진 줄이 ${bad.length}개 있습니다: ${lines(bad)}.${odd.length ? ` 숫자로 읽을 수 없는 칸도 있습니다: ${odd.slice(0, 3).join(', ')}` : ''}`, {
            rows: bad.map(d => d.row.id),
            measure: bad.slice(0, 8).map(d => ({ x: cx ? d.v[cx] : null, times: 1, label: `${cx && d.v[cx] !== null ? F(cx, d.v[cx]!) + '의 ' : lineOf(d) + '의 '}${must.filter(k => d.v[k] === null).map(k => col(k)!.label).join(', ')}` })),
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
          // 0이 들어 있는 범위에는 작은 값을 나눈 것이 늘 들어가므로, 단위 실수인지 정말 그런 값인지 가릴 수 없다.
          const unsure = !!(hit || back) && Number(r.min) <= 0 && Number(r.max) >= 0, may = (s: string) => ` ${s} 수도 있고, 실제로 그런 값일 수도 있습니다. 단위를 먼저 확인하고, 단위가 맞으면 다시 재세요.`;
          const hint = unsure ? may(hit ? `${hit[0]} 단위 값을 ${(col(c) as any).unit}로 적었을` : `${back![0]} 단위로 잘못 불러왔을`) : hit ? ` ${hit[0]} 단위 값을 ${(col(c) as any).unit}로 적었을 가능성이 있습니다.` : back ? ` ${back[0]} 단위로 잘못 불러왔을 가능성이 있습니다.` : ' 실제로 그 조건에서 쟀는지 확인하세요.';
          return no(`계획한 범위를 벗어난 값이 ${s.bad.length}개 있습니다: ${lines(s.bad)}.${hint}`, { rows: s.bad.map(d => d.row.id), ...((hit || back) && !unsure && { status: 'format' as Status }) });
        }
        case 'outlier': {
          const s = screened.get(r.id)!;
          if (!s.judged) return unk('같은 조건을 3번 이상 잰 데이터가 없어 이상값을 가려낼 수 없습니다.');
          if (!s.bad.length) return { ...ok(''), status: 'normal', detail: `반복 측정이 중앙값의 ±${r.threshold! * 100}% 안에서 흩어져 있습니다. 실험에서 늘 생기는 정도의 차이입니다.${s.judged < s.groups ? ` 반복이 3회 미만인 조건 ${s.groups - s.judged}개는 판단하지 못했습니다.` : ''}` };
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
          const lo = Number(evaluate(r.min!, ref)), hi = Number(evaluate(r.max!, ref)); if (!(lo <= hi)) return unk('기준 구간을 계산할 수 없습니다.');
          // 식에 드는 선택 칸이 모든 줄에서 비어 값을 하나도 계산하지 못했으면, 계산값의 구간이 아니라 적을 칸을 알려 준다.
          const parts = x.derived?.some(q => q.id === c) ? baseOf(x, c!).flatMap(k => x.columns.filter(q => q.id === k)) : [], gaps = ds.map(d => parts.filter(k => d.v[k.id] === null)), few = gaps.reduce((a, b) => (b.length < a.length ? b : a), parts);
          if (few.length && ds.every(d => d.v[c!] === null) && gaps.every(g => g.length) && few.every(k => !k.required && !k.computed)) {
            const names = few.map(k => k.label).join(', '); return no(`${col(c)!.label} 계산에 필요한 칸이 비어 있습니다. 한 줄에 함께 적으세요: ${names}.`, { measure: [{ x: null, times: r.count!, label: `${names} (한 줄에 함께)` }] });
          }
          // min과 max가 같으면 그 한 점을 쟀는지 본다. 식으로 계산한 열은 끝자리가 조금 다를 수 있다.
          const e0 = 1e-9 * Math.max(1, Math.abs(lo), Math.abs(hi)), one = lo === hi, all = distinct(), inn = all.filter(v => v >= lo - e0 && v <= hi + e0), tag = one && !col(c)?.unit ? r.label : F(c, lo), text = one ? (tag === r.label ? '이 조건' : `${F(c, lo)} (${from})`) : `${F(c, lo)}~${F(c, hi)} (${from})`;
          if (one) return inn.length ? ok(`${text}에서 쟀습니다.`) : no(`${text}에서 잰 값이 없습니다.`, { zone: [lo, hi], measure: [{ x: lo, times: 1, label: tag }] });
          if (inn.length >= r.count!) return ok(`${text} 안에 서로 다른 측정점이 ${inn.length}개 있습니다.`);
          // 직접 정할 수 없는 계산값(온도 상승, 진행도)은 넓은 구간의 한가운데를 권해도 할 일이 되지 않는다. 숫자 대신 규칙의 이름과 이유로 알린다.
          if (lo > 0 && hi >= 10 * lo && x.derived?.some(q => q.id === c)) return no(`${col(c)!.unit ? `${text} 안에` : '이 조건에 드는'} 측정점이 ${inn.length}개뿐입니다. 최소 ${r.count}개가 필요합니다.`, { zone: [lo, hi], measure: [{ x: null, times: r.count! - inn.length, label: r.label }] });
          // 0에서 시작하는 구간에서 한 점이면 된다는 것은 시작값이나 대조점이라는 뜻이다. 가운데가 아니라 0을 권한다.
          if (lo === 0 && r.count === 1) return no(`${text} 안에 측정점이 0개뿐입니다. 최소 1개가 필요합니다.`, { zone: [lo, hi], measure: [{ x: 0, times: 1, label: F(c, 0) }] });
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
          if (fit.atBound?.length) return unk(`추정값이 허용 범위의 끝에 걸렸습니다 (${fit.atBound.map(id => x.analysis!.parameters.find(q => q.id === id)?.label ?? id).join(', ')}). 단위나 자릿수가 다르게 적혔을 때도 이렇게 됩니다. ${[x.analysis!.y, x.analysis!.x].map(id => `${col(id)?.label ?? id}${col(id)?.unit ? `(${col(id)!.unit})` : ''}`).join(', ')}의 단위를 먼저 확인하세요.`);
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
    const f0 = judge(r, kept), f: Finding = r.optional && !['ok', 'unknown'].includes(f0.status) ? { ...f0, status: 'note', detail: `매뉴얼에 없는 추가 측정입니다. 하지 않아도 됩니다. ${f0.detail}` } : f0;
    if (!fixable.size || !['repeats', 'coverage', 'both_sides', 'spacing'].includes(r.type) || f.status === 'ok' || judge(r, restored).status !== 'ok') return f;
    return { ...f, status: 'unknown', detail: '오류 가능성이 있는 줄을 빼면 모자랍니다. 그 줄을 먼저 바로잡으면 채워집니다.', measure: [], zone: undefined };
  });
  // 물리로 정해지는 범위. 규칙을 적지 않아도 열에 physical이 있으면 본다.
  for (const c of x.columns) { const s = screened.get(`physical:${c.id}`); if (s?.bad.length) findings.unshift({ rule: `physical:${c.id}`, type: 'physical', label: `${c.label}의 불가능한 값`, status: 'impossible', goal: rules.find(r => r.columns?.includes(c.id) || r.column === c.id)?.goal ?? x.objectives[0].id, source: '열에 적힌 물리 범위', column: c.id, rows: s.bad.map(d => d.row.id), measure: [],
    detail: `${lines(s.bad)}의 값 ${s.bad.slice(0, 3).map(d => F(c.id, d.v[c.id]!)).join(', ')}은(는) 있을 수 없습니다. ${c.physical![0] !== null ? `${F(c.id, c.physical![0]!)}보다 작을 수 없습니다.` : ''}${c.physical![1] !== null ? ` ${F(c.id, c.physical![1]!)}보다 클 수 없습니다.` : ''}`.trim() }); }
  // 모델에 맞춘 곡선과의 차이. 설계값이 아니라 데이터에 맞춘 곡선과 견주므로 이론값과 다르다는 이유로 걸리지 않는다.
  const a = x.analysis;
  if (a && fit?.ok && pre.points.length >= a.parameters.length + 3 && fit.curve.length > 1 && rows.length) {
    const trend = new Map((fit.trend ?? []).map(q => [q.x, q.y])), at = (v: number) => { const t = trend.get(v); if (t !== undefined) return t; const c = fit.curve; let i = c.findIndex(q => q.x >= v); if (i <= 0) i = 1; const p = c[i - 1], q = c[i]; return p.y + ((q.y - p.y) * (v - p.x)) / (q.x - p.x || 1); };
    const use = ds.filter(d => !excluded[d.row.id] && d.v[a.x] !== null && d.v[a.y] !== null).map(d => { const y = at(d.v[a.x]!); return { d, k: Math.abs(d.v[a.y]! - y) / Math.max(Math.hypot((a.relNoise ?? 0) * y, a.absNoise ?? 0), 1e-12) }; }), mid = [...use.map(q => q.k)].sort((p, q) => p - q), rough = Math.max(1, 1.4826 * ((mid[Math.floor((mid.length - 1) / 2)] + mid[Math.ceil((mid.length - 1) / 2)]) / 2)), far = use.filter(q => q.k > 5 * rough), base = { rule: 'residual', type: 'residual', label: '모델 곡선과의 차이', goal: a.targets.find(t => t.goal)?.goal ?? x.objectives[0].id, source: '패키지에 적힌 측정 잡음 (relNoise, absNoise)', measure: [] as Finding['measure'], column: a.y };
    // 자료 전체가 거칠면 적어 둔 잡음이 작은 것일 수 있다. 자료 스스로의 흩어짐(중앙값)과 견줘 유난히 벗어난 줄만 짚는다.
    const wide = rough > 2 ? `자료가 패키지에 적힌 잡음보다 약 ${rough.toFixed(1)}배 넓게 흩어져 있습니다. 잡음 가정이 작은지, 측정이 거친지는 이 데이터만으로 알 수 없습니다.` : '';
    findings.push(!far.length && fit.atBound?.length ? { ...base, status: 'unknown', rows: [], detail: '추정값이 허용 범위의 끝에 걸려, 맞춘 곡선과의 차이로는 측정이 괜찮은지 판단할 수 없습니다.' } : !far.length && wide ? { ...base, status: 'unknown', rows: [], detail: `${wide} 유난히 벗어난 줄은 없습니다.` } : !far.length ? { ...base, status: 'normal', rows: [], detail: `모든 점이 데이터에 맞춘 곡선에서 예상 잡음의 ${Math.max(1, Math.ceil(Math.max(...use.map(q => q.k))))}배 안에 있습니다.` }
      : far.length > use.length * 0.25 ? { ...base, status: 'unknown', rows: [], detail: `${wide ? `${wide} 그 흩어짐` : '예상 잡음'}의 5배 넘게 벗어난 점이 ${use.length}개 가운데 ${far.length}개입니다. 측정이 잘못됐는지, 모델에 넣지 않은 효과인지 이 데이터만으로는 알 수 없습니다.` }
      : { ...base, status: 'check', rows: far.map(q => q.d.row.id), detail: `곡선에서 ${wide ? '이 자료의 흩어짐' : '예상 잡음'}의 5배 넘게 벗어난 점이 있습니다: ${lines(far.map(q => q.d))}. 이것만으로 오류라고 할 수는 없습니다.${wide && ` ${wide}`}`, measure: !x.columns.some(c => c.id === a.x) ? [] : [...new Set(far.map(q => q.d.v[a.x]!))].map(v => ({ x: v, times: 1, label: F(a.x, v) })) });
  }
  const order: Status[] = ['missing', 'impossible', 'error', 'format', 'check', 'unknown', 'note', 'normal', 'ok'];
  const goals = x.objectives.map(g => {
    const f = findings.filter(q => q.goal === g.id);
    return { id: g.id, text: g.text, status: f.length ? order.find(s => f.some(q => q.status === s))! : ('unknown' as Status) };
  });
  const analyses = judgeAnalyses(x, analysesOf(x, rules), rows, excluded, fit);
  const linked = chain(x, rules, analyses, findings, rows); return { findings: linked, analyses: short(rules, analyses, linked), goals, excluded, basis: useFit ? 'fit' : 'nominal' };
}
/** 추천이 먼저 채울 조건. must는 빠진 필수 측정, next는 확인이 필요한 조건이다. 횟수만큼 되풀이해 넣는다. */
export function mustX(x: Experiment, r: Report, cond: string, rules: Rule[]) {
  const on = (f: Finding) => axisOf(x, f, rules) === cond, of = (l: Report['findings']) => { const m = new Map<number, number>(); l.filter(on).flatMap(f => f.measure).forEach(q => q.x !== null && m.set(q.x, Math.max(m.get(q.x) ?? 0, q.times))); return m; };
  const now = r.findings.filter(f => f.when === 'now'), a = of(now.filter(f => f.status === 'missing')), b = of(now.filter(f => f.status !== 'missing')), flat = (m: Map<number, number>) => [...m].flatMap(([x, n]) => Array<number>(Math.min(n, 10)).fill(x));
  return { must: flat(a).slice(0, 60), next: flat(new Map([...b].filter(([x]) => !a.has(x)))).slice(0, 60) };
}
export const designNote = (d: DesignResult) => (d.basis === 'fit' ? '지금 데이터로 추정한 값을 바탕으로 계산했습니다.' : '데이터에서 추정한 값이 아직 불안정해, 설계값이 맞다고 보고 계산했습니다. 몇 점을 더 잰 뒤 다시 확인하세요.');
