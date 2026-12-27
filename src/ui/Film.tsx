import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { at, intoUnit, polyfit, toMeters, type Clip, type Fit, type P2, type Work } from '../core/film';
import { josa, fmt, toNumber } from '../core/data';
import { exitCheck, STATUS_LABEL } from '../core/exit';
import type { Column, Experiment, Pkg, Row } from '../core/types';

const COLORS = ['#e0322b', '#0f7a4a', '#7a3fc0', '#b35c00'];
export const newWork = (): Work => ({ ruler: [], len: 10, unit: 'cm', origin: [0, 0], angle: 0, tracks: [{ name: '질점 1', pts: [] }], row: {} });
export type Tool = 'ruler' | 'origin' | 'auto' | 'mark' | null;

const JOB = { ruler: '기준 길이의 끝점', origin: '원점', auto: '추적할 물체의 가운데', mark: '이 프레임에서 물체의 가운데' };
/** 마우스 없이 영상 위의 한 점을 고르는 십자선. 화살표로 옮기고 Enter로 찍는다. */
export function KeyPoint({ tool, tap }: { tool: Tool; tap: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null), [p, setP] = useState<P2>([0.5, 0.5]), [on, setOn] = useState(false);
  // 다 찍고 십자선이 사라지면 키보드 초점을 다음 단계로 넘긴다.
  useEffect(() => { if (!tool && on) { setOn(false); document.getElementById('film-graph')?.focus(); } }, [tool, on]);
  if (!tool) return null;
  return <div ref={ref} className="key-point" data-on={on} tabIndex={0} role="application" aria-roledescription="영상 십자선" aria-label={`${josa(JOB[tool], '을', '를')} 고르세요. 화살표로 옮기고, Shift를 함께 누르면 조금씩 움직이고, Enter로 찍습니다. 지금 가로 ${(p[0] * 100).toFixed(1)}%, 세로 ${(p[1] * 100).toFixed(1)}%`}
    onFocus={() => setOn(true)} onBlur={() => setOn(false)} onKeyDown={e => {
      const b = ref.current!.getBoundingClientRect(), s = e.shiftKey ? 1 : 12, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
      if (d) { e.preventDefault(); setP([Math.min(1, Math.max(0, p[0] + d[0] / b.width)), Math.min(1, Math.max(0, p[1] + d[1] / b.height))]); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(b.left + p[0] * b.width, b.top + p[1] * b.height); }
    }}>{on && <><i style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }} /><p>화살표: 옮기기 · Shift+화살표: 1픽셀씩 · Enter: 찍기</p></>}</div>;
}

