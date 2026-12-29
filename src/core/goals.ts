import { compile, evaluate } from './expr';
import { derive, fmt } from './data';
import type { DesignResult, Experiment, FitResult, Need, Row, Rule } from './types';
import type { Finding, Status } from './exit';

export interface Ana extends Need { estimate?: boolean }
export interface AnaState extends Ana { state: 'yes' | 'partial' | 'no'; rowsOk: number; total: number; text: string }
export interface Fix { kind: 'fix' | 'recover' | 'measure' | 'look'; text: string }
/** 지금: 실험실에 있을 때만 할 수 있는 일. 나중: 기록이나 영상만 있으면 되는 일. */
export interface Chain { affects: { id: string; label: string }[]; fixes: Fix[]; when: 'now' | 'later'; rank: number }

const idsIn = (e: string) => { try { return compile(e).ids; } catch { return []; } };
/** 더 잴 조건의 숫자가 어느 열의 값인지. 열이 다르면 숫자가 같아도 다른 측정이다. */
export const axisOf = (x: Experiment, f: Pick<Finding, 'type' | 'rule'>, rules: Rule[]): string | undefined => { const r = rules.find(q => q.id === f.rule); return f.type === 'required' ? x.columns.find(c => c.role === 'condition')?.id : f.type === 'repeats' || f.type === 'outlier' ? r?.by?.[0] : f.type === 'residual' ? x.analysis?.x : r?.column; };
/** 계산값이 결국 어떤 기록 칸에서 나오는지 따라간다. */
export function baseOf(x: Experiment, id: string, seen = new Set<string>()): string[] {
  if (x.columns.some(c => c.id === id)) return [id];
  const d = x.derived?.find(q => q.id === id); if (!d || seen.has(id)) return [];
  seen.add(id); 
  return [...new Set(idsIn(d.expr).flatMap(i => baseOf(x, i, seen)))];
}
/** 이 값이 빈 까닭이 나중에 계산해 넣을 칸(computed)뿐이면 그 칸들을, 아니면 빈 배열을 돌려준다. */
export function waiting(x: Experiment, ids: string[], vs: Record<string, number | null>[]): string[] {
  const l = [...new Set(ids.flatMap(i => baseOf(x, i)))].filter(c => x.columns.some(q => q.id === c) && vs.every(v => v[c] === null)); return l.every(c => x.columns.find(q => q.id === c)!.computed) ? l : [];
}
/** 패키지가 분석 목록을 적지 않았으면, 필요한 칸이 같은 계산값끼리 묶어 목록을 만든다. */
export function analysesOf(x: Experiment, rules: Rule[]): Ana[] {
  const out: Ana[] = [...(x.analyses ?? [])], only = [...new Set(rules.map(r => r.goal))], goal = only.length === 1 ? only[0] : undefined;
  if (!x.analyses?.length) {
    const g = new Map<string, { needs: string[]; labels: string[] }>(), of = new Map<string, string>(), measured = new Set(x.columns.filter(c => c.role === 'measured').map(c => c.id));
    for (const d of x.derived ?? []) { const needs = baseOf(x, d.id).sort(); if (!needs.some(n => measured.has(n))) continue; const k = needs.join('|'); of.set(d.id, k); (g.get(k) ?? g.set(k, { needs, labels: [] }).get(k)!).labels.push(d.label); }
    // 다른 분석의 중간 계산으로만 쓰이는 묶음은 뺀다. 남는 것이 없으면 그대로 둔다.
    const end = new Set(of.values()), used = new Map<string, boolean>();
    for (const [id, k] of of) { const inner = (x.derived ?? []).some(d => of.has(d.id) && of.get(d.id) !== k && idsIn(d.expr).includes(id)); used.set(k, (used.get(k) ?? true) && inner); }
    for (const [k, v] of used) if (v) end.delete(k);
    [...g].filter(([k]) => !end.size || end.has(k)).map(([, q]) => q).forEach((q, i) => out.push({ id: `auto${i}`, needs: q.needs, goal, label: q.labels.length > 2 ? `${q.labels[0]}, ${q.labels[1]} 외 ${q.labels.length - 2}개 계산` : `${q.labels.join(', ')} 계산` }));
  }
  const a = x.analysis;
  if (a) out.push({ id: 'estimate', estimate: true, label: `${a.targets.map(t => t.label.replace(/ ?추정$/, '')).join(', ')} 추정`, goal: a.targets.find(t => t.goal)?.goal ?? goal, needs: [...new Set([...baseOf(x, a.x), ...baseOf(x, a.y)])], conditions: { column: a.x, count: a.parameters.length } });
  return out;
}
const labelOf = (x: Experiment, id: string) => x.columns.find(c => c.id === id)?.label ?? x.derived?.find(d => d.id === id)?.label ?? id;

