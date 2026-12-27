import { evaluate } from './expr';
import type { Column, Dataset, Experiment, Row } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  const first = s.slice(0, s.search(/[\r\n]|$/)), sep = first.includes('\t') ? '\t' : !first.includes(',') && first.includes(';') ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== ''));
}
export const toNumber = (s: string): number | null => {
  const t = s.replace(/\s/g, '').replace(/^([+-]?\d{1,3})(,\d{3})+(?=\.|$)/, m => m.replace(/,/g, ''));
  if (t === '') return null;
  const n = Number(t); return Number.isFinite(n) ? n : null;
};
const norm = (s: string) => s.toLowerCase().replace(/[\s_()[\].-]/g, '');
export interface Mapping { col: number; unit: string }

/** 머리글에서 열과 단위를 추측한다. 최종 확인은 사용자가 한다. */
export function guessMapping(head: string[], cols: Column[]): Record<string, Mapping> {
  const out: Record<string, Mapping> = {}; const used = new Set<number>();
  for (const pass of [0, 1, 2]) for (const c of cols) {
    if (out[c.id]) continue;
    const units = [c.unit ?? '', ...Object.keys(c.altUnits ?? {})].filter(Boolean).sort((a, b) => b.length - a.length);
    const names = [c.id, c.label].map(norm);
    const i = head.findIndex((h, k) => {
      if (used.has(k)) return false; const n = norm(h);
      return pass === 0 ? names.includes(n) || units.some(u => names.some(m => n === m + norm(u))) : pass === 1 ? names.some(m => m.length > 1 && n.startsWith(m)) : c.label.split(/\s+/).some(w => w.length > 1 && n.includes(norm(w))); // 마지막에는 낱말 하나만 같아도 후보로 본다.
    });
    if (i < 0) continue;
    used.add(i);
    const h = head[i], u = units.find(u => new RegExp(`[\\s_(\\[]${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[)\\]]?$`, 'i').test(h));
    out[c.id] = { col: i, unit: u ?? c.unit ?? '' };
  }
  return out;
}
export function mapRows(body: string[][], cols: Column[], map: Record<string, Mapping>): { rows: Row[]; bad: number } {
  let bad = 0;
  const rows = body.map(r => {
    const values: Row['values'] = {}, odd: Record<string, string> = {};
    for (const c of cols) {
      const m = map[c.id]; if (!m || m.col < 0) { values[c.id] = null; continue; }
      const cell = r[m.col] ?? '', v = toNumber(cell);
      if (v === null && cell !== '') { bad++; odd[c.id] = cell.slice(0, 40); }
      values[c.id] = v === null ? null : m.unit && m.unit !== c.unit ? Number((v * (c.altUnits?.[m.unit] ?? 1)).toPrecision(12)) : v;
    }
    return { id: uid(), values, raw: r.join(','), ...(Object.keys(odd).length && { bad: odd }) };
  });
  return { rows, bad };
}
/** 파생값을 더한다. 계산할 수 없으면 null로 둔다. */
export function derive(x: Experiment, row: Row): Record<string, number | null> {
  const v: Record<string, number | null> = { ...row.values };
  for (const c of x.columns) if (v[c.id] === undefined) v[c.id] = null;
  for (const d of x.derived ?? []) {
    try {
      const vars = Object.fromEntries(Object.entries(v).filter(([, n]) => n !== null));
      const n = evaluate(d.expr, vars); v[d.id] = typeof n === 'number' && Number.isFinite(n) ? n : null;
    } catch { v[d.id] = null; }
  }
  return v;
}
const cell = (s: unknown) => { let t = s === null || s === undefined ? '' : String(s); if (/^[=+@\t\r]/.test(t) || (/^-/.test(t) && !Number.isFinite(Number(t)))) t = `'${t}`; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const csv = (rows: unknown[][]) => '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n');
export function datasetCSV(x: Experiment, d: Dataset) {
  const cs = x.columns, ds = x.derived ?? [], u = (c: { id: string; unit?: string }) => (c.unit ? `${c.id}_${c.unit}` : c.id);
  return csv([['dataset_kind', ...cs.map(u), ...ds.map(u), 'edited', 'original_row'],
    ...d.rows.map(r => { const v = derive(x, r); return [d.kind, ...cs.map(c => v[c.id]), ...ds.map(c => v[c.id]), r.edited ? 'yes' : '', r.raw]; })]);
}
export function download(name: string, data: BlobPart, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const PRE: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
const SI = new Set(['Hz', 'V', 'A', 'Ω', 'H', 'F', 's', 'W', 'Pa', 'J', 'N']);
export function fmt(v: unknown, unit = '', digits = 4): string {
  digits = Math.min(12, Math.max(1, Math.round(digits) || 1));
  if (typeof v === 'boolean') return v ? '켜짐' : '꺼짐';
  if (typeof v !== 'number') return v === null || v === undefined ? '—' : String(v);
  if (!Number.isFinite(v)) return '—';
  if (v !== 0 && SI.has(unit) && !(unit === 's' && Math.abs(v) >= 1)) { // 1.5 ks처럼 쓰지 않는다
    const [k, p] = PRE.find(([k]) => Math.abs(v) >= k * 0.99999) ?? PRE[PRE.length - 1]; return `${Number((v / k).toPrecision(digits))} ${p}${unit}`; }
  const n = Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-4) ? v.toExponential(digits - 1) : String(Number(v.toPrecision(digits)));
  return unit ? `${n} ${unit}` : n;
}

/** 앞말의 받침에 맞는 조사를 붙인다. josa('측정값', '으로', '로') → '측정값으로'. 한글로 끝나지 않아 알 수 없으면 '이(가)'처럼 둘 다 적는다. */
export function josa(word: string, closed: string, open: string): string {
  const c = (word.replace(/\s*\([^)]*\)\s*$/, '').at(-1) ?? '').charCodeAt(0) - 0xac00; if (!(c >= 0 && c < 11172)) return `${word}${closed === '으로' ? '(으)로' : `${closed}(${open})`}`;
  const end = c % 28; return word + (end && !(closed === '으로' && end === 8) ? closed : open); // '실험실로'처럼 ㄹ 받침 뒤에는 '로'를 쓴다.
}
