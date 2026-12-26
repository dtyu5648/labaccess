import { useEffect, useMemo, useRef, useState } from 'react';
import { csv, download, fmt, derive } from '../core/data';
import { designNote, mustX, exitCheck, screen, STATUS_LABEL, type Report, type Status } from '../core/exit';
import type { DesignResult, FitResult } from '../core/types';
import { Chart } from './Chart';
import { asked, colOf, dataOf, KIND, KindTabs, seriesOf, type Kind } from './DataStage';
import type { StageProps } from './Lab';

const ICON: Record<Status, string> = { ok: '✓', missing: '＋', error: '!', check: '?', unknown: '–' };
export const Badge = ({ s }: { s: Status }) => <span className={`badge ${s}`}><i aria-hidden="true">{ICON[s]}</i>{STATUS_LABEL[s]}</span>;

export function CheckStage({ pkg, session, update, box, run, x, rules }: StageProps) {
  const first = (['measured', 'test', 'virtual'] as Kind[]).find(k => dataOf(session, run, k).rows.length) ?? 'measured';
  const [kind, setKind] = useState<Kind>(() => asked() ?? first), d = dataOf(session, run, kind);
  const [min, setMin] = useState(15), [per, setPer] = useState(2), [cap, setCap] = useState(6);
  const [res, setRes] = useState<{ report: Report; fit: FitResult | null; design: DesignResult | null } | null>(null), [err, setErr] = useState('');
  const budget = Math.max(0, Math.min(30, cap, Math.floor(min / Math.max(0.1, per))));
  const shown = useRef(run); useEffect(() => { if (shown.current !== run) { shown.current = run; setKind(first); } }, [run]);
  useEffect(() => {
    let on = true; setErr('');
    (async () => {
      const pre = screen(x, rules, d.rows); let fit: FitResult | null = null, design: DesignResult | null = null, nominal: Record<string, number> = {};
      if (x.analysis) {
        nominal = await box.call('nominal', { analysis: x.analysis, run }); fit = pre.points.length ? await box.call('fit', { analysis: x.analysis, points: pre.points, run }, 8000) : null;
        const must = mustX(exitCheck(x, rules, d.rows, fit, nominal, pre), x.analysis.x, rules);
        if (budget > 0) design = await box.call('design', { analysis: x.analysis, points: pre.points, budget, fitted: fit, run, must }, 8000);
      }
      if (on) setRes({ report: exitCheck(x, rules, d.rows, fit, nominal, pre), fit, design });
    })().catch(e => { if (on && !box.dead) { setErr((e as Error).message); setRes({ report: exitCheck(x, rules, d.rows, null, {}), fit: null, design: null }); } });
    return () => { on = false; };
  }, [box, x, rules, d.rows, budget, run]);
  const last = session.checks.filter(c => c.run === run && c.kind === kind).at(-1);
  if (!res) return <p className="empty">확인하는 중입니다.</p>;
  const { report: r, fit, design } = res, X = colOf(x, x.plot.x), Y = colOf(x, x.plot.y), T = x.analysis?.targets ?? [], cx = x.columns.find(c => c.role === 'condition')!;
  const counts = Object.fromEntries((Object.keys(STATUS_LABEL) as Status[]).map(s => [s, r.findings.filter(f => f.status === s).length])) as Record<Status, number>;
  const bad = r.findings.filter(f => f.status !== 'ok'), good = r.findings.filter(f => f.status === 'ok');
  const need = r.findings.filter(f => f.status === 'missing').length, head = !d.rows.length ? '아직 확인할 데이터가 없습니다' : need ? '이대로 나가면 실험 목적을 이루기 어렵습니다' : counts.error || counts.check ? '나가기 전에 확인할 것이 있습니다' : counts.unknown ? '일부 항목은 판단하지 못했습니다' : '정해 둔 점검 항목을 모두 통과했습니다';
  const save = () => update(s => ({ ...s, checks: [...s.checks, { at: Date.now(), run, kind, n: d.rows.length, targets: fit?.ok ? fit.targets : {}, counts }] }));
  const addTodo = () => { const t = new Map<number, number>(); r.findings.filter(f => f.status !== 'ok' && f.type !== 'required').flatMap(f => f.measure).forEach(m => m.x !== null && t.set(m.x, Math.max(t.get(m.x) ?? 0, m.times))); design?.suggestions.forEach(q => t.set(q.x, Math.max(t.get(q.x) ?? 0, q.repeats))); update(s => ({ ...s, todo: { ...s.todo, [run]: [...t].map(([x, times]) => ({ x, times })).sort((a, b) => a.x - b.x) } })); location.hash = `#/lab/${pkg.manifest.id}/in`; };
  return (
    <div className="stage two">
      <section>
        <div className="bar"><KindTabs session={session} run={run} kind={kind} set={setKind} /></div>
        {kind !== 'measured' && <p className="note warn">{KIND[kind]}로 확인한 결과입니다. 실제 실험의 완결성을 뜻하지 않습니다.</p>}
        <div className={`verdict ${need ? 'missing' : counts.error || counts.check || counts.unknown || !d.rows.length ? 'check' : 'ok'}`} role="status"><h2>{head}</h2><p>{(Object.keys(counts) as Status[]).filter(s => counts[s]).map(s => `${STATUS_LABEL[s]} ${counts[s]}`).join(' · ')}</p></div>
        {err && <p className="note warn" role="alert">추정 계산을 하지 못했습니다: {err}</p>}
        <ul className="goals">{r.goals.map(g => <li key={g.id}><Badge s={g.status} /><span>{g.text}</span></li>)}</ul>
        <div className="findings">{bad.map(f => <article key={f.rule}><header><Badge s={f.status} /><h3>{f.label}</h3></header><p>{f.detail}</p>
          {f.measure.length > 0 && <p className="do"><b>더 잴 것</b> {f.measure.map(m => `${m.label}${m.times > 1 ? ` ${m.times}회` : ''}`).join(', ')}</p>}
          <p className="why">{f.why} <small>근거: {f.source}</small></p></article>)}
          {good.length > 0 && <details open={!bad.length}><summary>확보 완료 {good.length}개 항목</summary>{good.map(f => <p key={f.rule}><b>{f.label}</b> {f.detail}</p>)}</details>}</div>
        <p className="note">이 점검은 정해 둔 규칙만 봅니다. 모두 통과해도 실험이 정확하다는 뜻은 아닙니다. 장비 교정이나 연결 상태는 확인하지 못합니다.</p>
      </section>
      <section>
        <h2>측정점과 부족한 구간</h2>
        <Chart series={[seriesOf(x, d, r.excluded)]} lines={fit?.ok && x.plot.x === x.analysis?.x && x.plot.y === x.analysis?.y ? [{ points: fit.curve, label: '데이터에 맞춘 곡선', kind: 'fit' }] : []} zones={r.findings.filter(f => f.status !== 'ok' && f.zone).map(f => f.zone!)} marks={x.plot.x === x.analysis?.x ? design?.suggestions.map(s => ({ x: s.x, label: '' })) ?? [] : []} log={x.plot.xScale === 'log'} xLabel={X.label} yLabel={Y.label} xUnit={X.unit} yUnit={Y.unit} alt="측정점, 추정 곡선, 부족한 구간과 추천 측정점. 같은 내용이 글과 표에 있습니다." />
        {x.analysis ? <div className="design"><h2>남은 시간에 무엇을 더 잴까</h2>
          <div className="budget"><label>남은 시간 <input type="number" min="0" max="600" value={min} onChange={e => setMin(Math.max(0, Number(e.target.value)))} /> 분</label><label>한 번 재는 시간 <input type="number" min="0.1" max="60" step="0.5" value={per} onChange={e => setPer(Math.max(0.1, Number(e.target.value)))} /> 분</label><label>최대 <input type="number" min="0" max="30" value={cap} onChange={e => setCap(Math.max(0, Math.min(30, Number(e.target.value))))} /> 회</label></div>
          {design && design.suggestions.length > 0 ? <>
            <table className="sug"><thead><tr><th className="nw">순서</th><th className="nw">{cx.label}</th><th className="nw">횟수</th><th>이유</th></tr></thead><tbody>{design.suggestions.map((s, i) => <tr key={i}><td>{i + 1}</td><td className="nw"><b>{fmt(s.x, X.unit ?? '')}</b></td><td className="nw">{s.repeats}회</td><td>{s.reason}</td></tr>)}</tbody></table>
            <table className="ba"><caption>예상 불확도 (상대 표준오차)</caption><thead><tr><th></th><th>지금</th><th>{budget}번 더 재면</th><th>목표</th></tr></thead><tbody>{T.map(t => <tr key={t.id}><th>{t.label}</th><td>{(design.before[t.id] * 100).toFixed(1)}%</td><td>{(design.after[t.id] * 100).toFixed(1)}%</td><td>{(t.relSE * 100).toFixed(1)}%</td></tr>)}</tbody></table>
            <p className="note">{designNote(design)} 모델과 잡음 가정이 맞을 때의 예상값이며 보장이 아닙니다. {design.note}</p></> : <p className="note">남은 시간이나 횟수가 0이라 추천이 없습니다.</p>}</div>
          : <p className="note">이 실험에는 추정용 모델이 없어 규칙에 따른 안내만 제공합니다.</p>}
        <div className="btns"><button className="btn primary" onClick={addTodo}>추천 측정을 기록표로 보내기</button><button className="btn" disabled={!d.rows.length} onClick={save}>이 결과 저장</button>
          <button className="btn" onClick={() => download(`${pkg.manifest.id}-${run}-exit-check.csv`, csv([['data_kind', 'rule', 'status', 'detail', 'measure', 'goal', 'source'], ...r.findings.map(f => [KIND[kind], f.label, STATUS_LABEL[f.status], f.detail, f.measure.map(m => `${m.label} x${m.times}`).join('; '), f.goal, f.source])]))}>점검 결과 CSV</button></div>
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
        {e.length > 0 && <table className="ba"><caption>이론값과의 차이 ({e.length}점)</caption><tbody><tr><th>RMSE</th><td>{fmt(rms(e), Y.unit ?? '')}</td></tr><tr><th>최댓값 대비 RMSE</th><td>{((rms(e) / peak) * 100).toFixed(2)}%</td></tr><tr><th>평균 차이 (실험 − 이론)</th><td>{fmt(mean, Y.unit ?? '')}</td></tr></tbody></table>}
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