/** 지금 데이터로 할 수 있는 분석과 할 수 없는 분석. */
export function judgeAnalyses(x: Experiment, list: Ana[], rows: Row[], excluded: Record<string, string>, fit: FitResult | null): AnaState[] {
  const ds = rows.map(row => ({ row, v: derive(x, row) }));
  return list.map(a => {
    const full = ds.filter(d => a.needs.every(n => d.v[n] !== null)), good = full.filter(d => !excluded[d.row.id]), out = full.length - good.length;
    const done = (state: AnaState['state'], text: string): AnaState => ({ ...a, state, text, rowsOk: good.length, total: rows.length });
    if (!rows.length) return done('no', '아직 측정값이 없습니다.');
    const gone = a.needs.filter(n => ds.every(d => d.v[n] === null)), some = a.needs.filter(n => !gone.includes(n) && ds.some(d => d.v[n] === null)), name = (l: string[]) => l.map(n => labelOf(x, n)).join(', ');
    const wait = gone.length ? waiting(x, gone, ds.map(d => d.v)) : []; if (wait.length) return done('no', `나중에 ${name(wait)} 값을 계산해 넣으면 할 수 있습니다.`);
    if (gone.length) return done('no', `${name(gone)} 값이 한 줄도 없습니다.`);
    if (!good.length) return done('no', out ? '쓸 수 있는 줄이 모두 점검에서 걸렸습니다.' : `필요한 값이 한 줄에 모두 있는 곳이 없습니다. 빈칸: ${name(some)}`);
    const need = a.rows ?? 1; if (good.length < need) return done('no', `${need}줄이 필요한데 ${good.length}줄뿐입니다.`);
    if (a.conditions) { const n = new Set(good.map(d => d.v[a.conditions!.column]).filter(v => v !== null)).size; if (n < a.conditions.count) return done('no', `서로 다른 ${labelOf(x, a.conditions.column)} 조건이 ${a.conditions.count}개 필요한데 ${n}개뿐입니다.`); }
    if (a.estimate) {
      if (!fit) return done('no', '추정 계산을 하지 못했습니다.'); if (!fit.ok) return done('no', fit.reason ?? '추정할 수 없습니다.');
      if (fit.atBound?.length) return done('partial', '값은 나오지만 허용 범위의 끝에 걸려 믿기 어렵습니다.');
      const far = x.analysis!.targets.filter(t => !(fit.targets[t.id].se / Math.abs(fit.targets[t.id].value) <= t.relSE));
      if (far.length) return done('partial', `값은 나오지만 목표 정밀도에 못 미칩니다: ${far.map(t => t.label).join(', ')}`);
    }
    // 빈칸이 없는데도 계산 열이 비는 줄은 이 분석이 쓰지 않는 조건의 줄이다(예: 표준만 쓰는 검량선에서 블랭크). 모자란 것으로 세지 않는다.
    const cols = [...new Set(a.needs.flatMap(n => [...baseOf(x, n)]))].filter(c => x.columns.some(q => q.id === c)), use = ds.filter(d => a.needs.every(n => d.v[n] !== null) || cols.some(c => d.v[c] === null)), enough = !!(a.conditions || a.rows) && !out;
    if (good.length < use.length && !enough) return done('partial', `${use.length}줄 가운데 ${good.length}줄에서 됩니다.${out ? ` 점검에서 걸린 ${out}줄은 뺐습니다.` : ''}`);
    return done('yes', good.length === rows.length ? `${rows.length}줄 모두에서 됩니다.` : `이 분석에 쓰는 ${good.length}줄이 갖춰졌습니다.`);
  });
}

