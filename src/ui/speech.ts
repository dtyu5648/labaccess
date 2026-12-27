import { readDisplay } from '../core/control';
import { fmt } from '../core/data';
import type { Display, Pkg } from '../core/types';

const PREFIX = { '': '', G: '기가', M: '메가', k: '킬로', m: '밀리', µ: '마이크로', μ: '마이크로', n: '나노', p: '피코' };
const BASE = { Hz: '헤르츠', T: '테슬라', V: '볼트', A: '암페어', W: '와트', J: '줄', N: '뉴턴', Pa: '파스칼', F: '패럿', H: '헨리', Ω: '옴', s: '초' };
const UNIT: Record<string, string> = {
  ...Object.fromEntries(Object.entries(PREFIX).flatMap(([p, a]) => Object.entries(BASE).map(([u, b]) => [p + u, a + b]))),
  'm/s²': '미터 퍼 초 제곱', 'cm/s': '센티미터 퍼 초', 'm/s': '미터 퍼 초', '°C': '도', '°': '도', '%T': '퍼센트 티', '%': '퍼센트',
  nm: '나노미터', µm: '마이크로미터', mm: '밀리미터', cm: '센티미터', m: '미터', kg: '킬로그램', g: '그램', mg: '밀리그램', mL: '밀리리터', L: '리터', min: '분',
};
const PATTERN = new RegExp(`(\\d) ?(${Object.keys(UNIT).sort((a, b) => b.length - a.length).join('|')})(?![A-Za-z0-9/²])`, 'g');
/** 단위 기호가 A여도 전류가 아닐 수 있다(흡광도 계기의 A). 전류를 다루는 실험에서만 암페어로 읽는다. */
export const hasCurrent = (p: Pkg) => { const x = p.experiment; return [...x.variables, ...x.outputs, ...x.columns].some(q => q.unit === 'A' || q.unit === 'mA'); };

/** 음성이 잘못 읽기 쉬운 기호와 단위를 말로 바꾼다. 숫자는 바꾸지 않는다. */
export const spoken = (text: string, ampere = true) => text
  .replace(/(\d)e([+-]?)(\d+)/g, (_, n, sign, e) => `${n} 곱하기 10의 ${sign === '-' ? '마이너스 ' : ''}${e}승`)
  .replace(PATTERN, (m, n, u) => (u === 'A' && !ampere ? `${n} 에이` : `${n} ${UNIT[u]}`))
  .replace(/[₀-₉]/g, c => ` ${c.charCodeAt(0) - 0x2080}`)
  .replace(/(\d)\s*[~–]\s*(?=\d)/g, '$1에서 ')
  .replace(/(^|[\s,:(])(?:—|––|-{2,3})(?=$|[\s,.)])/g, '$1값 없음')
  .replace(/[+−](?=\p{sc=Hangul})/gu, c => (c === '+' ? '플러스' : '마이너스'))
  .replace(/±\s*/g, '플러스 마이너스 ')
  .replace(/(^|[^\p{L}\p{N}])[−-](?=\s?[\d.]|OL)/gu, '$1마이너스 ')
  .replace(/\+(?=\s|\d|OL|$)/g, '플러스 ').replace(/−/g, '마이너스 ')
  .replace(/·/g, ', ').replace(/[‘’“”]/g, '').replace(/\s+/g, ' ').replace(/ (?=[,.])/g, '').trim();

export interface Heard {
  step?: { text: string; at: number; of: number }; notes: { level: string; text: string }[];
  displays: { label: string; d?: Display }[]; values: { label: string; value: unknown; unit?: string; digits: number }[]; ampere: boolean;
}
/** 지금 화면에 보이는 것만 순서대로 읽는다: 위험과 주의, 할 단계, 계기 화면, (켜 두었을 때만) 정확한 계산값. */
export function script({ step, notes, displays, values, ampere }: Heard): string[] {
  const say = (s: string) => spoken(s, ampere);
  return [
    ...notes.filter(n => n.level !== 'info').map(n => say(`${n.level === 'error' ? '위험' : '확인'}. ${n.text}`)),
    step ? say(`지금 할 단계, ${step.of}개 가운데 ${step.at}번째. ${step.text}`) : '안내를 모두 마쳤습니다.',
    ...notes.filter(n => n.level === 'info').map(n => say(`도움말. ${n.text}`)),
    ...(displays.length ? displays.map(q => say(`${q.label}: ${readDisplay(q.d)}.`)) : ['글자로 읽을 수 있는 계기가 없습니다.']),
    ...values.map(v => say(`계산값 ${v.label}: ${fmt(v.value, v.unit ?? '', v.digits)}.`)),
  ];
}
