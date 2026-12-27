import { expect, test } from 'vitest';
import { builtins } from '../src/core/library';
import { hasCurrent, script, spoken } from '../src/ui/speech';

test('단위와 기호를 말로 바꾸고 숫자는 그대로 둔다', () => {
  expect(spoken('전류 제한을 1~2 A로 맞추세요.')).toBe('전류 제한을 1에서 2 암페어로 맞추세요.');
  expect(spoken('-0.485 mT, 홀더 30.0 cm')).toBe('마이너스 0.485 밀리테슬라, 홀더 30.0 센티미터');
  expect(spoken('x채널 ±5 mT')).toBe('x채널 플러스 마이너스 5 밀리테슬라');
  expect(spoken('전원 단자 +와 −를 연결해')).toBe('전원 단자 플러스와 마이너스를 연결해');
  expect(spoken('485 mA, 1.2 kJ, 30 µs')).toBe('485 밀리암페어, 1.2 킬로줄, 30 마이크로초');
  expect(spoken('1.200e-5 m')).toBe('1.200 곱하기 10의 마이너스 5승 m');
  expect(spoken('기준 눈금 y₀를')).toBe('기준 눈금 y 0를');
  expect(spoken('전자저울: — g')).toBe('전자저울: 값 없음 g');
  expect(spoken('550·600 mL 회차')).toBe('550, 600 밀리리터 회차');
  expect(spoken('What-if I–V')).toBe('What-if I–V');
});
test('흡광도의 A를 암페어로 읽지 않는다', () => {
  const by = Object.fromEntries(builtins().map(p => [p.manifest.id, p]));
  expect(hasCurrent(by['albumin-biuret-standard-curve'])).toBe(false); expect(hasCurrent(by['magnetic-field'])).toBe(true);
  expect(spoken('0.312 A', false)).toBe('0.312 에이');
});
test('위험, 단계, 계기 순서로 읽고 꺼진 계기는 꺼졌다고 한다', () => {
  expect(script({ step: { text: '출력을 켜세요.', at: 2, of: 8 }, notes: [{ level: 'info', text: '참고' }, { level: 'error', text: '분리하세요.' }], displays: [{ label: '전원', d: { kind: 'digits', on: true, value: '0.50', unit: 'A', footer: [] } }, { label: '센서', d: { kind: 'digits', on: false } }], values: [], ampere: true }))
    .toEqual(['위험. 분리하세요.', '지금 할 단계, 8개 가운데 2번째. 출력을 켜세요.', '도움말. 참고', '전원: 0.50 암페어.', '센서: 전원 꺼짐.']);
});
test('공개된 실험의 모든 단계에 읽지 못할 기호가 남지 않는다', () => {
  for (const p of builtins()) for (const g of p.interaction.guide) expect(spoken(g.text, hasCurrent(p)), g.text).not.toMatch(/[−±₀-₉]|\d ?(A|V|cm|mm|mL|g|mT)(?![A-Za-z])/);
});
