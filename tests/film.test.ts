import { expect, test } from 'vitest';
import { filmable, intoUnit, polyfit, toMeters, type Work } from '../src/core/film';
import { load } from './helpers';

const work = (o: Partial<Work>): Work => ({ ruler: [[0, 0], [0.2, 0]], len: 10, unit: 'cm', origin: [0, 0], angle: 0, tracks: [], row: {}, ...o });
test('영상 좌표를 기준 길이, 원점, 기울기로 바꿈', () => {
  expect(toMeters(work({}), [0.4, -0.1])![0]).toBeCloseTo(0.2, 12); expect(toMeters(work({}), [0.4, -0.1])![1]).toBeCloseTo(-0.05, 12);
  const r = toMeters(work({ origin: [0.1, 0.1], angle: 90 }), [0.1, 0.3])!; expect(r[0]).toBeCloseTo(0.1, 12); expect(r[1]).toBeCloseTo(0, 12);
  expect(toMeters(work({ ruler: [[0, 0]] }), [0, 0])).toBeNull(); expect(toMeters(work({ len: 0 }), [0, 0])).toBeNull();
});
test('일차식과 이차식 맞춤이 만든 값을 되찾고, 표준오차는 직선 공식과 같음', () => {
  const t = Array.from({ length: 20 }, (_, i) => 3 + i / 60), l = polyfit(t.map(x => ({ x, y: 0.4 * x - 1 })), 1)!, q = polyfit(t.map(x => ({ x, y: 4.9 * x * x - 2 * x })), 2)!;
  expect(l.c[1]).toBeCloseTo(0.4, 9); expect(2 * q.c[2]).toBeCloseTo(9.8, 6);
  const y = t.map((x, i) => 0.4 * x + (i % 2 ? 1e-3 : -1e-3)), f = polyfit(t.map((x, i) => ({ x, y: y[i] })), 1)!, m = t.reduce((a, b) => a + b) / 20, sxx = t.reduce((a, x) => a + (x - m) ** 2, 0);
  expect(f.se[1]).toBeCloseTo(Math.sqrt((f.rms ** 2 * 20) / 18 / sxx), 10); expect(polyfit([{ x: 1, y: 1 }], 1)).toBeNull(); expect(polyfit([{ x: 1, y: 1 }, { x: 1, y: 2 }], 1)).toBeNull();
});
test('표의 단위로 바꾸고 다른 물리량은 거절', () => { expect(intoUnit('v', 0.5, 'cm/s')).toBeCloseTo(50, 12); expect(intoUnit('v', 0.5, 'kg')).toBeNull(); expect(intoUnit('a', 1, 'm/s')).toBeNull(); });
test('움직이는 부품과 시계가 있는 실험만 촬영', () => { expect(filmable(load('billiards-mechanics'))).toBe(true); expect(filmable(load('magnetic-field'))).toBe(false); });
