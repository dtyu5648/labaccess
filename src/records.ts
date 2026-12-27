/** 실험마다 누가 어떻게 만들었고 무엇을 확인했는지. 숫자는 실제로 잰 것만 적고, 재지 않은 것은 null로 둔다. */
export interface Record_ { id: string; title: string; onSite: boolean; tool: string; revisions: number | null; firstZip: string | null; finalTime: string | null; status: string; model: string; limits: string }
export const RECORDS: Record_[] = [
  { id: 'billiards-mechanics', title: '당구의 역학', onSite: true, tool: 'ChatGPT Edu', revisions: 6, firstZip: null, finalTime: null, model: '근사 모델', status: '계산 시험, 3D 조작, Exit Check를 확인했습니다. What-if Lab의 충돌 결과도 따로 푼 식과 비교했습니다. 제출한 보고서에 적힌 값으로도 점검해 봤습니다.', limits: 'What-if Lab에서 측정 I, II는 실측한 줄과 견줄 수 없습니다. 실제 수업의 원본 측정 자료와는 비교하지 않았습니다.' },
  { id: 'energy-calorimetry', title: '에너지의 모습', onSite: true, tool: 'ChatGPT Edu', revisions: 1, firstZip: '9분 15초', finalTime: null, model: '근사 모델', status: '온도와 공급 에너지, What-if Lab을 따로 짠 적분과 비교했습니다. 3D 안내와 Exit Check도 확인했습니다.', limits: '추의 비열은 넣은 값 900에 대해 859 J/(kg·K)로 나옵니다. 온도계 눈금 때문에 약 ±62의 불확도가 있고, 화면의 ±는 이보다 작게 나옵니다. 고친 ZIP은 매뉴얼 원문과 다시 대조하지 않았습니다. 실제 측정 자료와도 비교하지 않았습니다.' },
  { id: 'lorentz-current-balance', title: '로렌츠힘', onSite: false, tool: 'ChatGPT Edu', revisions: 0, firstZip: '7분 20초', finalTime: null, model: '근사 모델', status: '첫 ZIP이 사이트를 고치지 않고 등록됐고, 눈금과 What-if Lab을 따로 푼 식과 비교했습니다. 고치는 중이라 목록에 올리지 않았습니다.', limits: '빠진 측정을 알기 어려운 코드로 추천하는 문제가 남아 있습니다. 천칭의 치수와 질량은 가정입니다.' },
  { id: 'magnetic-field', title: '전류가 만드는 자기장', onSite: true, tool: 'Claude (ChatGPT가 만든 실험이 아닌 예제)', revisions: null, firstZip: null, finalTime: null, model: '수식 기반', status: '따로 계산한 기준값과 비교했습니다. What-if Lab의 기준값도 따로 적분해 비교했습니다.', limits: '실제 측정 자료와는 비교하지 않았습니다. 권선의 굵기를 무시합니다.' },
];
export const recordOf = (id: string) => RECORDS.find(r => r.id === id);
