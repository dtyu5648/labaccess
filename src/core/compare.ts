/** Exit Check를 볼 때마다 결과를 짧게 남겨, 기록을 고치기 전과 고친 뒤를 비교한다. 점검 규칙은 여기서 다시 판단하지 않는다. */
export type Can = 'yes' | 'partial' | 'no';
export interface Snap { sig: string; version: string; at: number; n: number; analyses: { id: string; label: string; state: Can }[]; todo: { rule: string; title: string }[] }
export interface Seen { now: Snap; before?: Snap }
export interface Diff { up: { label: string; from: Can; to: Can }[]; down: { label: string; from: Can; to: Can }[]; solved: string[]; added: string[]; left: number; from: number; to: number }
const LEVEL: Record<Can, number> = { no: 0, partial: 1, yes: 2 };

/** 기록이 같은지 보는 짧은 표시. 줄의 이름(id)은 다시 가져오면 바뀌므로 넣지 않는다. */
export function sigOf(rows: { values: Record<string, unknown>; bad?: Record<string, string> }[]): string {
  let h = 0x811c9dc5; const s = JSON.stringify(rows.map(r => [Object.keys(r.values).sort().map(k => [k, r.values[k] ?? null]), r.bad ?? null])); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return `${rows.length}:${h.toString(36)}`;
}
/** 기록이 달라졌을 때만 지난 결과를 '전'으로 넘긴다. 바뀐 것이 없으면 그대로 돌려준다. */
export function next(seen: Seen | undefined, now: Snap): Seen | undefined {
  if (!now.n) return undefined; if (!seen || seen.now.version !== now.version) return { now }; return seen.now.sig === now.sig ? seen : { now, before: seen.now };
}
export function diff({ before, now }: Seen): Diff | null {
  if (!before) return null; const moved = now.analyses.flatMap(a => { const b = before.analyses.find(q => q.id === a.id); return b && b.state !== a.state ? [{ label: a.label, from: b.state, to: a.state }] : []; }), had = new Set(before.todo.map(q => q.rule)), has = new Set(now.todo.map(q => q.rule));
  return { up: moved.filter(q => LEVEL[q.to] > LEVEL[q.from]), down: moved.filter(q => LEVEL[q.to] < LEVEL[q.from]), solved: before.todo.filter(q => !has.has(q.rule)).map(q => q.title), added: now.todo.filter(q => !had.has(q.rule)).map(q => q.title), left: now.todo.filter(q => had.has(q.rule)).length, from: before.n, to: now.n };
}
/** 가장 먼저 읽을 한 문장. */
export function headline(d: Diff): string {
  const all = d.up.filter(q => q.to === 'yes').length, better = d.up.length - all;
  if (d.down.length) return `분석 ${d.down.length}개가 전보다 어려워졌습니다.${d.up.length ? ` 나아진 분석은 ${d.up.length}개입니다.` : ''}`;
  if (all) return `분석 ${all}개를 이제 할 수 있습니다.${better ? ` 분석 ${better}개는 일부만 할 수 있게 됐습니다.` : ''}`;
  if (better) return `분석 ${better}개를 일부만 할 수 있게 됐습니다.`;
  if (d.solved.length || d.added.length) return d.added.length ? `새로 확인할 것이 ${d.added.length}개 생겼습니다.` : `확인할 것 ${d.solved.length}개를 해결했습니다.`;
  return '기록은 바뀌었지만 점검 결과는 그대로입니다.';
}