/** 영상 위에 그리는 기준 길이, 좌표축, 찍은 점. */
export function Overlay({ w, frame, track }: { w: Work; frame: number; track: number }) {
  const ref = useRef<SVGSVGElement>(null), [size, setSize] = useState([1, 1]);
  useEffect(() => { const o = new ResizeObserver(() => setSize([ref.current!.clientWidth || 1, ref.current!.clientHeight || 1])); o.observe(ref.current!); return () => o.disconnect(); }, []);
  const [W, H] = size, S = (p: P2) => [W / 2 + p[0] * H, H / 2 - p[1] * H], O = S(w.origin), a = (w.angle * Math.PI) / 180, L = H * 0.16;
  return <svg ref={ref} className="film-svg" aria-hidden="true">
    <g className="ax"><line x1={O[0]} y1={O[1]} x2={O[0] + L * Math.cos(a)} y2={O[1] - L * Math.sin(a)} /><text x={O[0] + (L + 12) * Math.cos(a)} y={O[1] - (L + 12) * Math.sin(a) + 5}>x</text><line x1={O[0]} y1={O[1]} x2={O[0] - L * Math.sin(a)} y2={O[1] - L * Math.cos(a)} /><text x={O[0] - (L + 12) * Math.sin(a)} y={O[1] - (L + 12) * Math.cos(a) + 5}>y</text></g>
    {w.ruler.length === 2 && <line className="rul" x1={S(w.ruler[0])[0]} y1={S(w.ruler[0])[1]} x2={S(w.ruler[1])[0]} y2={S(w.ruler[1])[1]} />}
    {w.ruler.map((p, i) => <path key={i} className="rul" d={`M${S(p)[0] - 7} ${S(p)[1]}h14m-7 -7v14`} />)}
    {w.tracks.map((t, k) => t.pts.map((p, i) => p && <circle key={`${k}-${i}`} cx={S(p)[0]} cy={S(p)[1]} r={i === frame ? 6 : 1.8} fill={i === frame ? 'none' : COLORS[k % 4]} stroke={i === frame ? COLORS[k % 4] : 'none'} strokeWidth="2.5" opacity={k === track ? 1 : 0.45} />))}
  </svg>;
}
function Graph({ pts, fit, range, now, label }: { pts: { x: number; y: number }[]; fit: Fit | null; range: [number, number]; now: number; label: string }) {
  const W = 330, H = 150, L = 44, B = 24; if (pts.length < 2) return <p className="note">{label}: 점을 두 개 이상 찍으면 그래프가 나옵니다.</p>;
  const x0 = pts[0].x, x1 = pts.at(-1)!.x, ys = pts.map(p => p.y), a = Math.min(...ys), b = Math.max(...ys), pad = (b - a || 0.01) * 0.1, X = (v: number) => L + ((W - L - 8) * (v - x0)) / (x1 - x0), Y = (v: number) => H - B - ((H - B - 8) * (v - a + pad)) / (b - a + 2 * pad || 1);
  const line = fit ? Array.from({ length: 25 }, (_, i) => range[0] + ((range[1] - range[0]) * i) / 24).map((t, i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(at(fit, t)).toFixed(1)}`).join('') : '';
  return <svg className="film-graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} 그래프, 점 ${pts.length}개`}>
    <rect x={X(Math.max(x0, range[0]))} y={8} width={Math.max(0, X(Math.min(x1, range[1])) - X(Math.max(x0, range[0])))} height={H - B - 8} className="sel" /><line x1={X(now)} x2={X(now)} y1={8} y2={H - B} className="now" />
    <line x1={L} x2={W - 8} y1={H - B} y2={H - B} className="ln" /><line x1={L} x2={L} y1={8} y2={H - B} className="ln" />
    {pts.map((p, i) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r="2.1" className={p.x >= range[0] - 1e-9 && p.x <= range[1] + 1e-9 ? 'in' : 'out'} />)}<path d={line} className="fit" />
    <text x={L - 4} y={Y(a) + 3} textAnchor="end">{fmt(a, '', 2)}</text><text x={L - 4} y={Y(b) + 5} textAnchor="end">{fmt(b, '', 2)}</text><text x={L} y={H - 7}>{fmt(x0, '', 2)}</text><text x={W - 8} y={H - 7} textAnchor="end">{fmt(x1, '', 3)} s</text><text x={(L + W) / 2} y={H - 7} textAnchor="middle" className="t">{label}</text>
  </svg>;
}
/** 학생이 읽거나 구한 값을 적어 표의 한 줄로 만든다. */
export function RowForm({ x, row, set, auto, save, hint }: { x: Experiment; row: Record<string, string>; set: (r: Record<string, string>) => void; auto: string[]; save: () => void; hint?: string }) {
  const cols = x.columns.filter(c => c.role !== 'trial' && !auto.includes(c.id)), bad = cols.filter(c => (row[c.id] ?? '').trim() !== '' && toNumber(row[c.id]) === null), none = cols.every(c => !(row[c.id] ?? '').trim());
  return <form className="rowform" onSubmit={e => { e.preventDefault(); if (!bad.length && !none) save(); }}>{hint && <p className="note">{hint}</p>}
    {cols.map(c => <label key={c.id}><span>{c.label}{c.required && ' *'}</span><input inputMode="decimal" value={row[c.id] ?? ''} onChange={e => set({ ...row, [c.id]: e.target.value })} data-col={c.id} /><em>{c.unit}</em></label>)}
    {bad.length > 0 && <p className="note warn">숫자가 아닙니다: {bad.map(c => c.label).join(', ')}</p>}
    <button className="btn primary" disabled={none || bad.length > 0}>이 줄을 표에 저장</button></form>;
}

