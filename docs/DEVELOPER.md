# 개발 문서

## 구조
| 위치 | 하는 일 |
|---|---|
| `src/core/pkg.ts` | ZIP 제한, 규격 검사, 오류 문장 |
| `src/core/sandbox.ts`, `public/sandbox.html`, `src/core/runtime.js` | 격리 실행, 모델 맞춤, 다음 측정 계산 |
| `src/core/expr.ts` | `eval` 없는 조건식 해석기 |
| `src/core/exit.ts` | Exit Check 규칙 |
| `src/core/data.ts`, `store.ts` | CSV, 단위, IndexedDB |
| `src/three/LabScene.ts` | scene.json을 3D 장비로 만들고 조작을 받음 |
| `src/ui/` | 화면 |
| `packages/` | 기본 실험. 폴더 하나가 패키지 하나 |
| `src/verify/`, `tools/reference.py` | 기준값과 합성 점검 데이터 |

## 상태 흐름
`state`, `wires`, `placements`가 하나의 원본입니다. 3D와 경량 화면은 같은 값을 읽고 같은 함수로 바꿉니다. 바뀔 때마다 격리된 `compute`가 결과를 돌려주고, 두 화면이 그 결과를 그립니다.

## 추정과 추천
- 추정: 여러 시작점에서 Levenberg–Marquardt로 맞추고, 잔차가 가정한 잡음보다 크면 표준오차를 키웁니다.
- 추천: 필수 규칙에서 빠진 조건을 먼저 후보로 두고, 목표값의 (예상 상대 표준오차 ÷ 목표)² 합이 가장 많이 줄어드는 조건을 하나씩 고릅니다. 추정이 불안정하면 설계값을 씁니다.

## 기본 실험 더하기
규격에 맞는 폴더를 `packages/<id>/`에 넣고 `npm test`를 실행합니다. 플랫폼 코드는 고치지 않습니다.
