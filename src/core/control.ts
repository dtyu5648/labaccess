import type { Display, Experiment, Pkg, Scalar, SimResult, State, Variable } from './types';
import { fmt } from './data';

export const defaults = (x: Experiment): State => Object.fromEntries(x.variables.map(v => [v.id, v.default]));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const index = (v: Variable, val: Scalar) => Math.max(0, v.values!.findIndex(q => q.value === val));
export const snap = (v: Variable, n: number, step = v.step!) => clamp(Number((Math.round(n / step) * step).toPrecision(12)), v.min!, v.max!);
export function norm(v: Variable, val: Scalar): number {
  if (v.type === 'toggle') return val ? 1 : 0;
  if (v.type === 'choice') return index(v, val) / (v.values!.length - 1);
  return v.scale === 'log' ? Math.log(Number(val) / v.min!) / Math.log(v.max! / v.min!) : (Number(val) - v.min!) / (v.max! - v.min!);
}
/** 다이얼 한 칸, 화살표 키 한 번에 해당하는 이동. */
export function nudge(v: Variable, val: Scalar, ticks: number, step = v.step!): Scalar {
  if (v.type === 'toggle') return ticks > 0;
  if (v.type === 'choice') return v.values![clamp(index(v, val) + ticks, 0, v.values!.length - 1)].value;
  return snap(v, Number(val) + ticks * step, step < v.step! ? v.step! : step);
}
/** 저장된 값이나 프리셋 값이 허용 범위 밖이면 기본값으로 되돌린다. */
export function sane(x: Experiment, s: State): State {
  const out = defaults(x);
  for (const v of x.variables) {
    const q = s[v.id]; if (q === undefined) continue;
    if (v.type === 'toggle' ? typeof q === 'boolean' : v.type === 'choice' ? v.values!.some(k => k.value === q) : typeof q === 'number' && q >= v.min! && q <= v.max!) out[v.id] = q;
  }
  return out;
}
export const show = (v: Variable, val: Scalar) =>
  v.type === 'toggle' ? (val ? '켜짐' : '꺼짐') : v.type === 'choice' ? v.values![index(v, val)].label : fmt(val, v.unit ?? '', 5);

const str = (s: unknown, n = 60) => String(s ?? '').slice(0, n);
/** 격리 환경에서 온 값은 믿지 않고 형식과 크기를 다시 맞춘다. */
export function cleanSim(p: Pkg, r: any): SimResult {
  if (!r || typeof r !== 'object' || !r.outputs || typeof r.outputs !== 'object') throw new Error('compute가 { outputs }를 돌려주지 않았습니다.');
  const outputs: SimResult['outputs'] = {};
  for (const o of p.experiment.outputs) {
    const v = r.outputs[o.id];
    outputs[o.id] = typeof v === 'boolean' ? v : typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' ? str(v) : null;
  }
  const displays: Record<string, Display> = {};
  for (const [k, d] of Object.entries<any>(r.displays ?? {}).slice(0, 24)) {
    if (!d || !['wave', 'text', 'digits', 'plot'].includes(d.kind)) continue;
    displays[k] = {
      kind: d.kind, on: d.on !== false, divX: clamp(Number(d.divX) || 10, 1, 40), divY: clamp(Number(d.divY) || 8, 1, 40),
      traces: (Array.isArray(d.traces) ? d.traces : []).slice(0, 8).map((t: any) => ({
        color: /^#[0-9a-f]{6}$/i.test(t?.color) ? t.color : '#7ee787', label: str(t?.label, 16),
        y: (Array.isArray(t?.y) ? t.y : []).slice(0, 2000).map((n: any) => (typeof n === 'number' && Number.isFinite(n) ? n : null)),
      })),
      lines: (Array.isArray(d.lines) ? d.lines : []).slice(0, 12).map((s: any) => str(s)), value: str(d.value, 16), unit: str(d.unit, 8),
      footer: (Array.isArray(d.footer) ? d.footer : []).slice(0, 8).map((s: any) => str(s, 24)), badge: str(d.badge, 12),
    };
  }
  const motion = Object.fromEntries(Object.entries<any>(r.motion ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).slice(0, 200));
  const messages = (Array.isArray(r.messages) ? r.messages : []).slice(0, 8).filter((m: any) => m?.text).map((m: any) => ({ level: ['warn', 'error'].includes(m.level) ? m.level : 'info', text: str(m.text, 200) }));
  return { outputs, displays, motion, messages };
}

