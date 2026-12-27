import { expect, test } from 'vitest';
import { josa, derive, guessMapping, mapRows, parseCSV, csv } from '../src/core/data';
import { evaluate } from '../src/core/expr';
import { exitCheck, screen } from '../src/core/exit';
import { parsePkg, readZip, writeZip } from '../src/core/pkg';
import type { Row, Rule } from '../src/core/types';
import { load } from './helpers';

test('식 해석기는 정해 둔 문법만 받는다', () => {
  expect(evaluate('2^3 + 4*(1-3)', {})).toBe(0); expect(evaluate("on && placed('s') == 'R'", { on: true }, { placed: () => 'R' })).toBe(true);
  for (const s of ['constructor', 'a.b.c', 'alert(1)', 'a = 1', '`x`', '[1]', "'a'.length"]) expect(() => evaluate(s, {})).toThrow();
});
test('CSV의 단위를 바꾸고 원본 줄을 남긴다', () => {
  const x = load('magnetic-field').experiment, t = parseCSV('\ufeff"홀더 위치 (mm)",전류 (mA),자기장 (G)\r\n"30",490,1.2\r\n35,,"1,234.5"\n');
  const { rows } = mapRows(t.slice(1), x.columns, guessMapping(t[0], x.columns));
  expect(rows[0].values).toMatchObject({ pos: 3, amp: 0.49, bx: 0.12 }); expect(rows[1].values.amp).toBeNull(); expect(rows[1].values.bx).toBe(123.45); expect(rows[0].raw).toBe('30,490,1.2'); expect(derive(x, rows[1]).bpi).toBeNull();
});
test('내보낸 CSV에서 수식이 실행되지 않는다', () => { expect(csv([['=1+1', '+a', '-3', '@x']])).toBe("\uFEFF'=1+1,'+a,-3,'@x"); });
test('데이터가 없거나 적으면 단정하지 않는다', () => {
  const p = load('magnetic-field'), rules = p.validation.rules.filter(r => !r.runs || r.runs.includes('solenoid')), x = { ...p.experiment, analysis: p.experiment.runs![0].analysis };
  const none = exitCheck(x, rules, [], null, { x0: 15, S: 1 }); expect(none.findings.filter(f => f.status === 'ok')).toEqual([]);
  const one: Row[] = [{ id: 'a', raw: '', values: { pos: 9, trial: 1, amp: 0.5, bx: 1.3 } }]; expect(exitCheck(x, rules, one, null, { x0: 15, S: 1 }).findings.find(f => f.type === 'outlier')!.status).toBe('unknown');
});
test('걸린 값은 추정에서만 빠지고 데이터에는 남는다', () => {
  const p = load('magnetic-field'), rows: Row[] = [{ id: 'a', raw: '', values: { pos: 9, trial: 1, amp: 0.5, bx: 5 } }], x = { ...p.experiment, analysis: p.experiment.runs![0].analysis }, r = screen(x, p.validation.rules as Rule[], rows); expect(Object.keys(r.excluded)).toEqual(['a']); expect(r.points).toEqual([]); expect(rows[0].values.bx).toBe(5);
});
test('모든 기본 패키지가 검사를 통과하고 ZIP으로 오간다', async () => {
  for (const id of ['magnetic-field', 'rlc-dev-sample', 'cooling-spec-example']) { const p = load(id), back = parsePkg(await readZip(writeZip(p.files)), 'imported'); expect(back.issues, id).toEqual([]); expect(back.pkg!.manifest).toEqual(p.manifest); }
});
test('조건 열이 없는 패키지를 거부한다', () => {
  const p = load('cooling-spec-example'), x = JSON.parse(new TextDecoder().decode(p.files['experiment.json'])); x.columns.forEach((c: any) => (c.role = 'measured'));
  const r = parsePkg({ ...p.files, 'experiment.json': new TextEncoder().encode(JSON.stringify(x)) }, 'imported'); expect(r.pkg).toBeUndefined(); expect(r.issues.some(i => i.message.includes('condition'))).toBe(true);
});