/** 규칙이 직접 가리킨(affects) 필수 측정이 빠졌으면, 계산은 되더라도 결론을 내기에는 모자란 분석으로 둔다. */
export function short(rules: Rule[], anas: AnaState[], findings: Finding[]): AnaState[] {
  return anas.map(a => { const miss = a.state === 'yes' || a.state === 'partial' ? findings.filter(f => f.status === 'missing' && rules.find(r => r.id === f.rule)?.affects?.includes(a.id)) : []; return miss.length ? { ...a, state: 'partial', text: `계산은 되지만 빠진 측정이 있어 결론을 내기에 모자랍니다: ${miss.map(f => f.label).join(', ')}` } : a; });
}

/** 걸린 항목마다 영향을 받는 분석, 해결 방법, 먼저 할 순서를 붙인다. */
export function chain(x: Experiment, rules: Rule[], anas: AnaState[], findings: Finding[], rows: Row[]): (Finding & Chain)[] {
  const vs = new Map(rows.map(r => [r.id, derive(x, r)])), at = new Map(rows.map((r, i) => [r.id, i + 1]));
  const out = findings.map(f => {
    const r = rules.find(q => q.id === f.rule), blank = f.type === 'required' ? (r?.columns ?? []).filter(c => !x.columns.find(q => q.id === c)?.computed && f.rows.some(id => vs.get(id)?.[c] === null)) : [];
    const cols = f.type === 'required' ? (blank.length ? blank : r?.columns ?? []) : [r?.column, ...(r?.by ?? []), ...(r?.columns ?? []), ...(f.column ? [f.column] : [])].filter((c): c is string => !!c), base = new Set(cols.flatMap(c => [c, ...baseOf(x, c)]));
    const est = anas.filter(a => a.estimate), byX = ['coverage', 'both_sides', 'spacing', 'estimable'].includes(f.type), affects = (r?.affects ? anas.filter(a => r.affects!.includes(a.id)) : byX && est.length ? est : anas.filter(a => a.needs.some(n => base.has(n)))).map(a => ({ id: a.id, label: a.label }));
    const fixes: Fix[] = []; let when: Chain['when'] = 'later';
    const todo = f.measure.length ? f.measure.slice(0, 6).map(m => `${m.label}${m.times > 1 ? ` ${m.times}회` : ''}`).join(', ') + (f.measure.length > 6 ? ` 외 ${f.measure.length - 6}개` : '') : '';
    if (!['ok', 'normal', 'unknown', 'note'].includes(f.status)) {
      if (f.status === 'format') fixes.push({ kind: 'fix', text: '적은 값의 단위나 형식만 바로잡으면 됩니다. 다시 재지 않아도 됩니다.' });
      else if (f.type === 'required') {
        for (const c of blank) {
          const col = x.columns.find(q => q.id === c), q = col?.recover, hit = q?.expr ? f.rows.flatMap(id => { const v = vs.get(id)!; if (v[c] !== null) return []; try { const n = evaluate(q.expr!, Object.fromEntries(Object.entries(v).filter(([, k]) => k !== null))); return typeof n === 'number' && Number.isFinite(n) ? [`${at.get(id)}번째 줄 ${fmt(n, col!.unit ?? '')}`] : []; } catch { return []; } }) : [];
          if (q) fixes.push({ kind: 'recover', text: `${col!.label}: ${q.text}${hit.length ? ` 계산해 보면 ${hit.slice(0, 4).join(', ')}입니다. 맞는지 확인하고 적으세요.` : ''}` });
        }
        const rest = blank.filter(c => !x.columns.find(q => q.id === c)?.recover);
        if (!rows.length) fixes.push({ kind: 'measure', text: '절차대로 측정하고 기록하세요.' });
        else if (rest.length) fixes.push({ kind: 'look', text: `${rest.map(c => labelOf(x, c)).join(', ')}: 찍어 둔 영상이나 장비에 남은 기록이 있으면 거기서 읽으세요.` }, { kind: 'measure', text: `기록이 없으면 다시 재야 합니다: ${todo}` });
        if (rest.length || !rows.length) when = 'now';
      } else if (f.measure.length && !['outlier', 'residual'].includes(f.type)) { fixes.push({ kind: 'measure', text: `지금 있는 데이터로는 메울 수 없습니다. 더 잴 것: ${todo}` }); when = 'now'; }
      else if (f.type === 'estimable') { fixes.push({ kind: 'measure', text: '아래 추천 측정을 더하면 불확도가 줄어듭니다.' }); when = 'now'; }
      else {
        fixes.push({ kind: 'look', text: '옮겨 적은 값과 단위, 그때의 조건을 먼저 확인하세요.' }); when = 'now';
        fixes.push({ kind: 'measure', text: todo ? `맞게 적었다면 같은 조건에서 한 번 더 재서 견주세요: ${todo}` : '맞게 적었다면 같은 조건에서 한 번 더 재서 견주세요. 원래 값은 지우지 마세요.' });
      }
    }
    const stop = affects.filter(a => anas.find(q => q.id === a.id)?.state === 'no').length, w: Record<Status, number> = { missing: 40, impossible: 35, error: 30, format: 20, check: 10, unknown: 0, note: -20, normal: -50, ok: -60 };
    return { ...f, affects, fixes, when, rank: w[f.status] + (when === 'now' ? 30 : 0) + Math.min(9, stop * 3 + affects.length) };
  });
  return out.sort((a, b) => b.rank - a.rank);
}