/** 빈칸 가운데 축 이름과 질점 번호가 맞는 칸을 먼저 권한다. 이름으로 알 수 없으면 빈칸 순서대로 권하고, 바꾸는 것은 학생이 한다. */
export function suggest(cols: Column[], row: Record<string, string>, track: number, picked: Record<number, string>): [string, string] {
  const named = (c: Column, k: string) => new RegExp(`(^|[^a-z])${k}([^a-z]|$)`, 'i').test(c.label) || new RegExp(`${k}$`).test(c.id), any = cols.some(c => named(c, 'x') || named(c, 'y')), out: string[] = [];
  for (const k of [0, 1]) { const own = cols.filter(c => !(row[c.id] ?? '').trim() && !out.includes(c.id) && (!any || named(c, k ? 'y' : 'x'))); out.push(picked[k] ?? (own.find(c => c.label.includes(String(track + 1))) ?? (any && track ? undefined : own[0]))?.id ?? ''); }
  return out as [string, string];
}
/** 한 줄을 저장한 자리에서 바로 빠진 것을 알려 준다. 자세한 판단은 Exit Check가 한다. */
export function Saved({ x, rules, rows, id }: { x: Experiment; rules: Pkg['validation']['rules']; rows: Row[]; id: string }) {
  const last = rows.at(-1); if (!last) return null;
  const blank = x.columns.filter(c => c.required && last.values[c.id] == null), more = exitCheck(x, rules, rows, null, {}).findings.filter(f => f.status !== 'ok' && f.status !== 'unknown' && f.status !== 'note' && f.type !== 'required');
  return <div className={`note ${blank.length || more.length ? 'warn' : 'ok'} saved`} role="status" data-testid="saved"><p><b>{rows.length}번째 줄을 저장했습니다.</b>{blank.length > 0 && ` 꼭 필요한 빈칸: ${blank.map(c => c.label).join(', ')}.`}</p>
    {more.length > 0 && <ul>{more.slice(0, 3).map(f => <li key={f.label}>{STATUS_LABEL[f.status]}: {f.label}</li>)}{more.length > 3 && <li>그 밖에 {more.length - 3}가지</li>}</ul>}
    <div className="btns"><a className="btn small primary" href={`#/lab/${id}/exit`} onClick={() => sessionStorage.setItem('la-kind', 'virtual')}>Exit Check로 확인</a>{blank.length > 0 && <a className="btn small" href={`#/lab/${id}/in`} onClick={() => sessionStorage.setItem('la-kind', 'virtual')}>빈칸 채우기</a>}</div></div>;
}

