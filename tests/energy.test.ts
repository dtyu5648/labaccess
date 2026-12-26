// ChatGPT Edu가 만든 "에너지의 모습"을 패키지 밖에서 따로 짠 오일러 적분과 비교하고, 냉각 → 물 → 추로 이어지는 분석이 넣은 값을 되찾는지 본다.
import { expect, test } from 'vitest';
import { defaults } from '../src/core/control';
import { derive } from '../src/core/data';
import { exitCheck, screen } from '../src/core/exit';
import { scoped } from '../src/core/library-scope';
import { manualOf, measuredPairs, runMany, scenariosOf } from '../src/core/whatif';
import { load, runner } from './helpers';

const p = load('energy-calorimetry'), call = runner(p), HEAT = [['psu.plus', 'cal.plus'], ['psu.minus', 'cal.minus'], ['aux.plus', 'cal.stirPlus'], ['aux.minus', 'cal.stirMinus']], COOL = HEAT.slice(2);
type V = Record<string, number>;
/** 전류 제한이 걸린 6.8 Ω 열선(1 K에 0.2%)과 뉴턴 냉각 */
const euler = (q: { vol: number; mass?: number; c?: number; I?: number; V?: number; room: number; start: number; k: number; sec: number; on: boolean }) => {
  const dt = 0.01, C = 160 + (q.vol / 1000) * 4182 + ((q.mass ?? 0) / 1000) * (q.c ?? 900); let T = q.start, E = 0;
  for (let i = 0, n = Math.round(q.sec / dt); i < n; i++) { const R = 6.8 * (1 + 0.002 * (T - q.room)), a = Math.min(q.I ?? 2, (q.V ?? 14) / R), P = q.on ? a * a * R : 0; T += (dt * (P - q.k * (T - q.room))) / C; E += P * dt; } return { T, E };
};
const out = async (o: V | object, sec: number, vol: number, wires = HEAT, place = {}) => ((await call('compute', { state: { ...defaults(p.experiment), power: true, cc: true, voltLimit: 14, ampLimit: 2, meterOn: true, stirPulse: 5, waitSec: 600, running: true, dose: vol - 500, ...o }, t: sec / 10, wires, placements: { pourA: 'waterA', pourB: 'waterB', ...(vol > 500 && { pourExtra: 'waterExtra' }), lidSeat: 'lid', probeSeat: 'probe', ...place } })) as any).outputs;

test('에너지의 모습: 3D의 온도와 공급 에너지가 따로 짠 적분과 같다', async () => {
  for (const vol of [500, 600]) for (const I of [1, 2, 3]) for (const s of [0, 1]) for (const lid of [0, 1]) for (const sec of [300, 1200]) {
    const o = await out({ ampLimit: I, phase: s ? 'sample' : 'heat' }, sec, vol, HEAT, { ...(s && { sampleWell: 'sample' }), lidSeat: lid ? 'lid' : '' }), r = euler({ vol, mass: 50 * s, I, room: 20, start: 20, k: lid ? 0.5 : 1.75, sec, on: true });
    expect(Math.abs(o.thermometer - r.T)).toBeLessThan(0.0101); expect(Math.abs(o.energy / r.E - 1)).toBeLessThan(5e-4);
  }
});
test('에너지의 모습: What-if 네 가지가 조건의 끝까지 따로 짠 적분과 같다', async () => {
  let n = 0;
  for (const run of ['heat', 'sampleHeat', 'cool']) for (const w of scenariosOf(scoped(p, run).x, run)) {
    const m = manualOf(w), list: V[] = [m]; for (const i of w.inputs) list.push({ ...m, [i.id]: i.min }, { ...m, [i.id]: i.max }); const got = await runMany(call as any, p.experiment, w, run, list);
    list.forEach((v, j) => { const r = euler({ vol: v.volume, mass: v.mass, c: v.specificHeat, I: v.current, V: v.voltage, room: v.room, start: v.start, k: v.loss ?? 0.5, sec: v.seconds, on: run !== 'cool' }), g = got[j].results, k = `${w.id} ${JSON.stringify(v)}`; n++; expect(got[j].ok, k).toBe(true); expect(Math.abs(g.temperature! - r.T), k).toBeLessThan(1e-3); if ('energy' in g) expect(Math.abs(g.energy! - r.E), k).toBeLessThan(0.5); if ('lossRate' in g) expect(Math.abs(g.lossRate! - (v.loss ?? 0.5) * (r.T - v.room)), k).toBeLessThan(2e-3); });
  }
  expect(n).toBeGreaterThan(40);
});
test('에너지의 모습: 냉각, 물, 추로 이어지는 분석이 넣은 추의 비열을 불확도 안에서 되찾는다', async () => {
  const series = async (o: object, end: number, w = HEAT, pl = {}) => { const a: V[] = []; for (let s = 0; s <= end; s += 30) { const q = await out(o, s, 600, w, pl); a.push({ time: s, water: 600, startTemp: q.initialReading, temp: q.thermometer, volts: q.voltage, amps: q.current, roomTemp: 20 }); } return a; }, D = (v: V) => derive(p.experiment, { id: '', raw: '', values: v }) as V;
  const heat = await series({ phase: 'heat' }, 540), cool = await series({ phase: 'cool', power: false, coolStart: heat.at(-1)!.temp }, 300, COOL), y = cool.slice(1).map(q => [q.time, Math.log((q.temp - 20) / (q.startTemp - 20))]), coolDecay = -y.reduce((a, [t, l]) => a + t * l, 0) / y.reduce((a, [t]) => a + t * t, 0);
  const caps = heat.filter(q => q.temp - q.startTemp >= 2).map(q => D({ ...q, coolDecay }).correctedWaterCapacity), C = Math.round(caps.reduce((a, b) => a + b) / caps.length); expect(Math.abs(C - 2669)).toBeLessThan(20);
  const rows = (await series({ phase: 'sample' }, 540, HEAT, { sampleWell: 'sample' })).map((v, i) => ({ id: `${i}`, raw: '', values: { ...v, sampleGrams: 50, correctedBaseline: C, baselineWater: 600, lossKInput: Number((coolDecay * C).toFixed(3)) } })), { x, rules } = scoped(p, 'sampleHeat'), pre = screen(x, rules, rows as any), nom = await call('nominal', { analysis: x.analysis, run: 'sampleHeat' }), fit = await call('fit', { analysis: x.analysis, points: pre.points, run: 'sampleHeat' });
  expect(Math.abs(fit.params.sampleC - 900)).toBeLessThan(62); // 62: 0.01 °C 눈금에서 나오는 불확도 (패키지 README, 1σ)
  expect(exitCheck(x, rules, rows as any, fit, nom, pre).findings.filter(f => ['missing', 'error', 'impossible', 'format', 'check'].includes(f.status))).toEqual([]);
  const w = scenariosOf(x, 'sampleHeat')[0], q = measuredPairs(x, w, rows as any).at(-1)!, [o] = await runMany(call as any, x, w, 'sampleHeat', [{ ...manualOf(w), ...q.inputs }]); expect(Math.abs(q.results.temperature! - o.results.temperature!)).toBeLessThan(0.02);
});
test('스스로 확인할 수 없는 안내 단계는 done이 없어도 된다', () => { expect(p.interaction.guide.filter(g => g.done === undefined).map(g => g.id)).toContain('zeroRow'); });
