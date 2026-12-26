// 당구 What-if의 결과를 따로 짠 식과 비교한다. 패키지는 벡터로, 여기서는 운동량과 반발계수의 연립방정식을 직접 풀어 계산한다.
import { expect, test } from 'vitest';
import { scoped } from '../src/core/library-scope';
import type { Row } from '../src/core/types';
import { manualOf, measuredPairs, runMany, scenariosOf } from '../src/core/whatif';
import { load, runner } from './helpers';

const p = load('billiards-mechanics'), call = runner(p) as any, RAD = Math.PI / 180;
/** 원판 1은 +x로 u1, 원판 2는 −x로 u2. 중심선은 +x에서 q도. 접선 성분은 그대로이고 법선 성분만 바뀐다. */
const pair = (m1: number, m2: number, u1: number, u2: number, q: number, e: number) => {
  const c = Math.cos(q * RAD), s = Math.sin(q * RAD), a = u1 * c, b = -u2 * c, A = (m1 * a + m2 * b - m2 * e * (a - b)) / (m1 + m2), B = A + e * (a - b), t1 = -u1 * s, t2 = u2 * s;
  const v1 = [A * c - t1 * s, A * s + t1 * c], v2 = [B * c - t2 * s, B * s + t2 * c]; return { v1, v2 };
};
const near = (a: number, b: number, w: string) => expect(Math.abs(a - b), w).toBeLessThan(1e-9 * Math.max(1, Math.abs(b)));
for (const run of ['equal', 'unequal', 'stationary', 'unknown']) test(`${run}: 조건 전체에서 따로 푼 충돌과 같다`, async () => {
  const x = scoped(p, run).x;
  for (const w of scenariosOf(x, run)) {
    const m = manualOf(w), list: Record<string, number>[] = [m]; for (const i of w.inputs) for (const f of [0, 0.25, 0.5, 0.75, 1]) list.push({ ...m, [i.id]: i.min + f * (i.max - i.min) }); list.push(Object.fromEntries(w.inputs.map(i => [i.id, i.min + 0.37 * (i.max - i.min)])));
    const out = await runMany(call, x, w, run, list); list.forEach((v, n) => {
      const u2 = v.u2 ?? { stationary: 0, unknown: 0.25 }[run] ?? 0.35, { v1, v2 } = pair(v.m1, v.m2, v.u1, u2, v.angle, v.e), r = out[n].results, k = JSON.stringify(v), s1 = Math.hypot(...v1), s2 = Math.hypot(...v2), K = v.m1 * v.u1 ** 2 + v.m2 * u2 ** 2; expect(out[n].ok, k).toBe(true);
      near(r.v1Speed!, s1, k); near(r.v2Speed!, s2, k); near(r.energyRatio!, (v.m1 * s1 ** 2 + v.m2 * s2 ** 2) / K, k); if (v.e === 1) near(r.energyRatio!, 1, k);
      if ('pAfter' in r) { near(r.pBefore!, Math.abs(v.m1 * v.u1 - v.m2 * u2), k); near(r.pAfter!, r.pBefore!, k); } else { const d = Math.exp(-(v.k ?? 0.05)); near(r.speedAt1s1!, s1 * d, k); near(r.speedAt1s2!, s2 * d, k); }
    });
  }
});
test('wall: 법선 성분만 반발계수배가 된다', async () => {
  const x = scoped(p, 'wall').x, w = scenariosOf(x, 'wall')[0], list = [0, 15, 40, 75].flatMap(angle => [0, 0.5, 1].map(e => ({ ...manualOf(w), angle, e }))), out = await runMany(call, x, w, 'wall', list);
  list.forEach((v: any, n) => { const a = v.u1 * Math.cos(v.angle * RAD) * v.e, b = v.u1 * Math.sin(v.angle * RAD), r = out[n].results; near(r.v1Speed!, Math.hypot(a, b), 'v'); near(r.energyRatio!, (a * a + b * b) / v.u1 ** 2, 'E'); if (Math.hypot(a, b) > 1e-9) expect(r.reflectionAngle).toBeCloseTo(Math.atan2(b, a) / RAD, 5); });
});
test('실측 줄을 같은 조건의 탐구로 옮기면 충돌 결과가 돌아온다', async () => {
  for (const run of ['stationary', 'unknown']) {
    const x = scoped(p, run).x, w = scenariosOf(x, run)[0], u2 = run === 'unknown' ? 0.25 : 0, turn = 20 * RAD, rot = ([a, b]: number[]) => [a * Math.cos(turn) - b * Math.sin(turn), a * Math.sin(turn) + b * Math.cos(turn)], { v1, v2 } = pair(0.05, 0.06, 0.6, u2, 35, 1), U1 = rot([0.6, 0]), U2 = rot([-u2, 0]), V1 = rot(v1), V2 = rot(v2);
    const row: Row = { id: 'a', raw: '', values: { m1: 0.05, m2: 0.06, u1x: U1[0], u1y: U1[1], u2x: U2[0], u2y: U2[1], v1x: V1[0], v1y: V1[1], v2x: V2[0], v2y: V2[1] } }, [q] = measuredPairs(x, w, [row]); expect(q.inputs.angle).toBeCloseTo(35, 5); expect(q.inputs.u1).toBeCloseTo(0.6, 9);
    const [o] = await runMany(call, x, w, run, [{ ...manualOf(w), ...q.inputs }]); for (const k of Object.keys(q.results)) expect(q.results[k], `${run} ${k}`).toBeCloseTo(o.results[k]!, 5);
  }
});
