import { derive, fmt } from './data';
import { evaluate } from './expr';
import type { Experiment, Row, WhatIf, WhatIfInput } from './types';

export const MODEL_ID = '@model';
export interface Outcome { ok: boolean; results: Record<string, number | null>; curve?: { x: number; y: number }[]; note?: string; error?: string }
export type Dir = 'up' | 'down' | 'same' | 'none';
export interface Trial {
  id: string; at: number; scenario: string; mode: 'manual' | 'free'; question: string; guess: { result: string; dir: Dir };
  values: Record<string, number>; results: Record<string, number | null>; base: Record<string, number | null>; outside: string[]; review: string;
}
/** 패키지가 정한 탐구. 없으면 추정용 모델이 있는 실험에 한해 이론 곡선을 바꿔 보는 탐구를 만든다. */
export function scenariosOf(x: Experiment, run: string): WhatIf[] {
  const own = (x.whatIf ?? []).filter(w => !w.runs?.length || w.runs.includes(run)); if (own.length) return own;
  const a = x.analysis; if (!a) return [];
  const u = (id: string) => x.columns.find(c => c.id === id) ?? x.derived?.find(d => d.id === id);
  const c = a.candidates, r = Number(((c.scale === 'log' ? Math.sqrt(c.min * c.max) : (c.min + c.max) / 2)).toPrecision(3));
  return [{
    id: MODEL_ID, label: '이론 곡선 바꿔 보기', question: '모델의 값이 달라지면 곡선은 어떻게 달라질까?',
    inputs: a.parameters.map(p => ({ id: p.id, label: p.label, unit: p.unit, min: p.min, max: p.max, step: Number(((p.max - p.min) / 200).toPrecision(2)), manual: p.init })),
    // 바꾼 매개변수를 결과로 다시 보여 주면 아무것도 알려 주지 않는다. 곡선 위의 값과, 매개변수로 만드는 값만 결과로 삼는다.
    results: [{ id: '@y', label: `${u(a.y)?.label ?? a.y} (${u(a.x)?.label ?? a.x} ${fmt(r, u(a.x)?.unit ?? '')}일 때)`, unit: u(a.y)?.unit }, ...a.targets.filter(t => !a.parameters.some(p => p.id === t.id)).map(t => ({ id: t.id, label: t.label, unit: t.unit }))], curve: { x: u(a.x)?.label ?? a.x, y: u(a.y)?.label ?? a.y, xUnit: u(a.x)?.unit, yUnit: u(a.y)?.unit },
    assumptions: x.model.assumptions, limits: x.model.limits,
  }];
}
export const manualOf = (w: WhatIf) => Object.fromEntries(w.inputs.map(i => [i.id, i.manual]));
/** 모델을 확인한 범위를 벗어난 조건의 이름. */
export const outsideOf = (w: WhatIf, v: Record<string, number>) => w.inputs.filter(i => { const [a, b] = i.valid ?? [i.min, i.max]; return !(v[i.id] >= a - 1e-9 && v[i.id] <= b + 1e-9); }).map(i => i.label);
export const fit01 = (i: WhatIfInput, v: number) => (i.scale === 'log' ? Math.log(v / i.min) / Math.log(i.max / i.min) : (v - i.min) / (i.max - i.min));
export const from01 = (i: WhatIfInput, q: number) => { const v = i.scale === 'log' ? i.min * (i.max / i.min) ** q : i.min + (i.max - i.min) * q; return clampStep(i, v); };
export const clampStep = (i: WhatIfInput, v: number) => Math.min(i.max, Math.max(i.min, Number((Math.round(v / i.step) * i.step).toPrecision(10))));

type Call = <T = any>(method: string, args?: unknown, limit?: number) => Promise<T>;
/** 격리 환경에서 온 값이라 숫자만 골라 받는다. */
export async function runMany(call: Call, x: Experiment, w: WhatIf, run: string, list: Record<string, number>[]): Promise<Outcome[]> {
  const raw = await call<any[]>('explore', { id: w.id, list, run, ...(w.id === MODEL_ID && { analysis: x.analysis }) }, 8000);
  if (!Array.isArray(raw) || raw.length !== list.length) throw new Error('탐구 계산이 결과를 돌려주지 않았습니다.');
  return raw.map(r => {
    const results = Object.fromEntries(w.results.map(q => { const v = r?.results?.[q.id]; return [q.id, typeof v === 'number' && Number.isFinite(v) ? v : null]; }));
    const curve = Array.isArray(r?.curve) ? r.curve.slice(0, 600).filter((p: any) => typeof p?.x === 'number' && typeof p?.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y)).map((p: any) => ({ x: p.x, y: p.y })) : undefined;
    return { ok: r?.ok === true && Object.values(results).some(v => v !== null), results, curve, note: r?.note ? String(r.note).slice(0, 200) : undefined, error: r?.error ? String(r.error).slice(0, 200) : undefined };
  });
}
/** 가설과 견준 결과. 1% 안의 변화는 거의 그대로라고 본다. */
/** 두 값의 차. 계산기의 끝자리에서만 다른 값은 같은 값으로 본다. */
export const gap = (from: number, to: number) => (Math.abs(to - from) <= 1e-9 * Math.max(Math.abs(from), Math.abs(to)) ? 0 : to - from);
export function direction(base: number | null, now: number | null): Dir | null {
  if (base === null || now === null) return null; const d = now - base, s = Math.max(Math.abs(base), Math.abs(now));
  return s === 0 || Math.abs(d) <= 0.01 * s ? 'same' : d > 0 ? 'up' : 'down';
}
export interface Pair { row: Row; line: number; inputs: Record<string, number>; results: Record<string, number | null> }
/** 실측 줄을 탐구의 조건과 결과로 옮긴다. 패키지가 match를 적었을 때만 한다. */
export function measuredPairs(x: Experiment, w: WhatIf, rows: Row[]): Pair[] {
  const m = w.match; if (!m) return [];
  return rows.flatMap((row, i) => {
    const v = derive(x, row), env = Object.fromEntries(Object.entries(v).filter(([, n]) => n !== null)), get = (e: string) => { try { const n = evaluate(e, env); return typeof n === 'number' && Number.isFinite(n) ? n : null; } catch { return null; } }, inputs: Record<string, number> = {};
    for (const [k, c] of Object.entries(m.inputs)) { const n = get(c); if (n === null) return []; inputs[k] = n; }
    const results = Object.fromEntries(Object.entries(m.results).map(([k, c]) => [k, get(c)]));
    return Object.values(results).some(n => n !== null) ? [{ row, line: i + 1, inputs, results }] : [];
  });
}
