import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { derive } from '../src/core/data';
import { load, runner } from './helpers';

// ChatGPT Edu가 만든 패키지를 패키지 밖에서 검사한다. 위치의 차분과 따로 만든 수치 적분으로 비교한다.
const p = load('billiards-mechanics'), call = runner(p), mass: Record<string, [number, number]> = { equal: [0.05, 0.05], unequal: [0.05, 0.065], stationary: [0.05, 0.05], unknown: [0.05, 0.06], wall: [0.05, 0] };
const shot = (mode: string, s: Record<string, number>) => { const pr = p.interaction.presets.find(r => r.id === mode)!; return async (t: number, playing = true) => ((await call('compute', { state: { ...defaults(p.experiment), ...pr.state, ...s, blower: true, playing }, t, wires: [], placements: pr.placements })) as any).outputs; };
const keys = ['pos1X', 'pos1Y', 'pos2X', 'pos2Y'], RAD = Math.PI / 180, W = 0.27, H = 0.195;

test('당구의 역학: 첫 충돌에서 운동량, 에너지, 접촉 거리, 직각 산란', async () => {
  let hits = 0; const h = 1e-5;
  for (const [mode, [m1, m2]] of Object.entries(mass)) if (mode !== 'wall') for (const angle1 of [-8, -3, 2, 6, 10]) for (const speed1 of [0.2, 0.45, 1]) for (const [speed2, angle2] of [[0, 180], [0.3, 180], [0.3, 176]]) for (const [levelX, levelY] of [[0, 0], [0.24, -0.16]]) {
    const at = shot(mode, { speed1, angle1, speed2, angle2, levelX, levelY }), T = (await at(0)).impactTime; if (T === null) continue; hits++;
    const vel = (a: any, b: any) => keys.map(k => (b[k] - a[k]) / h), u = vel(await at(T - 2 * h), await at(T - h)), v = vel(await at(T + h), await at(T + 2 * h)), c = await at(T);
    const K = (q: number[]) => m1 * (q[0] ** 2 + q[1] ** 2) + m2 * (q[2] ** 2 + q[3] ** 2);
    for (const i of [0, 1]) expect(m1 * (v[i] - u[i]) + m2 * (v[i + 2] - u[i + 2])).toBeCloseTo(0, 6);
    expect(K(v) / K(u)).toBeCloseTo(1, 4); expect(Math.hypot(c.pos1X - c.pos2X, c.pos1Y - c.pos2Y)).toBeCloseTo(0.06, 7);
    if (mode === 'stationary' && !levelX) expect(v[0] * v[2] + v[1] * v[3]).toBeCloseTo(0, 4);
  }
  expect(hits).toBeGreaterThan(200);
});
test('당구의 역학: 기울기, 감속, 철선 반사를 넣은 따로 만든 적분과 1 mm 안에서 일치', async () => {
  const dt = 2e-5; let walls = 0;
  for (const mode of ['equal', 'unequal', 'stationary', 'wall']) for (const angle1 of [-6, 4, 25]) for (const [levelX, levelY] of [[0, 0], [0.3, -0.2]]) {
    const s = { speed1: 0.7, angle1, speed2: 0.4, angle2: 178, levelX, levelY }, at = shot(mode, s), solo = mode === 'wall', T = (await at(0)).impactTime, end = (await at(9)).elapsed, [m1, m2] = mass[mode];
    const a = [9.81 * Math.sin(levelX * RAD), 9.81 * Math.sin(levelY * RAD)], v2 = mode === 'stationary' ? 0 : s.speed2, q = [-0.16, 0, 0.12, 0], v = [0.7 * Math.cos(angle1 * RAD), 0.7 * Math.sin(angle1 * RAD), v2 * Math.cos(178 * RAD), v2 * Math.sin(178 * RAD)]; let hit = false, worst = 0; const n = solo ? 2 : 4;
    for (let k = 1; k * dt < Math.min(end, 2.5) - 0.001; k++) {
      for (let i = 0; i < n; i++) { const m = v[i] + (dt / 2) * (a[i % 2] - 0.05 * v[i]); q[i] += dt * m; v[i] += dt * (a[i % 2] - 0.05 * m); const L = i % 2 ? H : W; if (Math.abs(q[i]) > L && q[i] * v[i] > 0) { if (T === null) break; v[i] *= -0.8; walls++; } }
      if (!solo && !hit) { const d = [q[2] - q[0], q[3] - q[1]], r = Math.hypot(d[0], d[1]); if (r < 0.06) { hit = true; const e = [d[0] / r, d[1] / r], j = (2 * ((v[0] - v[2]) * e[0] + (v[1] - v[3]) * e[1])) / (1 / m1 + 1 / m2); v[0] -= (j * e[0]) / m1; v[1] -= (j * e[1]) / m1; v[2] += (j * e[0]) / m2; v[3] += (j * e[1]) / m2; } }
      if (k % 5000 === 0) { const o = await at(k * dt); for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(o[keys[i]] - q[i])); }
    }
    expect(worst, `${mode} ${angle1} ${levelX}`).toBeLessThan(1e-3);
  }
  expect(walls).toBeGreaterThan(10);
});
test('당구의 역학: 어느 방향으로 놓아도 겹치거나 테이블을 벗어나지 않고, 충돌 뒤 3초까지 움직임', async () => {
  let missed = 0, long = 0;
  for (const mode of Object.keys(mass)) for (let angle1 = -180; angle1 <= 180; angle1 += 15) for (const angle2 of [-120, 0, 90, 171]) {
    const at = shot(mode, { speed1: 0.6, angle1, speed2: 0.5, angle2 }), T = (await at(0)).impactTime; if (T === null) missed++; else if ((await at(9)).elapsed - T > 2.99) long++;
    expect((await at(3, false)).pos1X).toBe(-0.16);
    for (let t = 0; t < 4; t += 0.1) { const o = await at(t); for (const [k, l] of [['pos1X', W], ['pos1Y', H], ['pos2X', W], ['pos2Y', H]] as const) if (o[k] !== null) expect(Math.abs(o[k])).toBeLessThanOrEqual(l + 1e-8); if (o.pos2X !== null) expect(Math.hypot(o.pos1X - o.pos2X, o.pos1Y - o.pos2Y)).toBeGreaterThan(0.06 - 1e-8); }
  }
  expect(missed).toBeGreaterThan(20); expect(long).toBeGreaterThan(20);
});
test('당구의 역학: 표가 계산하는 변화율, 각도, 반발계수, 미지 질량을 따로 계산한 값과 비교', () => {
  const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })(), deg = (c: number) => (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
  for (let i = 0; i < 400; i++) {
    const r = Object.fromEntries(['u1x', 'u1y', 'u2x', 'u2y', 'v1x', 'v1y', 'v2x', 'v2y'].map(k => [k, 2 * rnd() - 1])), q: Record<string, number> = { ...r, m1: 0.05, m2: 0.06, trial: 1, launchSetting: 0.5 };
    if (i % 4 === 0) { q.v2x = -q.v1x * 1.3; q.v2y = -q.v1y * 1.3; } if (i % 4 === 1) { q.v2x = q.v1x; q.v2y = q.v1y; }
    q.u1x = Math.abs(q.u1x); q.v1x = i % 2 ? -Math.abs(q.v1x) : q.v1x;
    const d = derive(p.experiment, { id: '', raw: '', values: q }), K = (a: string) => 0.05 * (q[`${a}1x`] ** 2 + q[`${a}1y`] ** 2) + 0.06 * (q[`${a}2x`] ** 2 + q[`${a}2y`] ** 2), P = (a: string, k: string) => 0.05 * q[`${a}1${k}`] + 0.06 * q[`${a}2${k}`], u = Math.hypot(q.u1x, q.u1y), v = Math.hypot(q.v1x, q.v1y), w = Math.hypot(q.v2x, q.v2y);
    const want: Record<string, number> = { energyChangePct: 100 * (K('v') / K('u') - 1), pxChangePct: 100 * (P('v', 'x') / P('u', 'x') - 1), pyChangePct: 100 * (P('v', 'y') / P('u', 'y') - 1), scatterDeg: deg((q.v1x * q.v2x + q.v1y * q.v2y) / v / w), wallSpeedRatio: v / u, wallRestitution: -q.v1x / q.u1x };
    if (i % 2) { want.wallIncidenceDeg = deg(q.u1x / u); want.wallReflectionDeg = deg(-q.v1x / v); }
    if (Math.abs(q.v2x - q.u2x) > 0.021) want.massFromx = (0.05 * (q.u1x - q.v1x)) / (q.v2x - q.u2x);
    for (const [k, x] of Object.entries(want)) expect(Math.abs(d[k]! - x) / Math.max(1, Math.abs(x)), `${k} ${i} ${d[k]} ${x}`).toBeLessThan(k.endsWith('Deg') ? 0.02 : 1e-6);
  }
});
