import { useEffect, useMemo, useRef, useState } from 'react';
import { csv, download, fmt, derive, josa } from '../core/data';
import { designNote, mustX, exitCheck, screen, STATUS_LABEL, type Report, type Status } from '../core/exit';
import { diff, headline, next, sigOf, type Diff } from '../core/compare';
import { plan, waiting } from '../core/goals';
import type { DesignResult, Experiment, FitResult, Row, Rule } from '../core/types';
import { Chart } from './Chart';
import { asked, colOf, dataOf, KIND, KindTabs, seriesOf, type Kind } from './DataStage';
import type { StageProps } from './Lab';

const ICON: Record<Status, string> = { ok: '✓', missing: '＋', format: '✎', impossible: '✕', error: '!', check: '?', unknown: '–', normal: '≈', note: 'i' };
const BASIS = { rule: '규칙', math: '계산', both: '규칙+계산' }, CAN = { yes: ['✓', '할 수 있음'], partial: ['△', '일부만'], no: ['✕', '할 수 없음'] } as const;
export const Badge = ({ s }: { s: Status }) => <span className={`badge ${s}`}><i aria-hidden="true">{ICON[s]}</i>{STATUS_LABEL[s]}</span>;

// 규칙의 이름은 "빈칸 없음"처럼 통과했을 때의 말일 수 있다. 걸렸을 때는 무엇이 모자란지를 제목으로 쓴다.
function titleOf(x: Experiment, rules: Rule[], rows: Row[], f: Report['findings'][number]) {
  if (f.type === 'required') { const q = rules.find(k => k.id === f.rule)?.columns ?? [], hit = q.filter(c => !x.columns.find(k => k.id === c)?.computed && rows.some(w => f.rows.includes(w.id) && derive(x, w)[c] === null)); return `${f.status === 'format' ? '숫자로 읽을 수 없는 값' : '빠진 값'}: ${(hit.length ? hit : q).map(c => colOf(x, c).label).join(', ')}`; }
  return f.status === 'missing' ? `모자란 측정: ${f.label}` : f.label;
}
/** 규칙이 보는 열이 그래프의 가로축과 같은 값인가. 조건만 거른 계산값(550 mL 자료의 시각)은 단위와 값이 가로축과 같으므로 그려도 된다. */
const onAxis = (x: Experiment, c: string | undefined, rows: Row[]) => {
  if (!c || c === x.plot.x) return !!c; if ((colOf(x, c).unit ?? '') !== (colOf(x, x.plot.x).unit ?? '')) return false;
  const l = rows.map(w => derive(x, w)).filter(v => v[c] !== null && v[x.plot.x] !== null); return l.some(v => v[c] !== 0) && l.every(v => Math.abs(v[c]! - v[x.plot.x]!) < 1e-9);
};
/** 학생이 할 일이 있는 항목. 문제없음, 판단 불가, 참고는 뺀다. */
const todoOf = (r: Report) => r.findings.filter(f => !['ok', 'normal', 'unknown', 'note'].includes(f.status));
/** 고치기 전과 후. 달라진 것만 짧게 보여 준다. */
function Compare({ d }: { d: Diff }) {
  const word = (s: keyof typeof CAN) => <span className={`st ${s}`}><i aria-hidden="true">{CAN[s][0]}</i> {CAN[s][1]}</span>, moved = [...d.up, ...d.down];
  return <section className={`cmp${d.down.length ? ' worse' : ''}`} aria-label="지난 점검과 비교"><h2>고치기 전과 후 <small>{d.from}줄 → {d.to}줄</small></h2><p className="big">{headline(d)}</p>
    {moved.length > 0 && <table><thead><tr><th>분석</th><th>전</th><th>지금</th></tr></thead><tbody>{moved.map(q => <tr key={q.label}><th scope="row">{q.label}</th><td>{word(q.from)}</td><td>{word(q.to)}</td></tr>)}</tbody></table>}
    {d.solved.length > 0 && <p><b>해결한 것 {d.solved.length}개</b> {d.solved.slice(0, 4).join(' / ')}{d.solved.length > 4 && ` 외 ${d.solved.length - 4}개`}</p>}
    {d.added.length > 0 && <p><b>새로 생긴 것 {d.added.length}개</b> {d.added.slice(0, 4).join(' / ')}{d.added.length > 4 && ` 외 ${d.added.length - 4}개`}</p>}
    {d.left > 0 && <p className="note">아직 남은 것 {d.left}개는 아래에 있습니다.</p>}</section>;
}

