import { useMemo, useRef, useState } from 'react';
import { strFromU8 } from 'fflate';
import { datasetCSV, derive, download, fmt, guessMapping, mapRows, parseCSV, toNumber, uid, type Mapping } from '../core/data';
import type { Session } from '../core/store';
import type { Dataset, Experiment, Pkg } from '../core/types';
import { Chart, type Series } from './Chart';
import type { Update } from './Lab';

export type Kind = Dataset['kind'];
export const KIND: Record<Kind, string> = { measured: '실측값', virtual: '가상 측정값', test: '시험용 가상 데이터' };
/** 저장 알림에서 넘어왔으면 그 데이터 종류를 한 번만 먼저 보여 준다. */
export const asked = (): Kind | null => { const k = sessionStorage.getItem('la-kind') as Kind | null; if (k) setTimeout(() => sessionStorage.removeItem('la-kind')); return k && k in KIND ? k : null; };
export const dataOf = (s: Session, run: string, k: Kind): Dataset => s.data[run]?.[k] ?? { kind: k, name: KIND[k], rows: [], log: [] };
export const putData = (s: Session, run: string, d: Dataset): Session => ({ ...s, data: { ...s.data, [run]: { ...s.data[run], [d.kind]: d } } });
export function KindTabs({ session, run, kind, set }: { session: Session; run: string; kind: Kind; set: (k: Kind) => void }) {
  return <div className="seg light" role="group" aria-label="데이터 종류">{(Object.keys(KIND) as Kind[]).map(k => <button key={k} aria-pressed={k === kind} onClick={() => set(k)}>{KIND[k]} <small>{dataOf(session, run, k).rows.length}</small></button>)}</div>;
}
export const seriesOf = (x: Experiment, d: Dataset, out: Record<string, string> = {}): Series => ({
  kind: d.kind, label: KIND[d.kind], points: d.rows.flatMap(r => { const v = derive(x, r), a = v[x.plot.x], b = v[x.plot.y]; return a !== null && b !== null ? [{ x: a, y: b, flag: !!out[r.id] }] : []; }),
});
export const colOf = (x: Experiment, id: string) => x.columns.find(c => c.id === id) ?? x.derived!.find(c => c.id === id)!;