/** 3D 장비 화면과 2D 화면이 함께 쓰는 그리기 함수. */
/** 계기 화면에 보이는 글자를 그대로 문장으로 옮긴다. 화면에 없는 값은 더하지 않는다. */
export function readDisplay(d?: Display) {
  if (!d || !d.on) return '전원 꺼짐';
  return [d.value !== undefined && `${d.value} ${d.unit ?? ''}`.trim(), ...(d.lines ?? []), d.badge, ...(d.footer ?? [])].filter(Boolean).join(', ') || '글자가 없는 그래프 화면';
}
export function drawDisplay(c: CanvasRenderingContext2D, W: number, H: number, d?: Display) {
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H);
  c.fillStyle = '#05080c'; c.fillRect(0, 0, W, H);
  if (!d || !d.on) { c.restore(); return; }
  const F = (px: number, w = 600) => `${w} ${px}px "Pretendard Variable", Pretendard, sans-serif`;
  c.textBaseline = 'middle';
  if (d.kind === 'wave' || d.kind === 'plot') {
    const u = H / 100, top = 6 * u, bot = H - 13 * u, L = 3 * u, R = W - 3 * u, dx = (R - L) / d.divX!, dy = (bot - top) / d.divY!;
    c.fillStyle = '#071019'; c.fillRect(L, top, R - L, bot - top);
    c.lineWidth = Math.max(1, 0.18 * u);
    for (let i = 0; i <= d.divX!; i++) { c.strokeStyle = i === d.divX! / 2 ? '#47617a' : '#1d3040'; c.beginPath(); c.moveTo(L + i * dx, top); c.lineTo(L + i * dx, bot); c.stroke(); }
    for (let i = 0; i <= d.divY!; i++) { c.strokeStyle = i === d.divY! / 2 ? '#47617a' : '#1d3040'; c.beginPath(); c.moveTo(L, top + i * dy); c.lineTo(R, top + i * dy); c.stroke(); }
    c.save(); c.beginPath(); c.rect(L, top, R - L, bot - top); c.clip();
    for (const t of d.traces!) {
      c.strokeStyle = t.color; c.lineWidth = 0.75 * u; c.lineJoin = 'round'; c.shadowColor = t.color; c.shadowBlur = 1.6 * u; c.beginPath();
      let pen = false; const n = t.y.length - 1;
      t.y.forEach((y, i) => { if (y === null) { pen = false; return; } const X = L + ((R - L) * i) / n, Y = (top + bot) / 2 - y * dy; pen ? c.lineTo(X, Y) : c.moveTo(X, Y); pen = true; });
      c.stroke();
    }
    c.restore();
    c.font = F(4 * u); c.textAlign = 'right'; c.fillStyle = '#9fe870'; c.fillText(d.badge ?? '', R - u, top + 4 * u);
    c.textAlign = 'left'; const f = d.footer!.filter(Boolean), w = (R - L) / Math.max(1, f.length);
    f.forEach((s, i) => { c.fillStyle = /^(CH1|Vp1)/.test(s) ? '#ffd23f' : /^(CH2|Vp2)/.test(s) ? '#38d9ff' : '#dfe8f2'; c.font = F(5 * u); c.fillText(s, L + i * w + u, H - 6 * u, w - 2 * u); });
  } else if (d.kind === 'digits') {
    c.fillStyle = '#7cf5c4'; c.shadowColor = '#7cf5c4'; c.shadowBlur = H * 0.04; c.textAlign = 'right';
    c.font = `600 ${H * 0.52}px "Pretendard Variable", Pretendard, monospace`; c.fillText(d.value!, W * 0.76, H * 0.4, W * 0.7);
    c.font = F(H * 0.24); c.textAlign = 'left'; c.fillText(d.unit!, W * 0.79, H * 0.48, W * 0.2);
    c.shadowBlur = 0; c.fillStyle = '#58b894'; const gap = W * 0.05; let px = Math.min(H * 0.17, W * 0.09); c.font = F(px); const w = d.footer!.reduce((s, q) => s + c.measureText(q).width + gap, -gap); if (w > W * 0.9) c.font = F((px *= (W * 0.9) / w)); let X = W * 0.05; d.footer!.forEach(s => { c.fillText(s, X, H * 0.83); X += c.measureText(s).width + gap; });
  } else {
    const n = Math.max(1, d.lines!.length), h = H / (n + 0.6); c.fillStyle = '#d6f5e6'; c.textAlign = 'left';
    c.font = F(Math.min(h * 0.72, H * 0.4)); d.lines!.forEach((s, i) => c.fillText(s, W * 0.05, h * (i + 0.8), W * 0.9));
  }
  c.restore();
}
