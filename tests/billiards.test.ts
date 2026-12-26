import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { load, runner } from './helpers';

// ChatGPT Edu가 만든 패키지를 패키지 밖에서 검사한다. 위치의 차분으로 속도를 구해 보존 법칙과 비교한다.
test('당구의 역학: 충돌 전후 운동량, 에너지, 접촉 거리, 직각 산란', async () => {
  const p = load('billiards-mechanics'), call = runner(p), mass: Record<string, [number, number]> = { equal: [0.05, 0.05], unequal: [0.05, 0.065], stationary: [0.05, 0.05], unknown: [0.05, 0.06] };
  for (const [mode, [m1, m2]] of Object.entries(mass)) for (const offset of [-0.7, -0.3, 0.3, 0.5, 0.8]) for (const speed1 of [0.2, 0.45, 1]) {
    const pr = p.interaction.presets.find(r => r.id === mode)!, h = 0.0016 / speed1;
    const at = async (t: number) => ((await call('compute', { state: { ...defaults(p.experiment), ...pr.state, offset, speed1, blower: true, playing: true }, t, wires: [], placements: pr.placements })) as any).outputs;
    const T = (await at(0)).impactTime, keys = ['pos1X', 'pos1Y', 'pos2X', 'pos2Y'], vel = (a: any, b: any) => keys.map(k => (b[k] - a[k]) / h);
    const u = vel(await at(T - 2 * h), await at(T - h)), v = vel(await at(T + h), await at(T + 2 * h)), K = (q: number[]) => m1 * (q[0] ** 2 + q[1] ** 2) + m2 * (q[2] ** 2 + q[3] ** 2), c = await at(T);
    for (const i of [0, 1]) expect(m1 * (v[i] - u[i]) + m2 * (v[i + 2] - u[i + 2])).toBeCloseTo(0, 10);
    expect(K(v) / K(u)).toBeCloseTo(1, 9); expect(Math.hypot(c.pos1X - c.pos2X, c.pos1Y - c.pos2Y)).toBeCloseTo(0.06, 10);
    if (mode === 'stationary') expect(v[0] * v[2] + v[1] * v[3]).toBeCloseTo(0, 10);
  }
});
