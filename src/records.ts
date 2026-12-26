/** 실험마다 누가 어떻게 만들었고 무엇을 확인했는지. 숫자는 실제로 잰 것만 적고, 재지 않은 것은 null로 둔다. */
export interface Record_ { id: string; title: string; onSite: boolean; tool: string; revisions: number | null; firstZip: string | null; finalTime: string | null; status: string; model: string; limits: string }
export const RECORDS: Record_[] = [
  { id: 'billiards-mechanics', title: '당구의 역학', onSite: true, tool: 'ChatGPT Edu', revisions: 5, firstZip: null, finalTime: null, model: '근사 모델', status: '계산 시험, 3D 조작, Exit Check를 확인했습니다. 제출한 보고서에 적힌 값으로도 점검해 봤습니다.', limits: 'What-if Lab은 철선 충돌에서만 됩니다. 실제 수업의 원본 측정 자료와는 비교하지 않았습니다.' },
  { id: 'energy', title: '에너지의 모습', onSite: false, tool: 'ChatGPT Edu', revisions: 0, firstZip: '9분 15초', finalTime: null, model: '근사 모델', status: '첫 결과를 확인하고 고치는 중이라 목록에 올리지 않았습니다.', limits: '추의 비열이 넣은 값과 다르게 나오는 문제가 남아 있습니다.' },
  { id: 'magnetic-field', title: '전류가 만드는 자기장', onSite: true, tool: 'Claude (ChatGPT가 만든 실험이 아닌 예제)', revisions: null, firstZip: null, finalTime: null, model: '수식 기반', status: '따로 계산한 기준값과 비교했습니다. What-if Lab의 기준값도 따로 적분해 비교했습니다.', limits: '실제 측정 자료와는 비교하지 않았습니다. 권선의 굵기를 무시합니다.' },
];
export const recordOf = (id: string) => RECORDS.find(r => r.id === id);
