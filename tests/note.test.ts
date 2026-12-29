// 기록의 문제가 아닌 것(나중에 계산해 넣을 값, 매뉴얼에 없는 추가 측정)을 경고와 섞지 않는지 본다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { exitCheck, screen } from '../src/core/exit';
import { scoped } from '../src/core/library-scope';
import { parsePkg } from '../src/core/pkg';
import { load } from './helpers';

const files = (id: string) => { const root = join(__dirname, '../packages', id), out: Record<string, Uint8Array> = {}, walk = (d: string, p = '') => readdirSync(d).forEach(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f), `${p}${f}/`) : (out[p + f] = new Uint8Array(readFileSync(join(d, f)))))); walk(root); return out; };
/** 공개한 패키지는 그대로 두고, 읽어 들인 사본에만 새 표시를 붙인다. */
const edited = (id: string, f: (x: any, rules: any[]) => void) => { const p = structuredClone(load(id)); f(p.experiment, p.validation.rules); return p; };
const look = (p: any, run: string, values: Record<string, number | null>[], bad?: Record<string, string>) => { const { x, rules } = scoped(p, run), rows = values.map((v, i) => ({ id: `${i}`, raw: '', values: v, ...(bad && i === 0 ? { bad } : {}) })) as any[]; return exitCheck(x, rules, rows, null, {}, screen(x, rules, rows)); };
const cool = (more: Record<string, number | null> = {}) => [500, 550, 600].flatMap(water => Array.from({ length: 12 }, (_, i) => ({ time: i * 30, water, startTemp: 27, temp: Number((22 + 5 * Math.exp((-i * 30) / 4000)).toFixed(1)), amps: 0, roomTemp: 22, wetCapacity: null, ...more })));
const later = edited('energy-calorimetry', x => { x.columns.find((c: any) => c.id === 'wetCapacity').computed = '물만 가열에서 구한 값을 옮깁니다.'; });

test('나중에 계산해 넣을 값이 비어 있어도 경고하지 않는다', () => {
  const r = look(later, 'cool', cool()), f = r.findings.find(q => q.rule === 'coolCapacity')!;
  expect(f.status).toBe('note'); expect(f.detail).toContain('물만 가열에서'); expect(f.fixes).toEqual([]); expect(r.findings.filter(q => ['missing', 'check', 'error', 'format'].includes(q.status))).toEqual([]);
  expect(r.analyses.find(a => a.id === 'coolPower')).toMatchObject({ state: 'no', text: expect.stringContaining('나중에') });
  expect(look(edited('energy-calorimetry', x => { delete x.columns.find((c: any) => c.id === 'wetCapacity').computed; }), 'cool', cool()).findings.find(q => q.rule === 'coolCapacity')!.status).toBe('missing');
  expect(look(later, 'cool', cool({ wetCapacity: 2300 })).findings.find(q => q.rule === 'coolCapacity')!.status).toBe('ok');
  expect(look(later, 'cool', cool(), { wetCapacity: '약 2300' }).findings.find(q => q.rule === 'coolCapacity')!.status).toBe('format');
});
test('같은 규칙에 재는 값이 함께 있으면 재는 값이 빠진 것은 그대로 알린다', () => {
  const p = edited('energy-calorimetry', x => { x.columns.find((c: any) => c.id === 'coolDecay').computed = '냉각에서 옮깁니다.'; }), heat = (roomTemp: number | null) => [0, 30, 60].map(time => ({ time, water: 500, startTemp: 22, temp: 22 + time / 80, volts: 13.8, amps: 2, roomTemp, coolDecay: null }));
  expect(look(p, 'heat', heat(22)).findings.find(q => q.rule === 'heatReferenceInput')!.status).toBe('note'); expect(look(p, 'heat', heat(22)).analyses.find(a => a.id === 'waterLossReference')!.text).toBe('나중에 냉각에서 구한 감쇠율 λ 값을 계산해 넣으면 할 수 있습니다.');
  const f = look(p, 'heat', heat(null)).findings.find(q => q.rule === 'heatReferenceInput')!; expect(f.status).toBe('check'); expect(f.measure[0].label).toContain('실내 온도'); expect(f.measure[0].label).not.toContain('감쇠율'); expect(f.fixes.map(q => q.text).join()).not.toContain('감쇠율');
});
test('매뉴얼에 없는 추가 측정은 참고로만 알린다', () => {
  const rows = [0.5, 1].flatMap(ihc => [0, 1, 2].map(ib => ({ ihc, ib, y: 27 + 4 * ihc * ib, y0: 27 }))), p = edited('lorentz-current-balance', (_, r) => r.filter(q => q.id.startsWith('control_')).forEach(q => { q.optional = true; }));
  const at = (q: any) => look(q, 'main', rows).findings.find(f => f.rule === 'control_on')!; expect(at(edited('lorentz-current-balance', (_, r) => r.forEach(q => { delete q.optional; }))).status).toBe('check'); expect(at(p)).toMatchObject({ status: 'note', when: 'later' }); expect(at(p).detail).toContain('하지 않아도');
});
test('이상값으로 뺀 줄 때문에 생긴 부족은 빠뜨린 측정으로 또 세지 않는다', () => {
  const p = edited('energy-calorimetry', (_, r) => r.splice(r.findIndex(q => q.id === 'heatCurrentStability'), 1, { id: 'steady', type: 'outlier', label: '전류', goal: 'water_heat', severity: 'check', source: '시험', runs: ['heat'], column: 'amps', by: ['water'], threshold: 0.05 }));
  const rows = Array.from({ length: 16 }, (_, i) => ({ time: i * 30, water: 500, startTemp: 22, temp: 22 + i * 0.35, volts: 13.8, amps: i < 4 ? 2 : 1.5, roomTemp: 22 })), f = look(p, 'heat', rows).findings;
  expect(f.find(q => q.rule === 'steady')).toMatchObject({ status: 'check', rows: ['0', '1', '2', '3'] }); expect(f.find(q => q.rule === 'heatEarly500')!.status).toBe('unknown');
  expect(look(p, 'heat', rows.slice(4)).findings.find(q => q.rule === 'heatEarly500')!.status).toBe('missing');
});
test('computed와 optional을 잘못 쓴 패키지는 받지 않는다', () => {
  const tryWith = (id: string, name: string, f: (j: any) => void) => { const all = files(id), j = JSON.parse(new TextDecoder().decode(all[name])); f(j); all[name] = new TextEncoder().encode(JSON.stringify(j)); return parsePkg(all, 'builtin'); }, col = (j: any, id: string) => j.columns.find((c: any) => c.id === id), rule = (j: any, id: string) => j.rules.find((r: any) => r.id === id);
  expect(tryWith('energy-calorimetry', 'experiment.json', j => { col(j, 'wetCapacity').computed = '옮겨 적습니다.'; }).pkg).toBeTruthy(); expect(tryWith('energy-calorimetry', 'experiment.json', j => { col(j, 'temp').computed = '계산'; }).pkg).toBeFalsy();
  expect(tryWith('lorentz-current-balance', 'validation.json', j => { rule(j, 'control_on').optional = true; }).pkg).toBeTruthy(); for (const id of ['polarity', 'measurement']) expect(tryWith('lorentz-current-balance', 'validation.json', j => { rule(j, id).optional = true; }).pkg).toBeFalsy();
});