export function CheckStage({ pkg, session, update, box, run, x, rules }: StageProps) {
  const first = (['measured', 'test', 'virtual'] as Kind[]).find(k => dataOf(session, run, k).rows.length) ?? 'measured';
  const [kind, setKind] = useState<Kind>(() => asked() ?? first), d = dataOf(session, run, kind);
  const [min, setMin] = useState(15), [per, setPer] = useState(2), [cap, setCap] = useState(6);
  const [res, setRes] = useState<{ report: Report; fit: FitResult | null; design: DesignResult | null; rows: unknown; ok: boolean } | null>(null), [err, setErr] = useState('');
  const budget = Math.max(0, Math.min(30, cap, Math.floor(min / Math.max(0.1, per))));
  const shown = useRef(run); useEffect(() => { if (shown.current !== run) { shown.current = run; setKind(first); } }, [run]);
  useEffect(() => {
    let on = true; setErr('');
    (async () => {
      const pre = screen(x, rules, d.rows); let fit: FitResult | null = null, design: DesignResult | null = null, nominal: Record<string, number> = {};
      if (x.analysis) {
        nominal = await box.call('nominal', { analysis: x.analysis, run }); fit = pre.points.length ? await box.call('fit', { analysis: x.analysis, points: pre.points, run }, 8000) : null;
        const first = mustX(x, exitCheck(x, rules, d.rows, fit, nominal, pre), x.analysis.x, rules);
        if (budget > 0 && !(!pre.points.length && waiting(x, [x.analysis.x, x.analysis.y], pre.ds.map(q => q.v)).length)) design = await box.call('design', { analysis: x.analysis, points: pre.points, budget, fitted: fit, run, ...first }, 8000);
      }
      if (on) setRes({ report: exitCheck(x, rules, d.rows, fit, nominal, pre), fit, design, rows: d.rows, ok: true });
    })().catch(e => { if (on && !box.dead) { setErr((e as Error).message); setRes({ report: exitCheck(x, rules, d.rows, null, {}), fit: null, design: null, rows: d.rows, ok: false }); } });
    return () => { on = false; };
  }, [box, x, rules, d.rows, budget, run]);
  // 고친 뒤 다시 보면 지난 결과와 비교한다. 계산이 끝난 결과만, 지금 보는 기록의 것일 때만 남긴다.
  const slot = `${run}|${kind}`;
  useEffect(() => {
    if (!res?.ok || res.rows !== d.rows) return; const todo = todoOf(res.report).map(f => ({ rule: f.rule, title: titleOf(x, rules, d.rows, f) }));
    const s = next(session.seen?.[slot], { sig: sigOf(d.rows), version: pkg.manifest.version, at: Date.now(), n: d.rows.length, analyses: res.report.analyses.map(({ id, label, state }) => ({ id, label, state })), todo });
    if (s !== session.seen?.[slot]) update(q => { const seen = { ...q.seen }; if (s) seen[slot] = s; else delete seen[slot]; return { ...q, seen }; });
  }, [res, d.rows, slot]);
  const last = session.checks.filter(c => c.run === run && c.kind === kind).at(-1);
  if (!res) return <p className="empty">확인하는 중입니다.</p>;
  const { report: r, fit, design } = res, X = colOf(x, x.plot.x), Y = colOf(x, x.plot.y), T = x.analysis?.targets ?? [], cx = x.columns.find(c => c.role === 'condition')!;
  const counts = Object.fromEntries((Object.keys(STATUS_LABEL) as Status[]).map(s => [s, r.findings.filter(f => f.status === s).length])) as Record<Status, number>;
  const good = r.findings.filter(f => f.status === 'ok' || f.status === 'normal'), hazy = r.findings.filter(f => f.status === 'unknown'), notes = r.findings.filter(f => f.status === 'note'), bad = r.findings.filter(f => !good.includes(f) && !hazy.includes(f) && !notes.includes(f)), now = bad.filter(f => f.when === 'now'), later = bad.filter(f => f.when === 'later');
  const wrong = counts.error + counts.check + counts.format + counts.impossible, can = (s: 'yes' | 'partial' | 'no') => r.analyses.filter(a => a.state === s).length;
  // 실제로 막힌 분석만 "못 하게 되는 분석"이라고 부른다. 위의 분석 목록과 어긋나지 않게 한다.
  const stopped = (f: Report['findings'][number]) => f.affects.filter(a => r.analyses.find(q => q.id === a.id)?.state === 'no'), touched = (f: Report['findings'][number]) => f.affects.filter(a => !stopped(f).includes(a)), names = (l: { label: string }[]) => l.map(a => a.label).join(' / ');
  const was = session.seen?.[slot], cmp = was && res.rows === d.rows && was.now.sig === sigOf(d.rows) ? diff(was) : null;
  const need = counts.missing, head = !d.rows.length ? '아직 확인할 데이터가 없습니다' : now.some(f => f.status === 'missing') ? '이대로 나가면 실험 목적을 이루기 어렵습니다' : bad.length ? '나가기 전에 확인할 것이 있습니다' : counts.unknown ? '일부 항목은 판단하지 못했습니다' : '정해 둔 점검 항목을 모두 통과했습니다';
  const { steps, left } = plan(x, rules, d.rows.length ? r.findings : [], design, budget, per), spent = steps.reduce((s, q) => s + q.minutes, 0);
  const card = (f: Report['findings'][0], i: number) => <article key={f.rule}><header><b className="n">{i}</b><Badge s={f.status} /><h3>{titleOf(x, rules, d.rows, f)}</h3></header>
    <dl className="chain"><dt>해결 방법</dt><dd className="fix">{f.fixes.length > 1 ? <ol>{f.fixes.map((q, k) => <li key={k}>{q.text}</li>)}</ol> : f.fixes[0]?.text}</dd>
      <dt>무엇이</dt><dd>{f.detail}{!f.affects.length && f.why && <small> {f.why}</small>}</dd>
      {stopped(f).length > 0 && <><dt>못 하게 되는 분석</dt><dd>{names(stopped(f))}{f.why && <small> {f.why}</small>}</dd></>}
      {touched(f).length > 0 && <><dt>영향을 받는 분석</dt><dd>{names(touched(f))}{!stopped(f).length && f.why && <small> {f.why}</small>}</dd></>}</dl>
    <details className="why"><summary>실험 목적과 근거</summary><p>실험 목적: {x.objectives.find(g => g.id === f.goal)?.text ?? f.goal}</p><p>근거: {f.source}</p></details></article>;
  // 막힌 분석은 펼쳐 두고, 되는 분석이 많으면 접는다. 고칠 것이 없으면 되는 분석이 곧 결과이므로 펼친다.
  const fold = can('yes') >= 3, open = r.analyses.filter(a => a.state !== 'yes' || !fold), canList = (l: Report['analyses']) => <ul className="can">{l.map(a => <li key={a.id} className={a.state}><b><i aria-hidden="true">{CAN[a.state][0]}</i> {CAN[a.state][1]}</b><span>{a.label}<small>{a.text}</small></span></li>)}</ul>;
  const save = () => update(s => ({ ...s, checks: [...s.checks, { at: Date.now(), run, kind, n: d.rows.length, targets: fit?.ok ? fit.targets : {}, counts }] }));
  const addTodo = () => { const t = new Map<number, number>(); steps.forEach(q => q.x !== null && q.col === cx.id && t.set(q.x, (t.get(q.x) ?? 0) + q.times)); update(s => ({ ...s, todo: { ...s.todo, [run]: [...t].map(([x, times]) => ({ x, times })).sort((a, b) => a.x - b.x) } })); location.hash = `#/lab/${pkg.manifest.id}/in`; };
  return (
    <div className="stage two">
      <section>
        <div className="bar"><KindTabs session={session} run={run} kind={kind} set={setKind} /></div>
        {kind !== 'measured' && <p className="note warn">{josa(KIND[kind], '으로', '로')} 확인한 결과입니다. 실제 실험의 완결성을 뜻하지 않습니다.</p>}
        <div className={`verdict ${need ? 'missing' : wrong || counts.unknown || !d.rows.length ? 'check' : 'ok'}`} role="status"><h2>{head}</h2><p>{(Object.keys(counts) as Status[]).filter(s => counts[s]).map(s => `${STATUS_LABEL[s]} ${counts[s]}`).join(' · ')}</p></div>
        {err && <p className="note warn" role="alert">추정 계산을 하지 못했습니다: {err}</p>}
        {cmp && <Compare d={cmp} />}
        {now.length > 0 && <><h2>나가기 전에 할 일</h2><div className="findings">{now.map((f, i) => card(f, i + 1))}</div></>}
        {later.length > 0 && <><h2>기록만 고치면 되는 일</h2><div className="findings">{later.map((f, i) => card(f, now.length + i + 1))}</div></>}
        {d.rows.length > 0 && r.analyses.length > 0 && <><h2>지금 데이터로 할 수 있는 분석 <small>할 수 있음 {can('yes')} · 일부만 {can('partial')} · 할 수 없음 {can('no')}</small></h2>
          {open.length > 0 && canList(open)}{fold && <details className="hazy" open={!bad.length}><summary>할 수 있는 분석 {can('yes')}개 보기</summary>{canList(r.analyses.filter(a => a.state === 'yes'))}</details>}</>}
        {notes.length > 0 && <><h2>문제는 아니지만 알아 둘 것</h2><div className="findings">{notes.map(f => <article key={f.rule}><header><Badge s={f.status} /><h3>{f.label}</h3></header><p>{f.detail}</p>{f.why && <p className="why">{f.why}</p>}</article>)}</div></>}
        {hazy.length > 0 && <details className="hazy" open={!bad.length}><summary>지금 데이터로 판단할 수 없는 항목 {hazy.length}개</summary>{hazy.map(f => <p key={f.rule}><b>{f.label}</b> {f.detail}</p>)}</details>}
        {good.length > 0 && <details className="hazy" open={!bad.length}><summary>문제없는 항목 {good.length}개</summary>{good.map(f => <p key={f.rule}><Badge s={f.status} /> <b>{f.label}</b> {f.detail}</p>)}</details>}
        <details className="hazy"><summary>실험 목적별 상태</summary><ul className="goals">{r.goals.map(g => <li key={g.id}><Badge s={g.status} /><span>{g.text}</span></li>)}</ul></details>
        <p className="note">이 점검은 정해 둔 규칙만 봅니다. 모두 통과해도 실험이 정확하다는 뜻은 아닙니다. 장비 교정이나 연결 상태는 확인하지 못합니다.</p>
      </section>
      <section>
        <h2>측정점과 부족한 구간</h2>
        <Chart series={[seriesOf(x, d, r.excluded)]} lines={fit?.ok && x.plot.x === x.analysis?.x && x.plot.y === x.analysis?.y ? [{ points: fit.curve, label: '데이터에 맞춘 곡선', kind: 'fit' }] : []} zones={bad.filter(f => f.zone && onAxis(x, rules.find(q => q.id === f.rule)?.column, d.rows)).map(f => f.zone!)} marks={x.plot.x === x.analysis?.x ? design?.suggestions.map(s => ({ x: s.x, label: '' })) ?? [] : []} log={x.plot.xScale === 'log'} xLabel={X.label} yLabel={Y.label} xUnit={X.unit} yUnit={Y.unit} alt="측정점, 추정 곡선, 부족한 구간과 추천 측정점. 같은 내용이 글과 표에 있습니다." />
        <div className="design"><h2>남은 시간에 무엇을 더 잴까</h2>
          <div className="budget"><label>남은 시간 <input type="number" min="0" max="600" value={min} onChange={e => setMin(Math.max(0, Number(e.target.value)))} /> 분</label><label>한 번 재는 시간 <input type="number" min="0.1" max="60" step="0.5" value={per} onChange={e => setPer(Math.max(0.1, Number(e.target.value)))} /> 분</label><label>최대 <input type="number" min="0" max="30" value={cap} onChange={e => setCap(Math.max(0, Math.min(30, Number(e.target.value))))} /> 회</label></div>
          {steps.length > 0 ? <><div className="table-wrap"><table className="sug"><thead><tr><th className="nw">순서</th><th className="nw">{cx.label}</th><th className="nw">횟수</th><th className="nw">근거</th><th>이유와 나아지는 분석</th></tr></thead><tbody>{steps.map((s, i) => <tr key={i}><td>{i + 1}</td><td><b>{s.label}</b></td><td className="nw">{s.times}회<small> {fmt(s.minutes, '', 3)}분</small></td><td className="nw"><span className={`basis ${s.basis}`}>{BASIS[s.basis]}</span></td><td>{s.why}{s.improves.length > 0 && <small> 나아지는 분석: {s.improves.join(' / ')}</small>}</td></tr>)}</tbody></table></div>
            <p className="note">모두 {steps.reduce((s, q) => s + q.times, 0)}회, 약 {fmt(spent, '', 3)}분입니다.{left.length > 0 && ` 시간이 모자라 뺀 측정: ${left.slice(0, 5).map(s => `${s.label} ${s.times}회`).join(', ')}${left.length > 5 ? ` 외 ${left.length - 5}개` : ''}`}</p></>
            : <p className="note">{budget ? '규칙이 요구하는 추가 측정이 없습니다.' : '남은 시간이나 횟수가 0이라 추천이 없습니다.'}</p>}
          {x.analysis && design && !design.own && <><table className="ba"><caption>예상 불확도 (상대 표준오차)</caption><thead><tr><th></th><th>지금</th><th>추천대로 {budget}회</th>{design.even && <th>고른 간격 {budget}회</th>}<th>목표</th></tr></thead><tbody>{T.map(t => <tr key={t.id}><th>{t.label}</th><td>{(design.before[t.id] * 100).toFixed(1)}%</td><td>{(design.after[t.id] * 100).toFixed(1)}%</td>{design.even && <td>{(design.even[t.id] * 100).toFixed(1)}%</td>}<td>{(t.relSE * 100).toFixed(1)}%</td></tr>)}</tbody></table>
            <p className="note">{design.needed === 0 ? design.basis === 'fit' ? '불확도만 보면 지금 데이터로 이미 목표에 닿았습니다.' : '설계값이 맞다면 지금 횟수로도 목표에 닿습니다.' : design.needed ? `목표에 닿으려면 약 ${design.needed}회가 더 필요할 것으로 계산됩니다.` : '60회를 더 재도 목표에 닿지 못할 것으로 계산됩니다. 측정 방법이나 목표를 다시 생각해 보세요.'} {designNote(design)} 모델과 잡음 가정이 맞을 때의 예상값이며 보장이 아닙니다.</p></>}
          {design?.own && <p className="note">이 추천은 패키지에 든 방법으로 계산했습니다. {design.note}</p>}
          <p className="note"><b>규칙</b>은 매뉴얼 절차에서 나온 기준이고, <b>계산</b>은 불확도가 가장 많이 줄어드는 조건을 수식으로 고른 것입니다.{!x.analysis && ' 이 세부 실험에는 계산할 모델이 없어 규칙에 따른 추천만 있습니다. 그래서 예상 효과를 숫자로 보여 주지 않습니다.'}</p></div>
        <div className="btns"><button className="btn primary" disabled={!steps.some(q => q.x !== null && q.col === cx.id)} onClick={addTodo}>추천 측정을 기록표로 보내기</button><button className="btn" disabled={!d.rows.length} onClick={save}>이 결과 저장</button>
          <button className="btn" onClick={() => download(`${pkg.manifest.id}-${run}-exit-check.csv`, csv([['data_kind', 'priority', 'rule', 'status', 'detail', 'blocked_analyses', 'affected_analyses', 'how_to_fix', 'measure', 'goal', 'source'], ...r.findings.map((f, i) => [KIND[kind], i + 1, bad.includes(f) ? titleOf(x, rules, d.rows, f) : f.label, STATUS_LABEL[f.status], f.detail, names(stopped(f)), names(touched(f)), f.fixes.map(q => q.text).join(' '), f.measure.map(m => `${m.label} x${m.times}`).join('; '), f.goal, f.source])]))}>점검 결과 CSV</button></div>
        {last && fit?.ok && <table className="ba"><caption>저장한 점검과 비교</caption><thead><tr><th></th><th>저장 당시 ({last.n}줄)</th><th>지금 ({d.rows.length}줄)</th></tr></thead><tbody>{T.map(t => { const a = last.targets[t.id], b = fit.targets[t.id], s = (q?: { value: number; se: number }) => (q ? `${fmt(q.value, t.unit ?? '')} ± ${fmt(q.se, t.unit ?? '', 2)}` : '추정 불가'); return <tr key={t.id}><th>{t.label}</th><td>{s(a)}</td><td>{s(b)}</td></tr>; })}</tbody></table>}
      </section>
    </div>
  );
}

