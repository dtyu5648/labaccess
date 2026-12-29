import { useId, useLayoutEffect, useRef, useState } from 'react';
import { fmt } from '../core/data';

export interface Series { points: { x: number; y: number; flag?: boolean }[]; label: string; kind: 'measured' | 'virtual' | 'test' }
interface Props {
  series: Series[]; lines?: { points: { x: number; y: number }[]; label: string; kind: 'theory' | 'fit' }[];
  zones?: [number, number][]; marks?: { x: number; label: string }[]; log?: boolean; xLabel: string; yLabel: string; xUnit?: string; yUnit?: string; height?: number; alt: string; markLabel?: string; zoneLabel?: string;
}
function ticks(lo: number, hi: number, log?: boolean, n = 6): number[] {
  if (log) {
    const out: number[] = [], full = Math.log10(hi / lo) < 1.6 ? [1, 2, 3, 5, 7] : [1, 2, 5];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of full) { const v = m * 10 ** e; if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); }
    if (out.length >= 3) return out;
  }
  const s = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(s)), st = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= s)!, out = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi + st * 1e-6; v += st) out.push(Math.abs(v) < st * 1e-9 ? 0 : v);
  return out;
}
export function Chart({ series, lines = [], zones = [], marks = [], log, xLabel, yLabel, xUnit = '', yUnit = '', height = 340, alt, markLabel = '추천 측정점', zoneLabel = '측정이 부족한 구간' }: Props) {
  // 그림을 줄여 넣으면 글자도 함께 작아진다. 놓인 자리의 너비로 그려 글자를 늘 본문과 비슷한 크기로 둔다. k는 글자 크기 설정이다.
  const id = useId(), ref = useRef<HTMLElement>(null), [[wide, k], setSize] = useState([560, 1]);
  const some = [...series, ...lines].some(s => s.points.length);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return; const read = () => { const c = getComputedStyle(el), w = el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), z = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; if (w > 0) setSize(q => (q[0] === w && q[1] === z ? q : [w, z])); };
    read(); const o = new ResizeObserver(read); o.observe(el); return () => o.disconnect();
  }, [some]);
  const W = Math.max(240, wide), H = Math.max(230 * k, Math.min(height, W * 0.5)), CH = 7.6 * k, R = 14, T = 30 * k, B = 46 * k;
  const all = [...series.flatMap(s => s.points), ...lines.flatMap(s => s.points)].filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && (!log || p.x > 0));
  if (!all.length) return <div className="chart-empty">그래프로 그릴 값이 아직 없습니다.</div>;
  const xs = [...all.map(p => p.x), ...marks.map(m => m.x)], ys = all.map(p => p.y);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys);
  if (x0 === x1) { x0 -= Math.abs(x0) * 0.1 || 1; x1 += Math.abs(x1) * 0.1 || 1; } if (y0 === y1) y1 = y0 + 1;
  if (log) { x0 /= 1.06; x1 *= 1.06; } else { const p = (x1 - x0) * 0.03; x0 -= p; x1 += p; } const py = (y1 - y0) * 0.07; if (y1 > 0) y1 += py; y0 -= y0 < 0 ? py : py * 0.4;
  const ty = ticks(y0, y1, false, Math.max(3, Math.min(6, Math.floor((H - T - B) / (34 * k))))), yText = ty.map(v => fmt(v, '', 3)), L = 14 + CH * Math.max(...yText.map(s => s.length), 1);
  const X = (v: number) => L + (W - L - R) * (log ? Math.log(v / x0) / Math.log(x1 / x0) : (v - x0) / (x1 - x0)), Y = (v: number) => H - B - ((H - B - T) * (v - y0)) / (y1 - y0);
  const path = (p: { x: number; y: number }[]) => p.filter(q => q.x >= x0 && q.x <= x1 && Number.isFinite(q.y)).map((q, i) => `${i ? 'L' : 'M'}${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)}`).join('');
  const tx = ticks(x0, x1, log, Math.max(3, Math.min(7, Math.floor((W - L - R) / (66 * k))))), xText = tx.map(v => (xUnit === 'Hz' ? fmt(v, 'Hz', 3).replace('Hz', '').trim() : fmt(v, '', 3)));
  // 앞 글자와 겹치거나 오른쪽 끝을 넘는 눈금은 선만 긋는다.
  let end = -Infinity; const seen = tx.map((v, i) => { const h = (xText[i].length * CH) / 2, at = X(v); if (at - h < end + 6 || at + h > W) return false; end = at + h; return true; });
  return (
    <figure className="chart" ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={alt}>
        <defs><clipPath id={id}><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath>
          <pattern id={`${id}h`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" style={{ fill: 'var(--zone, #fff3d6)' }} /><line x1="0" y1="0" x2="0" y2="7" style={{ stroke: 'var(--zone-line, #e2a21a)' }} strokeWidth="2" /></pattern></defs>
        <g clipPath={`url(#${id})`}>{zones.map(([a, b], i) => { const p = X(Math.max(a, x0)), q = X(Math.min(b, x1)); return q > p ? <rect key={i} x={p} y={T} width={q - p} height={H - T - B} fill={`url(#${id}h)`} opacity=".75" /> : null; })}</g>
        {ty.map((v, i) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis' : 'grid'} /><text x={L - 7} y={Y(v) + 4.5 * k} textAnchor="end">{yText[i]}</text></g>)}
        {tx.map((v, i) => <g key={v}><line x1={X(v)} x2={X(v)} y1={T} y2={H - B} className="grid" />{seen[i] && <text x={X(v)} y={H - B + 18 * k} textAnchor="middle">{xText[i]}</text>}</g>)}
        <text x={(L + W - R) / 2} y={H - 7 * k} textAnchor="middle" className="axis-label">{xLabel}{xUnit && ` (${xUnit})`}</text>
        <text x={2} y={14 * k} className="axis-label">{yLabel}{yUnit && ` (${yUnit})`}</text>
        <g clipPath={`url(#${id})`}>
          {lines.map(l => <path key={l.kind} d={path(l.points)} className={`line-${l.kind}`} />)}
          {marks.map((m, i) => <g key={i}><line x1={X(m.x)} x2={X(m.x)} y1={T} y2={H - B} className="mark" /><path d={`M${X(m.x) - 6} ${T}h12l-6 9z`} className="mark-head" /></g>)}
          {series.map(s => s.points.map((p, i) => { const a = X(p.x), b = Y(p.y); return <g key={`${s.kind}${i}`} className={`pt pt-${s.kind}${p.flag ? ' pt-flag' : ''}`}>
            {s.kind === 'measured' ? <circle cx={a} cy={b} r="4.6" /> : s.kind === 'virtual' ? <path d={`M${a} ${b - 6}l6 6-6 6-6-6z`} /> : <rect x={a - 4.5} y={b - 4.5} width="9" height="9" />}
            {p.flag && <path d={`M${a - 8} ${b - 8}l16 16m0-16l-16 16`} className="cross" />}</g>; }))}
        </g>
      </svg>
      <figcaption>
        {series.filter(s => s.points.length).map(s => <span key={s.kind} className={`key key-${s.kind}`}>{s.label}</span>)}
        {lines.filter(l => l.points.length).map(l => <span key={l.kind} className={`key key-${l.kind}`}>{l.label}</span>)}
        {marks.length > 0 && <span className="key key-mark">{markLabel}</span>}{zones.length > 0 && <span className="key key-zone">{zoneLabel}</span>}
        {series.some(s => s.points.some(p => p.flag)) && <span className="key key-flag">추정에서 뺀 값</span>}
      </figcaption>
      <details className="as-table"><summary>그래프를 표로 보기</summary><div className="table-wrap"><table className="ba"><thead><tr><th>종류</th><th>{xLabel}{xUnit && ` (${xUnit})`}</th><th>{yLabel}{yUnit && ` (${yUnit})`}</th></tr></thead><tbody>
        {[...series.flatMap(s => s.points.map(p => ({ ...p, l: p.flag ? `${s.label}, 계산에서 뺌` : s.label }))), ...lines.flatMap(l => { const p = l.points, k = Math.max(1, Math.ceil(p.length / 12)); return p.filter((_, i) => i % k === 0 || i === p.length - 1).map(q => ({ ...q, l: l.label })); })].slice(0, 400).map((p, i) => <tr key={i}><td>{p.l}</td><td>{fmt(p.x)}</td><td>{fmt(p.y)}</td></tr>)}</tbody></table></div></details>
    </figure>
  );
}
