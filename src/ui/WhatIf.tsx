import { useEffect, useMemo, useState, useRef } from 'react';
import { csv, download, fmt, josa, uid } from '../core/data';
import { gap, clampStep, direction, fit01, from01, manualOf, measuredPairs, outsideOf, runMany, scenariosOf, type Dir, type Outcome, type Trial } from '../core/whatif';
import { scoped } from '../core/library-scope';
import type { WhatIfInput } from '../core/types';
import { Chart } from './Chart';
import { dataOf } from './DataStage';
import type { StageProps } from './Lab';

const DIR: Record<Dir, string> = { up: '커진다', down: '작아진다', same: '거의 그대로다', none: '잘 모르겠다' }, WAS: Record<Exclude<Dir, 'none'>, string> = { up: '커졌습니다', down: '작아졌습니다', same: '거의 그대로였습니다' };
const POINTS = 41;

export function WhatIfStage({ pkg, session, update, box, run, x }: StageProps) {
  const list = useMemo(() => scenariosOf(x, run), [x, run]), [id, setId] = useState(''), w = list.find(q => q.id === id) ?? list[0];
  if (!w) return <div className="stage"><h2>What-if Lab</h2><p className="note">이 세부 실험에는 조건을 바꿔 계산할 모델이 아직 없습니다. 모델 없이 결과를 지어내지 않으려고 이 기능을 열지 않았습니다. {(x0 => x0.length ? `${x0.join(', ')}에서는 할 수 있습니다. ` : '')((pkg.experiment.runs ?? []).filter(r => scenariosOf(scoped(pkg, r.id).x, r.id).length).map(r => r.label))}위에서 다른 세부 실험을 고르거나 <a href={`#/lab/${pkg.manifest.id}/pre`}>예습</a>에서 장비를 자유롭게 다뤄 보세요.</p></div>;
  return <Explore key={`${run}/${w.id}`} {...{ pkg, session, update, box, run, x, w, list }} pick={setId} />;
}

