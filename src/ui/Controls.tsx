import { useEffect, useRef, useState } from 'react';
import { drawDisplay, readDisplay, norm, nudge, show, snap } from '../core/control';
import { josa } from '../core/data';
import type { Display, Pkg, Scalar, State, Variable, Wire } from '../core/types';

function NumberControl({ v, value, set }: { v: Variable; value: number; set: (n: Scalar) => void }) {
  const [text, setText] = useState(String(value)); const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(String(value)); }, [value]);
  const commit = () => { editing.current = false; const n = Number(text); if (text.trim() !== '' && Number.isFinite(n)) set(snap(v, n)); setText(String(value)); };
  return (
    <div className="ctl-num">
      <input type="range" min={0} max={1000} step={1} value={Math.round(norm(v, value) * 1000)} aria-label={v.label} aria-valuetext={show(v, value)}
        onChange={e => { const n = Number(e.target.value) / 1000; set(snap(v, v.scale === 'log' ? v.min! * (v.max! / v.min!) ** n : v.min! + (v.max! - v.min!) * n)); }}
        onKeyDown={e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]; if (d) { e.preventDefault(); set(nudge(v, value, d)); } }} />
      <input className="num" type="text" inputMode="decimal" value={text} aria-label={`${v.label} 직접 입력${v.unit ? ` (${v.unit})` : ''}`} onFocus={() => (editing.current = true)} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && commit()} />
      <span className="unit">{v.unit}</span>
    </div>
  );
}
export function VariablePanel({ pkg, state, set }: { pkg: Pkg; state: State; set: (id: string, v: Scalar) => void }) {
  // 세부 실험 단추가 정하는 선택 변수는 따로 바꾸면 화면과 데이터가 어긋나므로 숨긴다.
  const X = pkg.experiment, vars = X.variables.filter(v => !(v.type === 'choice' && (X.runs?.length ?? 0) > 1 && new Set(X.runs!.map(r => r.state?.[v.id])).size === X.runs!.length));
  // 3D에서 손으로 정하는 값은 접어 둔다. 끌기 어려울 때만 펼쳐 쓴다.
  const byHand = new Set(pkg.interaction.controls.flatMap(c => (c.gesture === 'launch' ? [c.variable, c.angle!, c.start!] : []))), groups = [...new Set(vars.filter(v => !byHand.has(v.id)).map(v => v.group ?? '설정'))];
  const field = (g: string, list: Variable[]) => (
    <fieldset key={g}><legend>{g}</legend>
      {list.map(v => {
        const q = state[v.id], out = v.validRange && typeof q === 'number' && (q < v.validRange[0] || q > v.validRange[1]);
        return <div key={v.id} className="ctl">
          {v.type === 'toggle' ? <label className="switch"><input type="checkbox" role="switch" checked={!!q} onChange={e => set(v.id, e.target.checked)} /><span>{v.label}</span><em>{q ? '켜짐' : '꺼짐'}</em></label>
            : v.type === 'choice' ? <label className="row"><span>{v.label}</span><select value={v.values!.findIndex(k => k.value === q)} onChange={e => set(v.id, v.values![Number(e.target.value)].value)}>{v.values!.map((k, i) => <option key={i} value={i}>{k.label}</option>)}</select></label>
            : <><div className="row"><span>{v.label}</span><strong>{show(v, q)}</strong></div><NumberControl v={v} value={Number(q)} set={n => set(v.id, n)} /></>}
          {out && <p className="note warn">모델을 확인한 범위({v.validRange!.join('~')} {v.unit})를 벗어났습니다.</p>}
        </div>;
      })}
    </fieldset>);
  return <div className="varpanel">{groups.map(g => field(g, vars.filter(v => !byHand.has(v.id) && (v.group ?? '설정') === g)))}
    {byHand.size > 0 && <details><summary>숫자로 출발시키기 (손으로 끌기 어려울 때)</summary>{field('출발', vars.filter(v => byHand.has(v.id)))}</details>}</div>;
}
export function WiringPanel({ pkg, wires, placements, setWires, setPlacements }: { pkg: Pkg; wires: Wire[]; placements: Record<string, string>; setWires: (w: Wire[]) => void; setPlacements: (p: Record<string, string>) => void }) {
  const T = pkg.interaction.terminals ?? [], comps = pkg.scene.components ?? [], [a, setA] = useState(''), [b, setB] = useState('');
  const slots: { id: string; label: string; accepts?: string[] }[] = []; const walk = (l: typeof pkg.scene.parts) => l.forEach(p => { if (p.type === 'slot') slots.push({ id: p.id!, label: p.label ?? p.id!, accepts: p.accepts }); if (p.parts) walk(p.parts); }); walk(pkg.scene.parts);
  const name = (id: string) => T.find(t => t.id === id)?.label ?? id;
  if (!T.length && !slots.length) return <p className="note">이 실험에는 연결하거나 장착할 것이 없습니다.</p>;
  return <div className="varpanel">
    {slots.length > 0 && <fieldset><legend>부품 놓기</legend>{slots.map(s => <label key={s.id} className="row"><span>{s.label}</span>
      <select value={placements[s.id] ?? ''} onChange={e => { const v = e.target.value, q = Object.fromEntries(Object.entries(placements).filter(([k, c]) => k !== s.id && c !== v)); setPlacements(v ? { ...q, [s.id]: v } : q); }}>
        <option value="">비어 있음</option>{comps.filter(c => !s.accepts || s.accepts.includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>)}</fieldset>}
    {T.length > 0 && <fieldset><legend>전선 연결</legend>
      <label className="row"><span>한쪽 단자</span><select value={a} onChange={e => setA(e.target.value)}><option value="">고르기</option>{T.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <label className="row"><span>다른 쪽 단자</span><select value={b} onChange={e => setB(e.target.value)}><option value="">고르기</option>{T.filter(t => t.id !== a).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
      <button className="btn small" disabled={!a || !b || a === b || wires.some(w => w.includes(a) && w.includes(b))} onClick={() => { setWires([...wires, [a, b]]); setA(''); setB(''); }}>전선 잇기</button>
      <ul className="wires">{wires.map((w, i) => <li key={w.join()}><span>{name(w[0])} – {name(w[1])}</span><button className="link" aria-label={`${josa(name(w[0]), '과', '와')} ${name(w[1])} 사이 전선 뽑기`} onClick={() => setWires(wires.filter((_, k) => k !== i))}>뽑기</button></li>)}</ul></fieldset>}
  </div>;
}
export function Screen({ d, label }: { d?: Display; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null), wide = d?.kind === 'digits' || d?.kind === 'text';
  useEffect(() => { const c = ref.current!, paint = () => drawDisplay(c.getContext('2d')!, c.width, c.height, d); paint(); document.fonts?.ready.then(paint); }, [d]);
  return <figure className="screen2d"><canvas ref={ref} width={1024} height={wide ? 360 : 640} aria-hidden="true" /><figcaption>{label}: <b>{readDisplay(d)}</b></figcaption></figure>;
}
/** 3D 계기를 눈으로 읽기 어려운 사람이 같은 값을 글자로 읽는 곳. */
export function Readings({ list }: { list: { label: string; d?: Display }[] }) {
  return list.length ? <details className="readings"><summary>계기 화면을 글자로 읽기</summary><dl>{list.map((q, i) => <div key={i}><dt>{q.label}</dt><dd>{readDisplay(q.d)}</dd></div>)}</dl></details> : null;
}
