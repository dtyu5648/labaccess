import { expect, test } from 'vitest';
import { diff, headline, next, sigOf, type Can, type Snap } from '../src/core/compare';

const snap = (sig: string, states: Can[], todo: string[] = [], o: Partial<Snap> = {}): Snap => ({ sig, version: '1', at: 0, n: 3, analyses: states.map((state, i) => ({ id: `a${i}`, label: `분석 ${i}`, state })), todo: todo.map(rule => ({ rule, title: `제목 ${rule}` })), ...o });
test('기록이 달라졌을 때만 전과 후를 나눈다', () => {
  const a = next(undefined, snap('1', ['no'], ['r']))!; expect(diff(a)).toBeNull(); expect(next(a, snap('1', ['no'], ['r'], { at: 9 }))).toBe(a);
  const b = next(a, snap('2', ['yes']))!; expect(b.before!.sig).toBe('1'); expect(next(b, snap('2', ['yes']))).toBe(b); expect(next(b, snap('3', ['yes']))!.before!.sig).toBe('2');
  expect(next(b, snap('4', ['yes'], [], { version: '2' }))!.before).toBeUndefined(); expect(next(b, snap('0', [], [], { n: 0 }))).toBeUndefined();
});
test('나아진 것, 나빠진 것, 해결한 것과 새로 생긴 것을 나눈다', () => {
  const d = diff({ before: snap('1', ['no', 'partial', 'yes', 'yes'], ['r', 's']), now: snap('2', ['yes', 'yes', 'yes', 'partial'], ['s', 't']) })!;
  expect(d.up.map(q => q.label)).toEqual(['분석 0', '분석 1']); expect(d.down.map(q => q.label)).toEqual(['분석 3']); expect(d).toMatchObject({ solved: ['제목 r'], added: ['제목 t'], left: 1 });
  const say = (a: Can[], b: Can[], x: string[] = [], y: string[] = []) => headline(diff({ before: snap('1', a, x), now: snap('2', b, y) })!);
  expect(say(['no', 'no'], ['yes', 'partial'])).toBe('분석 1개를 이제 할 수 있습니다. 분석 1개는 일부만 할 수 있게 됐습니다.'); expect(say(['yes'], ['no'])).toContain('어려워졌습니다'); expect(say(['yes'], ['yes'], ['r'])).toBe('확인할 것 1개를 해결했습니다.'); expect(say(['yes'], ['yes'], ['r'], ['r'])).toContain('그대로');
});
test('같은 기록을 다시 가져와도 같은 표시가 나온다', () => {
  expect(sigOf([{ values: { a: 1, b: null } }])).toBe(sigOf([{ values: { b: null, a: 1 } }])); expect(sigOf([{ values: { a: 1 } }])).not.toBe(sigOf([{ values: { a: 2 } }])); expect(sigOf([{ values: { a: null } }])).not.toBe(sigOf([{ values: { a: null }, bad: { a: '약 3' } }]));
});