export function DataStage({ pkg, session, update, run, x }: { pkg: Pkg; session: Session; update: Update; run: string; x: Experiment }) {
  const [kind, setKind] = useState<Kind>(() => asked() ?? 'measured'), d = dataOf(session, run, kind), file = useRef<HTMLInputElement>(null);
  const [imp, setImp] = useState<{ name: string; text: string; head: string[]; body: string[][]; map: Record<string, Mapping>; to: Kind } | null>(null), [msg, setMsg] = useState('');
  const save = (n: Dataset) => update(s => putData(s, run, n));
  const samples = useMemo(() => Object.keys(pkg.files).filter(f => /^assets\/.*\.csv$/i.test(f) && (!pkg.experiment.runs || f.includes(run))), [pkg, run]);
  const load = (name: string, text: string, to: Kind) => {
    if (text.length > 5e6) { setMsg('CSV가 5MB를 넘습니다.'); return; }
    const t = parseCSV(text); if (t.length < 2) { setMsg('머리글과 값이 있는 CSV가 필요합니다.'); return; }
    if (t.length > 5001) { setMsg('한 번에 5,000줄까지만 불러올 수 있습니다.'); return; }
    setMsg(''); setImp({ name, text, head: t[0], body: t.slice(1), map: guessMapping(t[0], x.columns), to });
  };
  const edit = (id: string, col: string, text: string) => { const v = toNumber(text), odd = v === null && text.trim() ? text.trim().slice(0, 40) : ''; save({ ...d, rows: d.rows.map(r => { if (r.id !== id || (r.values[col] === v && (r.bad?.[col] ?? '') === odd)) return r; const { [col]: _, ...bad } = r.bad ?? {}; if (odd) bad[col] = odd; return { ...r, values: { ...r.values, [col]: v }, bad: Object.keys(bad).length ? bad : undefined, edited: r.raw !== '직접 입력' || undefined }; }) }); };
  const addRow = (cond?: number) => {
    const c0 = x.columns.find(c => c.role === 'condition')!, t = x.columns.find(c => c.role === 'trial'), last = d.rows.at(-1);
    const c = cond ?? null, values = Object.fromEntries(x.columns.map(q => [q.id, q.id === c0.id ? c : q.role === 'condition' ? last?.values[q.id] ?? null : q === t && c !== null ? d.rows.filter(r => r.values[c0.id] === c).length + 1 : null]));
    save({ ...d, rows: [...d.rows, { id: uid(), values, raw: '직접 입력' }] });
  };
  const todo = session.todo[run] ?? [], c0 = x.columns.find(c => c.role === 'condition')!;
  const X = colOf(x, x.plot.x), Y = colOf(x, x.plot.y);
  return (
    <div className="stage two">
      <section>
        <div className="bar"><KindTabs session={session} run={run} kind={kind} set={k => { setKind(k); setMsg(''); }} />
          <div className="btns"><button className="btn" onClick={() => file.current!.click()}>CSV 불러오기</button><input ref={file} type="file" accept=".csv,.txt,text/csv" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) f.text().then(t => load(f.name, t, kind === 'virtual' ? 'measured' : kind)); }} />
            <button className="btn" disabled={!d.rows.length} onClick={() => download(`${pkg.manifest.id}-${run}-${kind}.csv`, datasetCSV(x, d))}>CSV 내려받기</button>
            {d.original && <button className="btn" onClick={() => download(`original-${d.name}`, d.original!)}>원본 파일</button>}</div></div>
        {kind === 'measured' && <p className="note">실험실에서 직접 잰 값만 넣으세요. 불러온 원본 줄은 고쳐도 따로 보존됩니다.</p>}
        {kind === 'virtual' && <p className="note">가상 실험에서 기록한 값입니다. 빈칸은 직접 읽거나 구한 값으로 채울 수 있습니다. 실측값과 섞이지 않습니다.</p>}
        {kind === 'test' && <p className="note warn">기능을 시험하려고 만든 가상 데이터입니다. 실제 실험 결과가 아닙니다. {samples.map(f => <button key={f} className="link" onClick={() => load(f.split('/').pop()!, strFromU8(pkg.files[f]), 'test')}>{f.split('/').pop()} 불러오기</button>)}</p>}
        {msg && <p className="note warn" role="alert">{msg}</p>}
        {todo.length > 0 && kind === 'measured' && <div className="todo"><b>Exit Check가 추천한 측정</b>{todo.map((t, i) => <button key={i} className="chip act" onClick={() => { addRow(t.x); update(s => ({ ...s, todo: { ...s.todo, [run]: s.todo[run].flatMap((q, k) => (k !== i ? [q] : q.times > 1 ? [{ ...q, times: q.times - 1 }] : [])) } })); }}>{fmt(t.x, c0.unit ?? '')} ×{t.times} 줄 추가</button>)}</div>}
        <div className="table-wrap"><table className="data"><thead><tr><th>#</th>{x.columns.map(c => <th key={c.id}>{c.label}{c.unit && <small> ({c.unit})</small>}</th>)}{(x.derived ?? []).map(c => <th key={c.id} className="calc">{c.label}<small> {c.unit && `(${c.unit}) `}계산</small></th>)}<th><span className="sr">줄 관리</span></th></tr></thead>
          <tbody>{d.rows.map((r, i) => { const v = derive(x, r); return <tr key={r.id}><td title={`원본: ${r.raw}`}>{i + 1}{r.edited && <em title={`원본: ${r.raw}`}> 수정됨</em>}</td>
            {x.columns.map(c => <td key={c.id} className={c.required && r.values[c.id] == null ? 'blank' : ''}>{kind === 'virtual' && c.record ? fmt(r.values[c.id]) : <input key={String(r.values[c.id] ?? r.bad?.[c.id])} defaultValue={r.values[c.id] ?? r.bad?.[c.id] ?? ''} aria-invalid={r.bad?.[c.id] ? true : undefined} title={r.bad?.[c.id] && '숫자로 읽을 수 없습니다'} inputMode="decimal" aria-label={`${i + 1}번째 줄 ${c.label}`} onBlur={e => edit(r.id, c.id, e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />}</td>)}
            {(x.derived ?? []).map(c => <td key={c.id} className="calc">{fmt(v[c.id])}</td>)}
            <td><button className="link" aria-label={`${i + 1}번째 줄 삭제`} onClick={() => save({ ...d, rows: d.rows.filter(q => q.id !== r.id), log: [...d.log, `${new Date().toISOString()} 줄 삭제: ${r.raw} ${JSON.stringify(r.values)}`] })}>삭제</button></td></tr>; })}</tbody></table>
          {!d.rows.length && <p className="empty">아직 값이 없습니다.</p>}</div>
        <div className="btns">{kind !== 'virtual' && <button className="btn" onClick={() => addRow()}>줄 추가</button>}{d.rows.length > 0 && <a className="btn primary" href={`#/lab/${pkg.manifest.id}/exit`}>Exit Check로 확인</a>}
          {d.rows.length > 0 && <button className="btn danger" onClick={() => confirm(`${KIND[kind]} ${d.rows.length}줄을 이 브라우저에서 모두 지울까요? 되돌릴 수 없습니다.`) && save({ kind, name: KIND[kind], rows: [], log: [] })}>모두 지우기</button>}</div>
        {d.log.length > 0 && <details className="note"><summary>삭제 기록 {d.log.length}건</summary><pre>{d.log.join('\n')}</pre></details>}
      </section>
      <section><h2>지금까지의 데이터</h2><Chart series={[seriesOf(x, d)]} log={x.plot.xScale === 'log'} xLabel={X.label} yLabel={Y.label} xUnit={X.unit} yUnit={Y.unit} alt={`${KIND[kind]} ${d.rows.length}줄의 ${X.label}–${Y.label} 그래프. 수치는 표에 있습니다.`} />
        <h2>실험 절차</h2><ol className="proc">{x.procedure.map((p, i) => <li key={p.id}>{p.text}{p.source !== x.procedure[i - 1]?.source && <small>{p.source}</small>}</li>)}</ol></section>
      {imp && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="imp-t"><div>
        <h2 id="imp-t">열과 단위 확인</h2><p>{imp.name}에서 {imp.body.length}줄을 읽었습니다. 단위가 맞는지 꼭 확인하세요.</p>
        <label className="row"><span>데이터 종류</span><select value={imp.to} onChange={e => setImp({ ...imp, to: e.target.value as Kind })}><option value="measured">{KIND.measured}</option><option value="test">{KIND.test}</option></select></label>
        <table className="map"><thead><tr><th>기록할 항목</th><th>CSV의 열</th><th>CSV의 단위</th><th>첫 값</th></tr></thead><tbody>{x.columns.map(c => { const m = imp.map[c.id]; return <tr key={c.id}><th>{c.label}{c.required && ' *'}</th>
          <td><select aria-label={`${c.label} 열`} value={m?.col ?? -1} onChange={e => setImp({ ...imp, map: { ...imp.map, [c.id]: { col: Number(e.target.value), unit: m?.unit ?? c.unit ?? '' } } })}><option value={-1}>없음</option>{imp.head.map((h, i) => <option key={i} value={i}>{h || `${i + 1}열`}</option>)}</select></td>
          <td>{c.altUnits ? <select aria-label={`${c.label} 단위`} value={m?.unit ?? c.unit} onChange={e => setImp({ ...imp, map: { ...imp.map, [c.id]: { col: m?.col ?? -1, unit: e.target.value } } })}>{[c.unit!, ...Object.keys(c.altUnits)].map(u => <option key={u}>{u}</option>)}</select> : c.unit ?? '–'}</td><td>{m && m.col >= 0 ? imp.body[0][m.col] : '–'}</td></tr>; })}</tbody></table>
        {(() => { const no = x.columns.filter(c => c.required && !((imp.map[c.id]?.col ?? -1) >= 0)); return no.length > 0 && <p className="note warn">연결하지 않은 필수 항목: {no.map(c => c.label).join(', ')}. 이대로 불러오면 빈칸이 됩니다.</p>; })()}
        <div className="btns"><button className="btn primary" disabled={!Object.values(imp.map).some(m => m.col >= 0)} onClick={() => { const { rows, bad } = mapRows(imp.body, x.columns, imp.map), old = dataOf(session, run, imp.to); save({ ...old, kind: imp.to, name: imp.name, original: imp.text, rows: [...old.rows, ...rows] }); setKind(imp.to); setImp(null); setMsg(bad ? `숫자로 읽지 못한 칸이 ${bad}개 있어 빈칸으로 두었습니다. 원본은 보존했습니다.` : ''); }}>{imp.body.length}줄 추가</button><button className="btn" onClick={() => setImp(null)}>취소</button></div>
      </div></div>}
    </div>
  );
}
