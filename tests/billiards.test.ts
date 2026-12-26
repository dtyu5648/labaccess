import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { load, runner } from './helpers';

// ChatGPT Edu가 만든 패키지를 패키지 밖에서 검사한다. 위치의 차분으로 속도를 구해 보존 법칙과 비교한다.
const p = load('billiards-mechanics'), call = runner(p), mass: Record<string, [number, number]> = { equal: [0.05, 0.05], unequal: [0.05, 0.065], stationary: [0.05, 0.05], unknown: [0.05, 0.06], wall: [0.05, 0] };
const shot = (mode: string, s: Record<string, number>) => { const pr = p.interaction.presets.find(r => r.id === mode)!; return async (t: number, playing = true) => ((await call('compute', { state: { ...defaults(p.experiment), ...pr.state, ...s, blower: true, playing }, t, wires: [], placements: pr.placements })) as any).outputs; };
const keys = ['pos1X', 'pos1Y', 'pos2X', 'pos2Y'], RAD = Math.PI / 180;

test('당구의 역학: 충돌 전후 운동량, 에너지, 접촉 거리, 직각 산란', async () => {
  let hits = 0;
  for (const [mode, [m1, m2]] of Object.entries(mass)) if (mode !== 'wall') for (const angle1 of [-8, -3, 2, 6, 10]) for (const speed1 of [0.2, 0.45, 1]) for (const [speed2, angle2] of [[0, 180], [0.3, 180], [0.3, 176]]) {
    const at = shot(mode, { speed1, angle1, speed2, angle2 }), T = (await at(0)).impactTime; if (T === null) continue; hits++;
    const h = 0.0016 / speed1, vel = (a: any, b: any) => keys.map(k => (b[k] - a[k]) / h), u = vel(await at(T - 2 * h), await at(T - h)), v = vel(await at(T + h), await at(T + 2 * h)), c = await at(T);
    const K = (q: number[]) => m1 * (q[0] ** 2 + q[1] ** 2) + m2 * (q[2] ** 2 + q[3] ** 2);
    expect(u[0]).toBeCloseTo(speed1 * Math.cos(angle1 * RAD), 9); expect(u[1]).toBeCloseTo(speed1 * Math.sin(angle1 * RAD), 9);
    for (const i of [0, 1]) expect(m1 * (v[i] - u[i]) + m2 * (v[i + 2] - u[i + 2])).toBeCloseTo(0, 10);
    expect(K(v) / K(u)).toBeCloseTo(1, 9); expect(Math.hypot(c.pos1X - c.pos2X, c.pos1Y - c.pos2Y)).toBeCloseTo(0.06, 10);
    if (mode === 'stationary') expect(v[0] * v[2] + v[1] * v[3]).toBeCloseTo(0, 10);
  }
  expect(hits).toBeGreaterThan(100);
});
test('당구의 역학: 어느 방향으로 놓아도 겹치거나 테이블을 벗어나지 않고, 놓기 전에는 제자리', async () => {
  let missed = 0;
  for (const mode of Object.keys(mass)) for (let angle1 = -180; angle1 <= 180; angle1 += 15) for (const angle2 of [-120, 0, 90, 171]) {
    const at = shot(mode, { speed1: 0.6, angle1, speed2: 0.5, angle2 }); if ((await at(0)).impactTime === null) missed++;
    expect((await at(3, false)).pos1X).toBe(-0.16);
    for (let t = 0; t < 2.5; t += 0.05) { const o = await at(t); for (const [k, l] of [['pos1X', 0.27], ['pos1Y', 0.195], ['pos2X', 0.27], ['pos2Y', 0.195]] as const) if (o[k] !== null) expect(Math.abs(o[k])).toBeLessThanOrEqual(l + 1e-9); if (o.pos2X !== null) expect(Math.hypot(o.pos1X - o.pos2X, o.pos1Y - o.pos2Y)).toBeGreaterThan(0.06 - 1e-9); }
  }
  expect(missed).toBeGreaterThan(20);
});
