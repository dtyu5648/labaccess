import { expect, test } from 'vitest';
import refs from '../src/verify/reference.json';
import cases from '../src/verify/check_cases.json';
import { checks, designTest, runCases, reference, type CheckCase, type RefCase } from '../src/core/bench';
import { load, runner } from './helpers';

const IDS = ['magnetic-field', 'rlc-dev-sample', 'cooling-spec-example'];
const OWN = [...IDS, 'billiards-mechanics'];
for (const id of OWN) {
  const p = load(id), call = runner(p);
  test(`${id}: 패키지에 든 계산 시험`, async () => {
    const r = await runCases(p, call); expect(r.length).toBeGreaterThan(0); expect(r.filter(c => !c.ok)).toEqual([]);
  });
  const ref = (refs.cases as unknown as RefCase[]).filter(c => c.pkg === id);
  if (ref.length) test(`${id}: 따로 계산한 기준값 ${ref.length}개와 0.1% 안에서 일치`, async () => { for (const r of await reference(p, ref, call)) expect(r.diff, r.name).toBeLessThan(1e-3); });
  const ck = (cases as unknown as CheckCase[]).filter(c => c.pkg === id);
  if (ck.length) test(`${id}: 합성 데이터 ${ck.length}건의 오류 표시`, async () => { expect((await checks(p, ck, call)).filter(c => !c.ok)).toEqual([]); });
}
// 추천이 언제나 더 낫다고 못 박지 않는다. 추정이 실패하지 않고 처음 5점보다 나아지는지만 본다.
test('추천한 점을 더 재면 추정 오차가 줄어듦', async () => { for (const id of IDS) { const p = load(id); for (const run of p.experiment.runs?.map(r => r.id) ?? ['main']) for (const d of await designTest(p, run, runner(p), { trials: 30, start: 5, budget: 6, vary: 0.15, seed: 1 })) { expect(d.failAdvised).toBe(0); expect(d.advised, `${id} ${run} ${d.target}`).toBeLessThan(d.start); } } }, 60000);
