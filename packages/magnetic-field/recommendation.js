// 추천 조건은 플랫폼의 기본 계산을 그대로 쓰고, 매뉴얼 범위를 벗어난 추천에 안내를 붙인다.
LabAccess.recommend(({ defaults, run }) => {
  if (run !== 'coil' || !defaults.suggestions.some(s => s.x > 15)) return null;
  return { suggestions: defaults.suggestions, note: '매뉴얼의 범위는 15 cm까지입니다. 봉우리 한쪽만 재면 센서 위치의 어긋남과 자기장 크기의 차이가 섞이므로, 홀더를 더 옮길 수 있다면 봉우리 너머도 재 보세요.' };
});