test('스킬과 붙여 넣는 지시문의 순서와 규칙이 같음', async () => {
  const { readFileSync } = await import('node:fs'), cut = (f: string) => { const t = readFileSync(f, 'utf8'); return t.slice(t.indexOf('## 순서')).replace('중간에 멈추거나 분석표를 보여 주지 말고 ZIP까지 만들어 줘.', '').trim(); };
  expect(cut('docs/skill/SKILL.md')).toBe(cut('docs/chatgpt-prompt.md'));
});
test('간격 계획은 범위를 넘지 않고, 더 촘촘히 잰 자료를 받아들인다', () => {
  const p = load('cooling-spec-example'), r = p.validation.rules.find(q => q.type === 'spacing')!, run = (gap: number, ts: number[]) => exitCheck(p.experiment, [{ ...r, min: 0, max: 40, maxGap: gap }], ts.map((t, i): Row => ({ id: `${i}`, raw: '', values: { time: t, temp: 70 - t / 2 } })), null, {}).findings[0];
  const every = (d: number) => Array.from({ length: Math.floor(40 / d) + 1 }, (_, i) => i * d);
  expect(run(9, every(4)).status).toBe('ok'); expect(run(9, every(9)).status).toBe('ok'); expect(run(5, every(5)).status).toBe('ok');
  const gap = run(5, every(5).filter(t => t !== 20)); expect(gap.status).not.toBe('ok'); expect(gap.measure.map(m => m.x)).toEqual([20]);
});
test('단위를 잘못 적은 줄 때문에 다시 재라고 하지 않는다', () => {
  const p = load('cooling-spec-example'), r = p.validation.rules.filter(q => q.type === 'spacing' || q.type === 'range'), run = (k: number, skip = -1) => exitCheck(p.experiment, r, Array.from({ length: 9 }, (_, i): Row => ({ id: `${i}`, raw: '', values: { time: i * 5, temp: (70 - i) * k } })).filter((_, i) => i !== skip), null, {}).findings;
  const s = (l: ReturnType<typeof run>, t: string) => l.find(f => f.type === t)!.status;
  expect(s(run(1), 'spacing')).toBe('ok'); expect(s(run(10), 'range')).toBe('error'); expect(s(run(10), 'spacing')).toBe('unknown'); expect(s(run(10, 4), 'spacing')).toBe('missing');
});
test('규격 문서의 experiment.json 예제가 실제 검사를 통과한다', async () => {
  const { readFileSync } = await import('node:fs'), blocks = [...readFileSync('docs/SPEC.md', 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]), x = JSON.parse(blocks.find(b => b.includes('"objectives"'))!), w = JSON.parse(`{${blocks.find(b => b.trimStart().startsWith('"whatIf"'))}}`);
  Object.assign(x, w); const p = load('cooling-spec-example'), r = parsePkg({ ...p.files, 'experiment.json': new TextEncoder().encode(JSON.stringify(x)), 'manual_check.json': new TextEncoder().encode(blocks.find(b => b.includes('"checked"'))!) }, 'imported');
  expect(r.issues.filter(i => i.level === 'error' && ['experiment.json', 'manual_check.json'].includes(i.file))).toEqual([]);
});
test('JavaScript 없이 읽는 소개에 사이트의 실험이 모두 있음', async () => {
  const { readFileSync } = await import('node:fs'), { RECORDS } = await import('../src/records'), html = readFileSync('index.html', 'utf8');
  for (const r of RECORDS.filter(q => q.onSite)) { expect(html, r.id).toContain(r.title); expect(load(r.id).manifest.id).toBe(r.id); }
});

test('조사가 앞말의 받침에 맞는다', () => {
  expect([josa('가상 측정값', '으로', '로'), josa('시험용 가상 데이터', '으로', '로'), josa('실험실', '으로', '로'), josa('물체의 가운데', '을', '를'), josa('원점', '을', '를'), josa('눈금 (mm)', '이', '가'), josa('Δy', '이', '가'), josa('P1', '으로', '로')]).toEqual(['가상 측정값으로', '시험용 가상 데이터로', '실험실로', '물체의 가운데를', '원점을', '눈금 (mm)이', 'Δy이(가)', 'P1(으)로']);
});