test('에너지 1.2.0: 다른 물량의 시작 온도와 가열 중 바뀐 전류를 그 줄에서 짚고, 정상인 자료는 의심하지 않는다', () => {
  const p = load('energy-calorimetry'), rows = (f: (v: any) => void = () => {}) => [500, 550, 600].flatMap(water => Array.from({ length: 19 }, (_, i) => { const v = { time: i * 30, water, startTemp: 22, temp: Number((22 + (13.8 * 2 * i * 30) / (4.182 * water + 180)).toFixed(1)), volts: 13.8, amps: 2, roomTemp: 22 }; f(v); return v; }));
  const bad = (v: any[]) => look(p, 'heat', v).findings.filter(q => !['ok', 'normal', 'unknown', 'note'].includes(q.status)).map(q => `${q.rule}@${q.rows.join('/')}`);
  expect(bad(rows())).toEqual([]); expect(bad(rows(v => { if (v.water === 600) v.startTemp = 21.4; }))).toEqual(['heatStartGap@38']); expect(bad(rows(v => { if (v.water === 550 && v.time >= 150) v.amps = 1.55; }))).toEqual(['heatCurrentStability@19/20/21/22/23']);
});
test('에너지: 정할 수 없는 계산값은 구간의 가운데 숫자를 권하지 않고, 시작 기록은 0초를 권한다', () => {
  // 500 mL만 0~300초를 30초마다 잰 합성 기록
  const p = load('energy-calorimetry'), rows = Array.from({ length: 11 }, (_, i) => ({ time: i * 30, water: 500, startTemp: 22, temp: Number((22 + (13.8 * 2 * i * 30) / 2270).toFixed(1)), volts: 13.8, amps: 2, roomTemp: 22 })), F = look(p, 'heat', rows).findings, by = (id: string) => F.find(f => f.rule === id)!;
  expect(by('heatRise550').measure[0].label).toBe('550 mL 약 5 K 상승 기록'); expect(by('heatLate550').detail).not.toContain('20'); expect(by('heatEarly550').measure[0]).toMatchObject({ x: 0, label: '0 s' });
  for (const id of ['heatRise550', 'heatLate550', 'heatRise600', 'heatLate600']) { expect(by(id).status).toBe('missing'); expect(JSON.stringify(by(id))).not.toMatch(/27\.5|10\.5/); }
});