function Explore({ pkg, session, update, box, run, x, w, list, pick }: Omit<StageProps, 'rules'> & { w: ReturnType<typeof scenariosOf>[0]; list: ReturnType<typeof scenariosOf>; pick: (id: string) => void }) {
  const manual = useMemo(() => manualOf(w), [w]);
  const [mode, setMode] = useState<'manual' | 'free'>('free'), [v, setV] = useState(manual), [question, setQuestion] = useState(''), [guess, setGuess] = useState<{ result: string; dir: Dir }>({ result: w.results[0].id, dir: 'none' });
  const [done, setDone] = useState<{ trial: Trial; mine: Outcome; base: Outcome } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [axis, setAxis] = useState(w.inputs[0].id), [out, setOut] = useState(w.results[0].id), [sweep, setSweep] = useState<{ x: number; y: number }[]>([]);
  const trials = (session.trials?.[run] ?? []).filter(t => t.scenario === w.id), rows = dataOf(session, run, 'measured').rows, pairs = useMemo(() => measuredPairs(x, w, rows), [x, w, rows]), [pair, setPair] = useState(-1);
  const values = mode === 'manual' ? manual : v, changed = w.inputs.filter(i => Math.abs(values[i.id] - i.manual) > 1e-9), outside = outsideOf(w, values), R = w.results.find(q => q.id === out)!, A = w.inputs.find(q => q.id === axis)!;
  const call = box.call.bind(box) as Parameters<typeof runMany>[0];
  const put = (i: WhatIfInput, n: number) => { setPair(-1); setV(q => ({ ...q, [i.id]: clampStep(i, n) })); };
  const save = (f: (t: Trial[]) => Trial[]) => update(s => ({ ...s, trials: { ...s.trials, [run]: f(s.trials?.[run] ?? []) } }));

  const go = async () => {
    setBusy(true); setErr('');
    try {
      const [base, mine] = await runMany(call, x, w, run, [manual, values]);
      if (!mine.ok) throw new Error(mine.error ?? mine.note ?? '이 조건에서는 모델이 값을 내지 못합니다.');
      const trial: Trial = { id: uid(), at: Date.now(), scenario: w.id, mode, question: mode === 'manual' ? '매뉴얼 조건 재현' : question.trim(), guess: mode === 'manual' ? { result: guess.result, dir: 'none' } : guess, values: { ...values }, results: mine.results, base: base.results, outside, review: '' };
      setDone({ trial, mine, base }); setOut(guess.result); if (changed.length === 1) setAxis(changed[0].id); save(t => [...t, trial]);
    } catch (e) { if (!box.dead) { setErr((e as Error).message); setDone(null); } } finally { setBusy(false); }
  };
  // 결과가 화면 밖에 있으면 제목이 보이게 옮긴다. 이미 위쪽에 보이면 그대로 둔다.
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const h = top.current; if (!done || !h) return; const y = h.getBoundingClientRect().top; if (y >= 0 && y < innerHeight / 2) return;
    h.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [done?.trial.id]);
  // 한 조건만 범위 전체에서 바꿔 본 그래프. 나머지는 방금 실험한 조건으로 둔다.
  useEffect(() => {
    if (!done) return; let on = true; const xs = Array.from({ length: POINTS }, (_, i) => from01(A, i / (POINTS - 1)));
    runMany(call, x, w, run, xs.map(q => ({ ...done.trial.values, [A.id]: q }))).then(r => on && setSweep(r.flatMap((q, i) => (q.ok && q.results[out] !== null ? [{ x: xs[i], y: q.results[out]! }] : [])))).catch(e => on && !box.dead && setErr((e as Error).message));
    return () => { on = false; };
  }, [done, axis, out]);

  // 매뉴얼에 없어 패키지가 정한 값은 매뉴얼의 조건이라고 부르지 않는다. 규격은 그런 값의 note에 까닭을 적게 한다.
  const guessed = (i: { note?: string }) => /매뉴얼에 없|가정|가상/.test(i.note ?? ''), BASE = w.inputs.some(guessed) ? '기준 조건' : '매뉴얼 조건';
  const T = done?.trial, hyp = T && T.guess.dir !== 'none' ? direction(T.base[T.guess.result], T.results[T.guess.result]) : null, gLabel = T && w.results.find(q => q.id === T.guess.result)!.label, same = T && w.inputs.every(i => Math.abs(T.values[i.id] - i.manual) < 1e-9);
  const row = pair >= 0 && T && Object.entries(pairs[pair]?.inputs ?? {}).every(([k, n]) => Math.abs(T.values[k] - clampStep(w.inputs.find(i => i.id === k)!, n)) < 1e-9) ? pairs[pair] : null, free = w.match ? w.inputs.filter(i => !(i.id in w.match!.inputs)) : [];
  const review = (text: string) => { if (!T) return; setDone({ ...done!, trial: { ...T, review: text } }); save(l => l.map(q => (q.id === T.id ? { ...q, review: text } : q))); };
  const table = () => [['mode', 'time', 'question', 'expected_result', 'expected_change', ...w.inputs.map(i => `${i.id}${i.unit ? `_${i.unit}` : ''}`), ...w.results.flatMap(q => [`${q.id}${q.unit ? `_${q.unit}` : ''}`, `${q.id}_manual_condition`]), 'outside_model_range', 'review'],
    ...trials.map(t => [t.mode, new Date(t.at).toISOString(), t.question, t.guess.result, t.guess.dir, ...w.inputs.map(i => t.values[i.id]), ...w.results.flatMap(q => [t.results[q.id], t.base[q.id]]), t.outside.join(' / '), t.review])];

  return (
    <div className="stage two wi-stage">
      <section className="wi">
        {list.length > 1 && <div className="seg light" role="group" aria-label="탐구 고르기">{list.map(q => <button key={q.id} aria-pressed={q.id === w.id} onClick={() => pick(q.id)}>{q.label}</button>)}</div>}
        <p className="lead">{w.question}</p>
        <div className="seg light" role="group" aria-label="실험 방식"><button aria-pressed={mode === 'manual'} onClick={() => { setMode('manual'); setDone(null); }}>매뉴얼 실험 재현</button><button aria-pressed={mode === 'free'} onClick={() => { setMode('free'); setDone(null); }}>자유 탐구</button></div>
        <p className="note">{mode === 'manual' ? `${BASE}을 그대로 둡니다. 조건을 바꾸려면 자유 탐구로 가세요.` : '매뉴얼에 없는 조건도 바꿀 수 있습니다. 여기서 나온 값은 모델의 계산이며 실제 실험 결과가 아닙니다.'}</p>
        {mode === 'free' && <div><h2><b>1</b>가설 세우기</h2>
          <textarea aria-label="가설" value={question} maxLength={300} onChange={e => setQuestion(e.target.value)} placeholder="무엇을 바꾸면 결과가 어떻게 달라질 것 같나요? 까닭도 적어 보세요." />
          <div className="guess"><select aria-label="지켜볼 결과" value={guess.result} onChange={e => setGuess({ ...guess, result: e.target.value })}>{w.results.map(q => <option key={q.id} value={q.id}>{q.label}</option>)}</select> {josa(w.results.find(q => q.id === guess.result)?.label ?? '', '이', '가').slice((w.results.find(q => q.id === guess.result)?.label ?? '').length)} <select aria-label="예상하는 변화" value={guess.dir} onChange={e => setGuess({ ...guess, dir: e.target.value as Dir })}>{(Object.keys(DIR) as Dir[]).map(k => <option key={k} value={k}>{DIR[k]}</option>)}</select></div></div>}
        <div className="wi"><h2>{mode === 'free' && <b>2</b>}{mode === 'free' ? '조건 바꾸기' : BASE}</h2>
          {w.inputs.some(guessed) && <p className="note">‘가정’이 붙은 값은 매뉴얼에 없어서 이 실험을 만들 때 정한 기준값입니다.</p>}
          {pairs.length > 0 && mode === 'free' && <label className="guess">실측한 조건으로 맞추기 <select value={pair} onChange={e => { const n = Number(e.target.value); setPair(n); if (n >= 0) setV({ ...manual, ...Object.fromEntries(Object.entries(pairs[n].inputs).map(([k, q]) => [k, clampStep(w.inputs.find(i => i.id === k)!, q)])) }); }}><option value={-1}>고르지 않음</option>{pairs.slice(0, 200).map((p, i) => <option key={p.row.id} value={i}>{p.line}번째 줄</option>)}</select></label>}
          {w.inputs.map(i => { const q = values[i.id], [a, b] = i.valid ?? [i.min, i.max], bad = q < a - 1e-9 || q > b + 1e-9, ch = Math.abs(q - i.manual) > 1e-9; return <div key={i.id} className={`wi-in${bad ? ' out' : ch ? ' changed' : ''}`}><label htmlFor={`wi-${i.id}`}>{i.label}{guessed(i) && <span className="assumed">가정</span>}</label>
            <div className="ctl-num"><input id={`wi-${i.id}`} type="range" min="0" max="1000" disabled={mode === 'manual'} value={Math.round(fit01(i, q) * 1000)} aria-valuetext={fmt(q, i.unit ?? '')} onChange={e => put(i, from01(i, Number(e.target.value) / 1000))} onKeyDown={e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { e.preventDefault(); put(i, q + d * i.step); } }} />
              <input className="num" key={q} type="text" inputMode="decimal" disabled={mode === 'manual'} aria-label={`${i.label} 숫자로 넣기`} defaultValue={q} onBlur={e => { const n = Number(e.target.value); if (e.target.value.trim() && Number.isFinite(n)) { put(i, n); e.target.value = String(clampStep(i, n)); } else e.target.value = String(q); }} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /><span className="unit">{i.unit}</span></div>
            <small>{guessed(i) ? '기준값' : '매뉴얼'} {fmt(i.manual, i.unit ?? '')}{ch && ' · 바꿈'}{i.note && ` · ${i.note}`}</small>{bad && <p className="note warn">모델을 확인한 범위({fmt(a)}~{fmt(b, i.unit ?? '')})를 벗어났습니다. 결과를 그대로 믿지 마세요.</p>}</div>; })}
          {changed.length > 1 && mode === 'free' && <p className="note">조건을 {changed.length}개 바꿨습니다. 무엇 때문에 달라졌는지 알려면 한 번에 하나씩 바꾸는 편이 좋습니다.</p>}
          <div className="btns"><button className="btn primary" disabled={busy} onClick={() => void go()}>{busy ? '계산하는 중' : '가상 실험하기'}</button>{mode === 'free' && <button className="btn" onClick={() => { setV(manual); setPair(-1); }}>{BASE}으로</button>}</div>
          {err && <p className="note warn" role="alert">{err}</p>}</div>
        <details open={w.assumptions.length + w.limits.length <= 6}><summary>이 계산의 가정과 한계 {w.assumptions.length + w.limits.length}개</summary><ul>{w.assumptions.map(a => <li key={a}>{a}</li>)}{w.limits.map(a => <li key={a}><b>한계</b> {a}</li>)}</ul></details>
      </section>
      <section className="wi" aria-live="polite">
        {!T ? <p className="empty">조건을 정하고 가상 실험을 하면 결과가 여기에 나옵니다. {mode === 'free' && '결과를 보기 전에 가설부터 적어 보세요.'}</p> : <>
          <h2 ref={top}>{mode === 'free' && <b>3</b>}결과 비교</h2>
          {hyp && <p className={`hyp${hyp === T.guess.dir ? '' : ' no'}`}><b>{hyp === T.guess.dir ? '가설과 같습니다.' : '가설과 다릅니다.'}</b> 가설은 “{josa(gLabel ?? '', '이', '가')} {DIR[T.guess.dir]}”였고, 모델에서는 {WAS[hyp as 'up']}.</p>}
          {T.outside.length > 0 && <p className="note warn">모델을 확인한 범위 밖의 조건이 있습니다: {T.outside.join(', ')}</p>}
          {done.mine.note && <p className="note">{done.mine.note}</p>}
          <div className="table-wrap"><table className="ba"><thead><tr><th></th><th>{BASE}</th>{!same && <th>바꾼 조건</th>}{!same && <th>차이</th>}{row && <th>실측 ({row.line}번째 줄)</th>}{row && <th>실측 − 모델</th>}</tr></thead><tbody>{w.results.map(q => { const a = T.base[q.id], b = T.results[q.id], m = row?.results[q.id] ?? null; return <tr key={q.id}><th>{q.label}</th><td>{fmt(a, q.unit ?? '')}</td>{!same && <td><b>{fmt(b, q.unit ?? '')}</b></td>}{!same && <td>{a === null || b === null ? '—' : `${gap(a, b) > 0 ? '+' : ''}${fmt(gap(a, b), q.unit ?? '', 3)}${a && q.unit !== '°C' && q.unit !== '℃' && q.unit !== '°F' ? ` (${((gap(a, b) / Math.abs(a)) * 100).toFixed(1).replace(/^-0\.0$/, '0.0')}%)` : ''}`}</td>}{row && <td>{fmt(m, q.unit ?? '')}</td>}{row && <td>{m === null || b === null ? '—' : fmt(gap(b, m), q.unit ?? '', 3)}</td>}</tr>; })}</tbody></table></div>
          {row && free.length > 0 && <p className="note">기록표에 없는 조건은 기준값으로 두고 계산했습니다: {free.map(i => i.label).join(', ')}. 차이가 있어도 바로 측정 오류라고 볼 수는 없습니다.</p>}
          {w.curve && done.mine.curve && done.mine.curve.length > 1 && <Chart series={[]} lines={[{ points: done.base.curve ?? [], label: BASE, kind: 'theory' }, ...(same ? [] : [{ points: done.mine.curve, label: '바꾼 조건', kind: 'fit' as const }])]} xLabel={w.curve.x} yLabel={w.curve.y} xUnit={w.curve.xUnit} yUnit={w.curve.yUnit} height={300} alt={`${BASE}과 바꾼 조건의 ${w.curve.y} 곡선. 값은 표로도 볼 수 있습니다.`} />}
          <h2>한 조건만 계속 바꾸면</h2>
          <div className="guess"><select aria-label="바꿀 조건" value={axis} onChange={e => setAxis(e.target.value)}>{w.inputs.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select> 에 따른 <select aria-label="볼 결과" value={out} onChange={e => setOut(e.target.value)}>{w.results.map(q => <option key={q.id} value={q.id}>{q.label}</option>)}</select></div>
          <Chart series={[{ kind: 'virtual', label: '방금 실험한 조건', points: T.results[out] === null ? [] : [{ x: T.values[A.id], y: T.results[out]! }] }]} lines={[{ points: sweep, label: '모델 계산', kind: 'fit' }]} marks={[{ x: A.manual, label: '' }]} markLabel={BASE} zones={A.valid ? [[A.min, A.valid[0]], [A.valid[1], A.max]] : []} zoneLabel="모델을 확인하지 않은 범위" log={A.scale === 'log'} xLabel={A.label} yLabel={R.label} xUnit={A.unit} yUnit={R.unit} height={300} alt={`${A.label}에 따른 ${R.label} 그래프. 값은 표로도 볼 수 있습니다.`} />
          <h2>{mode === 'free' && <b>4</b>}검토하기</h2>
          <textarea aria-label="검토" maxLength={600} value={T.review} onChange={e => review(e.target.value)} placeholder="왜 이런 결과가 나왔을까요? 이 모델이 빠뜨린 것이 결과를 바꿀 수 있을까요?" /></>}
        {trials.length > 0 && <><h2>해 본 실험 {trials.length}번</h2><div className="table-wrap"><table className="ba trials"><thead><tr><th>#</th><th>바꾼 조건</th><th>결과</th><th><span className="sr">관리</span></th></tr></thead><tbody>{trials.map((t, n) => <tr key={t.id}><td>{n + 1}</td><td>{t.mode === 'manual' ? '매뉴얼 재현' : w.inputs.filter(i => Math.abs(t.values[i.id] - i.manual) > 1e-9).map(i => `${i.label} ${fmt(t.values[i.id], i.unit ?? '')}`).join(', ') || '바꾸지 않음'}{t.question && t.mode === 'free' && <small> {t.question}</small>}</td><td>{w.results.slice(0, 3).map(q => `${q.label} ${fmt(t.results[q.id], q.unit ?? '', 3)}`).join(', ')}</td><td><button className="link" aria-label={`${n + 1}번째 실험 지우기`} onClick={() => save(l => l.filter(q => q.id !== t.id))}>지우기</button></td></tr>)}</tbody></table></div>
          <div className="btns"><button className="btn" onClick={() => download(`${pkg.manifest.id}-${run}-what-if.csv`, csv(table()))}>기록 CSV</button><button className="btn" onClick={() => download(`${pkg.manifest.id}-${run}-what-if.json`, JSON.stringify({ kind: 'simulation', package: pkg.manifest.id, version: pkg.manifest.version, run, scenario: w.id, assumptions: w.assumptions, limits: w.limits, trials }, null, 2), 'application/json')}>기록 JSON</button></div></>}
      </section>
    </div>
  );
}