export function PostStage({ pkg, session, box, run, x, rules }: StageProps) {
  const [kind, setKind] = useState<Kind>(() => (['measured', 'test', 'virtual'] as Kind[]).find(k => dataOf(session, run, k).rows.length) ?? 'measured'), d = dataOf(session, run, kind);
  const [p, setP] = useState<Record<string, number>>({}), [theory, setTheory] = useState<{ x: number; y: number }[]>([]), [at, setAt] = useState<number[]>([]), [fit, setFit] = useState<FitResult | null>(null), [err, setErr] = useState('');
  const a = x.analysis, pre = useMemo(() => screen(x, rules, d.rows), [x, rules, d.rows]);
  const params = useMemo(() => Object.fromEntries((a?.parameters ?? []).map(q => [q.id, p[q.id] ?? q.init])), [a, p]);
  useEffect(() => { setP({}); }, [run]);
  useEffect(() => { if (!a) return; let on = true; (async () => { const c = await box.call('curve', { analysis: a, params, run }), v = await box.call('predictAt', { xs: pre.points.map(q => q.x), params, run }); if (on) { setTheory(c); setAt(v); setErr(''); } })().catch(e => on && !box.dead && setErr((e as Error).message)); return () => { on = false; }; }, [box, a, params, pre, run]);
  useEffect(() => { if (!a || !pre.points.length) { setFit(null); return; } let on = true; box.call('fit', { analysis: a, points: pre.points, run }, 8000).then(f => on && setFit(f)).catch(e => on && !box.dead && setErr((e as Error).message)); return () => { on = false; }; }, [box, a, pre, run]);
  const X = colOf(x, x.plot.x), Y = colOf(x, x.plot.y), same = a && x.plot.x === a.x && x.plot.y === a.y;
  const e = pre.points.map((q, i) => q.y - at[i]).filter(Number.isFinite), rms = (v: number[]) => Math.sqrt(v.reduce((s, q) => s + q * q, 0) / v.length), mean = e.reduce((s, q) => s + q, 0) / e.length, peak = Math.max(...pre.points.map(q => Math.abs(q.y)));
  if (!a) return <div className="stage"><p className="note">이 실험에는 비교할 이론 모델이 없습니다.</p><Chart series={[seriesOf(x, d)]} xLabel={X.label} yLabel={Y.label} xUnit={X.unit} yUnit={Y.unit} alt="측정 데이터 그래프" />
    {d.rows.length > 0 && <><h2>계산한 값</h2><div className="table-wrap"><table className="data"><thead><tr><th>#</th>{[...x.columns.filter(c => c.role !== 'measured'), ...(x.derived ?? [])].map(c => <th key={c.id}>{c.label}{'unit' in c && c.unit && <small> ({c.unit})</small>}</th>)}</tr></thead>
      <tbody>{d.rows.map((r, i) => { const v = derive(x, r); return <tr key={r.id}><td>{i + 1}</td>{[...x.columns.filter(c => c.role !== 'measured'), ...(x.derived ?? [])].map(c => <td key={c.id}>{fmt(v[c.id])}</td>)}</tr>; })}</tbody></table></div></>}</div>;
  return (
    <div className="stage two">
      <section><div className="bar"><KindTabs session={session} run={run} kind={kind} set={setKind} /></div>
        {kind !== 'measured' && <p className="note warn">{KIND[kind]}입니다. 실측 결과로 해석하지 마세요.</p>}
        {err && <p className="note warn" role="alert">{err}</p>}
        <Chart height={400} series={[seriesOf(x, d, pre.excluded)]} lines={same ? [{ points: theory, label: '이론값', kind: 'theory' }, ...(fit?.ok ? [{ points: fit.curve, label: '데이터에 맞춘 곡선', kind: 'fit' as const }] : [])] : []} log={x.plot.xScale === 'log'} xLabel={X.label} yLabel={Y.label} xUnit={X.unit} yUnit={Y.unit} alt="측정값과 이론값을 겹친 그래프. 오차 수치는 아래 표에 있습니다." />
        {e.length > 0 && <table className="ba"><caption>설계값으로 계산한 이론값과의 차이 ({e.length}점)</caption><tbody><tr><th>RMSE</th><td>{fmt(rms(e), Y.unit ?? '')}</td></tr><tr><th>최댓값 대비 RMSE</th><td>{((rms(e) / peak) * 100).toFixed(2)}%</td></tr><tr><th>평균 차이 (실험 − 이론)</th><td>{fmt(mean, Y.unit ?? '')}</td></tr></tbody></table>}
        {e.length > 0 && <p className="dim">이론값은 이 실험에 적힌 설계값으로 계산했습니다. 실제로 쓴 장치의 치수나 질량이 설계값과 다르면 측정이 잘 됐어도 차이가 큽니다.</p>}
        <button className="btn" disabled={!e.length} onClick={() => download(`${pkg.manifest.id}-${run}-analysis.csv`, csv([['data_kind', X.id, Y.id, 'theory', 'difference', 'relative_difference_percent'], ...pre.points.map((q, i) => [KIND[kind], q.x, q.y, at[i], q.y - at[i], at[i] ? ((q.y - at[i]) / at[i]) * 100 : ''])]))}>분석 표 내려받기</button>
        {Object.keys(pre.excluded).length > 0 && <p className="note">점검에서 걸린 {Object.keys(pre.excluded).length}개 값은 계산에서만 뺐습니다. 데이터에는 그대로 있습니다. {d.rows.map((r, i) => (pre.excluded[r.id] ? `${i + 1}번째 줄` : '')).filter(Boolean).slice(0, 8).join(', ')}</p>}
      </section>
      <section><h2>조건을 바꿔 보기</h2><p className="note">이론 곡선의 값을 바꿔 측정값과 어떻게 달라지는지 살펴보세요. 측정 데이터는 바뀌지 않습니다.</p>
        {a.parameters.map(q => <div key={q.id} className="ctl"><div className="row"><span>{q.label}</span><strong>{fmt(params[q.id], q.unit ?? '')}</strong></div><input type="range" min="0" max="1000" aria-label={q.label} aria-valuetext={fmt(params[q.id], q.unit ?? '')} value={Math.round(((params[q.id] - q.min) / (q.max - q.min)) * 1000)} onChange={ev => setP({ ...p, [q.id]: q.min + ((q.max - q.min) * Number(ev.target.value)) / 1000 })} /></div>)}
        <button className="btn small" onClick={() => setP({})}>설계값으로 되돌리기</button>
        <h2>데이터에서 추정한 값</h2>{fit?.ok ? <table className="ba"><thead><tr><th></th><th>설계값</th><th>추정값 ± 표준오차</th></tr></thead><tbody>{a.parameters.map(q => <tr key={q.id}><th>{q.label}</th><td>{fmt(q.init, q.unit ?? '')}</td><td>{fmt(fit.params[q.id], q.unit ?? '')} ± {fmt(fit.se[q.id], q.unit ?? '', 2)}{fit.atBound?.includes(q.id) && ' (범위 끝)'}</td></tr>)}</tbody></table> : <p className="note">{fit?.reason ?? '데이터를 넣으면 추정합니다.'}</p>}
        <h2>스스로 답해 보기</h2><ul className="ask"><li>차이가 한쪽으로 치우쳐 있나요, 아니면 무작위로 흩어져 있나요?</li><li>차이가 큰 구간은 어디인가요? 그 구간에서만 달라지는 조건은 무엇인가요?</li><li>설계값과 추정값의 차이가 표준오차보다 큰가요? 크다면 아래 한계 중 무엇이 설명할 수 있을까요?</li></ul>
        <details open><summary>이 모델이 넣지 않은 것</summary><ul>{x.model.limits.map(l => <li key={l}>{l}</li>)}</ul></details>
      </section>
    </div>
  );
}