export function FilmPanel({ clip, w, set, frame, go, tool, setTool, track, setTrack, x, auto, save, close, msg }: {
  clip: Clip; w: Work; set: (w: Work) => void; frame: number; go: (n: number) => void; tool: Tool; setTool: (t: Tool) => void; track: number; setTrack: (n: number) => void; x: Experiment; auto: string[]; save: () => void; close: () => void; msg: ReactNode;
}) {
  const [axis, setAxis] = useState<0 | 1>(0), [deg, setDeg] = useState<1 | 2>(1), [from, setFrom] = useState(0), [to, setTo] = useState(clip.frames.length - 1), [col, setCol] = useState<Record<number, string>>({});
  const both = useMemo(() => ([0, 1] as const).map(k => (w.tracks[track]?.pts ?? []).flatMap((p, i) => { const m = p && toMeters(w, p); return m ? [{ x: i / clip.fps, y: m[k] }] : []; })), [w, track, clip.fps]), pts = both[axis];
  const range: [number, number] = [from / clip.fps, to / clip.fps], inside = (l: typeof pts) => l.filter(p => p.x >= range[0] - 1e-9 && p.x <= range[1] + 1e-9), sel = inside(pts), pair = useMemo(() => both.map(l => { const q = inside(l); return q.length >= 3 ? polyfit(q, deg) : null; }), [both, from, to, deg]), fit = pair[axis];
  const kind = deg === 1 ? 'v' : 'a', value = (f: Fit | null) => f && (deg === 1 ? f.c[1] : 2 * f.c[2]), error = (f: Fit | null) => f && (deg === 1 ? f.se[1] : 2 * f.se[2]), fits = x.columns.filter(c => intoUnit(kind, 1, c.unit) !== null && !auto.includes(c.id)), into = suggest(fits, w.row, track, col);
  const span = sel.length ? Math.max(...sel.map(p => p.y)) - Math.min(...sel.map(p => p.y)) : 0, bent = fit && fit.rms > 0.002 && fit.rms > span * 0.03, scaled = toMeters(w, [0, 0]) !== null;
  const put = () => { const row = { ...w.row }; pair.forEach((f, k) => { const c = fits.find(q => q.id === into[k]), v = value(f); if (c && v !== null) row[c.id] = String(Number(intoUnit(kind, v, c.unit)!.toPrecision(3))); }); set({ ...w, row }); setCol({}); };
  const T = ({ id, children }: { id: Tool; children: string }) => <button type="button" className={`btn small${tool === id ? ' primary' : ''}`} aria-pressed={tool === id} onClick={() => setTool(tool === id ? null : id)}>{children}</button>;
  return <div className="film" data-testid="film">
    <div className="film-head"><h2>영상 분석</h2><button className="btn small" onClick={close}>닫기</button></div>
    {msg}
    {clip.tilt > 6 && <p className="note warn">카메라가 움직임과 나란하지 않습니다(약 {clip.tilt.toFixed(0)}°). 자리마다 길이가 다르게 보여 속도가 틀어질 수 있습니다. 바로 위나 정면에서 다시 찍으세요.</p>}
    <section><h3>1. 기준 길이</h3><p>영상에서 길이를 아는 두 점을 누르고 실제 길이를 적으세요.</p><div className="btns"><T id="ruler">두 점 누르기</T><input className="num" aria-label="기준 길이" inputMode="decimal" defaultValue={w.len} onChange={e => set({ ...w, len: toNumber(e.target.value) ?? 0 })} /><select aria-label="기준 길이 단위" value={w.unit} onChange={e => set({ ...w, unit: e.target.value })}>{['cm', 'm', 'mm'].map(u => <option key={u}>{u}</option>)}</select></div></section>
    <section><h3>2. 좌표축</h3><div className="btns"><T id="origin">원점 옮기기</T><label>기울기 <input className="num" aria-label="x축 기울기" inputMode="decimal" defaultValue={w.angle} onChange={e => set({ ...w, angle: toNumber(e.target.value) ?? 0 })} />°</label></div></section>
    <section><h3>3. 위치 찍기</h3><div className="btns">{w.tracks.map((t, i) => <button key={i} className="chip act" aria-pressed={i === track} style={{ borderColor: COLORS[i % 4] }} onClick={() => setTrack(i)}>{t.name}</button>)}{w.tracks.length < 4 && <button className="btn small" onClick={() => { set({ ...w, tracks: [...w.tracks, { name: `질점 ${w.tracks.length + 1}`, pts: [] }] }); setTrack(w.tracks.length); }}>질점 추가</button>}</div>
      <div className="btns"><T id="auto">자동 추적</T><T id="mark">직접 찍기</T><button className="btn small" disabled={!w.tracks[track]?.pts.length} onClick={() => set({ ...w, tracks: w.tracks.map((t, i) => (i === track ? { ...t, pts: [] } : t)) })}>지우기</button></div>
      <p>{tool === 'auto' ? '추적할 물체의 가운데를 누르세요.' : tool === 'mark' ? '물체의 가운데를 누르면 다음 프레임으로 넘어갑니다.' : '물체마다 질점을 하나씩 쓰세요.'}</p></section>
    <section><h3 id="film-graph" tabIndex={-1}>4. 그래프와 속도</h3>{!scaled ? <p>먼저 기준 길이를 정하세요.</p> : <>
      <div className="btns"><div className="seg light" role="group" aria-label="그래프">{(['t–x', 't–y'] as const).map((l, i) => <button key={l} aria-pressed={axis === i} onClick={() => setAxis(i as 0 | 1)}>{l}</button>)}</div><select aria-label="맞춤식" value={deg} onChange={e => setDeg(Number(e.target.value) as 1 | 2)}><option value={1}>일차식 (속도)</option><option value={2}>이차식 (가속도)</option></select></div>
      <Graph pts={pts} fit={fit} range={range} now={frame / clip.fps} label={`${w.tracks[track]?.name} ${axis ? 'y' : 'x'} (m)`} />
      <div className="btns range"><button className="btn small" onClick={() => { setFrom(frame); if (frame > to) setTo(clip.frames.length - 1); }}>지금부터</button><button className="btn small" onClick={() => { setTo(frame); if (frame < from) setFrom(0); }}>지금까지</button><span>{from}–{to}번 프레임, 점 {sel.length}개</span></div>
      {pair.some(Boolean) && <><p>{deg === 1 ? '기울기(속도)' : '가속도'}와 넣을 칸</p>{pair.map((f, k) => <div key={k} className="film-val" data-testid={`fit-${k ? 'y' : 'x'}`}><span>{k ? 'y' : 'x'}</span><b>{fmt(value(f), deg === 1 ? 'm/s' : 'm/s²', 3)}</b><small>± {fmt(error(f), '', 2)}</small>{fits.length > 0 && <select aria-label={`${k ? 'y' : 'x'} 값을 넣을 칸`} value={into[k]} onChange={e => setCol({ ...into, [k]: e.target.value })}><option value="">넣지 않음</option>{fits.map(c => <option key={c.id} value={c.id}>{c.label}{w.row[c.id] ? ` (${w.row[c.id]})` : ''}</option>)}</select>}</div>)}</>}
      {bent && <p className="note warn">점들이 {deg === 1 ? '직선' : '곡선'}에서 벗어났습니다. 멈춰 있을 때나 충돌한 순간이 구간에 섞였는지 확인하세요.</p>}
      {pair.some(Boolean) && (fits.length ? <button className="btn small primary put" disabled={!into[0] && !into[1]} onClick={put}>표의 칸에 넣기</button> : <p className="note">이 표에는 {deg === 1 ? '속도' : '가속도'}를 적는 칸이 없습니다. 값을 보고 직접 계산에 쓰세요.</p>)}</>}</section>
    <section><h3>5. 표에 저장</h3><RowForm x={x} row={w.row} set={row => set({ ...w, row })} auto={auto} save={save} /></section>
  </div>;
}
export function Scrubber({ clip, frame, go }: { clip: Clip; frame: number; go: (n: number) => void }) {
  const [play, setPlay] = useState(false), now = useRef(frame); now.current = frame;
  useEffect(() => { if (!play) return; const t = setInterval(() => { if (now.current >= clip.frames.length - 1) setPlay(false); else go(now.current + 1); }, 1000 / 20); return () => clearInterval(t); }, [play, clip, go]);
  return <div className="readout scrub"><button className="btn small" aria-label="이전 프레임" onClick={() => go(frame - 1)}>◀</button><button className="btn small" onClick={() => { if (!play && frame >= clip.frames.length - 1) go(0); setPlay(!play); }}>{play ? '멈춤' : '느리게 재생'}</button><button className="btn small" aria-label="다음 프레임" onClick={() => go(frame + 1)}>▶</button>
    <input type="range" min={0} max={clip.frames.length - 1} value={frame} aria-label="프레임" onChange={e => go(Number(e.target.value))} /><b data-testid="frame">{frame} / {clip.frames.length - 1}</b><span>{(frame / clip.fps).toFixed(3)} s · {clip.fps} fps</span></div>;
}