export interface Step { x: number | null; col?: string; label: string; times: number; basis: 'rule' | 'math' | 'both'; why: string; improves: string[]; minutes: number }
/** 남은 횟수 안에서 할 추가 측정의 순서. 규칙이 요구한 것과 계산으로 고른 것을 구분한다. 계산이 있으면 규칙이 요구한 조건끼리의 순서도 계산이 정한다. */
export function plan(x: Experiment, rules: Rule[], list: (Finding & Chain)[], design: DesignResult | null, budget: number, per: number): { steps: Step[]; left: Step[] } {
  const inCol = (col: string | undefined, label: string) => { const d = x.derived?.find(q => q.id === col); return d && !label.startsWith(d.label) ? `${d.label} ${label}` : label; }; // 계산값은 이름이 없으면 무엇을 맞추라는 말인지 알 수 없다.
  const named = (f: Finding, col: string | undefined, label: string) => (label === f.label ? label : inCol(col, label));
  const all: Step[] = [], cx = x.analysis?.x, U = x.columns.find(c => c.id === cx)?.unit ?? x.derived?.find(c => c.id === cx)?.unit ?? '', est = x.analysis ? analysesOf(x, []).find(a => a.estimate)!.label : '';
  for (const s of design?.suggestions ?? []) all.push({ x: s.x, col: cx, label: inCol(cx, fmt(s.x, U)), times: s.repeats, basis: s.must ? 'both' : 'math', why: s.reason, improves: [est], minutes: 0 });
  const rule: Step[] = [], urgent = new Set<Step>(); // 계산이 다루지 못하는 열에서 빠진 필수 측정은 계산으로만 고른 것보다 먼저 한다.
  for (const f of list.filter(q => q.when === 'now')) for (const m of f.measure) {
    const col = axisOf(x, f, rules), o = m.x === null ? undefined : [...all, ...rule].find(q => q.x === m.x && q.col === col), why = `${f.label}: ${f.status === 'missing' ? '꼭 필요한 측정이 빠졌습니다.' : '확인이 필요합니다.'}`, improves = f.affects.map(a => a.label);
    if (!o) { const q: Step = { x: m.x, col, label: m.x === null ? m.label : named(f, col, m.label), times: m.times, basis: 'rule', why, improves, minutes: 0 }; rule.push(q); if (f.status === 'missing') urgent.add(q); continue; }
    if (o.basis === 'math') o.basis = 'both'; o.improves = [...new Set([...o.improves, ...improves])]; if (!o.why.includes(why)) o.why = `${why} ${o.why}`; if (named(f, col, m.label).length > o.label.length) o.label = named(f, col, m.label); if (o.basis === 'rule') o.times = Math.max(o.times, m.times);
  }
  const steps: Step[] = [], left: Step[] = []; let n = budget;
  for (const s of [...all.filter(q => q.basis === 'both'), ...urgent, ...all.filter(q => q.basis === 'math'), ...rule.filter(q => !urgent.has(q))]) { const k = Math.min(s.times, n); if (k > 0) steps.push({ ...s, times: k, minutes: k * per }); if (s.times > k) left.push({ ...s, times: s.times - k, minutes: (s.times - k) * per }); n -= k; }
  return { steps, left };
}
