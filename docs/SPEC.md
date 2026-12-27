# LabAccess 패키지 규격 `labaccess/1`

실험 하나는 ZIP 하나입니다. LabAccess 사이트는 이 파일을 검사하고, 3D 장비로 그리고, 계산하고, 실측 데이터를 점검합니다. 사이트에는 AI가 없으므로 필요한 내용은 모두 ZIP 안에 있어야 합니다.

## 1. 파일

| 파일 | 필수 | 내용 |
|---|---|---|
| `manifest.json` | ○ | 이름, 종류, 만든 도구 |
| `experiment.json` | ○ | 목표, 변수, 절차, 기록할 열, 분석, 모델 설명 |
| `scene.json` | ○ | 3D 장비 |
| `interaction.json` | ○ | 조작부와 변수 연결, 단자, 시작 상태, 안내 |
| `validation.json` | ○ | Exit Check 규칙 |
| `test_cases.json` | ○ | 계산 시험 |
| `sources.json` | ○ | 근거와 가정 |
| `simulation.js` | ○ | 계산 코드 |
| `manual_check.json` |  | 매뉴얼을 검산한 결과. 새로 만드는 패키지에는 꼭 넣습니다 |
| `recommendation.js` |  | 추천을 바꾸는 코드 |
| `README.md` |  | 설명 |
| `assets/` |  | GLB·glTF 모델, 합성 예시 CSV |

- 확장자는 json, js, md, txt, csv, png, jpg, webp, glb, gltf, bin만 됩니다. ZIP 20MB, 푼 크기 60MB, 파일 200개, 글 파일 하나 1MB까지입니다.
- `manifest.json`은 ZIP 맨 위 또는 폴더 하나 안에 둡니다. JSON에는 주석을 쓸 수 없습니다.
- id는 영문자로 시작하고 영문, 숫자, 밑줄, 점만 씁니다. 화면에 보이는 글은 한국어로 씁니다.
- 색은 `#rrggbb`입니다.

## 2. manifest.json

```json
{ "spec": "labaccess/1", "id": "my-experiment", "version": "1.0.0", "title": "실험 이름", "field": "물리",
  "modelType": "formula", "summary": "한 문장 설명", "generator": "ChatGPT Edu", "notice": "선택: 알릴 점" }
```

- `id`는 영문 소문자, 숫자, 하이픈 2~61자입니다.
- `modelType`: `formula`(수식), `data`(주어진 데이터), `approx`(근사), `procedure`(절차만). 물리 모델을 확실히 모르면 `formula`라고 하지 마세요.

## 3. experiment.json

```json
{
  "objectives": [{ "id": "o1", "text": "목표", "source": "매뉴얼 2쪽 실험 목적" }],
  "background": "선택: 짧은 배경",
  "variables": [
    { "id": "V", "label": "전압", "unit": "V", "type": "number", "min": 0, "max": 10, "step": 0.1, "default": 5, "group": "전원" },
    { "id": "R", "label": "저항", "unit": "Ω", "type": "choice", "values": [{ "value": 100, "label": "100 Ω" }, { "value": 200, "label": "200 Ω" }], "default": 100, "group": "부품" },
    { "id": "on", "label": "전원", "type": "toggle", "default": false, "group": "전원" }
  ],
  "outputs": [{ "id": "I", "label": "전류", "unit": "A", "digits": 4 }],
  "clock": { "runWhen": "on", "resetOn": ["on"] },
  "procedure": [{ "id": "p1", "text": "단계", "source": "매뉴얼 3쪽" }],
  "columns": [
    { "id": "V", "label": "전압", "unit": "V", "role": "condition", "required": true, "record": "V", "altUnits": { "mV": 0.001 } },
    { "id": "trial", "label": "회차", "role": "trial" },
    { "id": "I", "label": "전류", "unit": "A", "role": "measured", "required": true, "record": "I", "physical": [0, null],
      "recover": { "from": "data", "text": "전압과 저항을 적어 두었다면 V/R로 구할 수 있습니다.", "expr": "V/100" } }
  ],
  "derived": [{ "id": "Rm", "label": "저항", "unit": "Ω", "expr": "V/I" }],
  "plot": { "x": "V", "y": "I", "xScale": "linear" },
  "analysis": {
    "x": "V", "y": "I",
    "parameters": [{ "id": "R0", "label": "저항", "unit": "Ω", "init": 100, "min": 1, "max": 10000, "priorRel": 0.3 }],
    "targets": [{ "id": "R0", "label": "저항", "unit": "Ω", "relSE": 0.02, "goal": "o1" }],
    "relNoise": 0.02, "absNoise": 0.0005,
    "candidates": { "min": 0.5, "max": 10, "count": 40, "scale": "linear", "round": 0.1 }
  },
  "analyses": [
    { "id": "line", "label": "전류–전압 그래프 그리기", "goal": "o1", "needs": ["V", "I"], "conditions": { "column": "V", "count": 5 } },
    { "id": "ohm", "label": "저항 구하기", "goal": "o1", "needs": ["Rm"], "rows": 3 }
  ],
  "model": { "formulas": [{ "text": "I = V / R", "note": "선택" }], "assumptions": ["가정"], "limits": ["한계"], "unverified": ["확인하지 못한 점"] }
}
```

- `variables`: `scale: "log"`는 로그 눈금입니다(min > 0). `group`이 같은 변수는 화면에 함께 나옵니다. 실제 장비에 없는 모델 값은 group을 `"모델 조건"`으로 둡니다.
- `outputs`: `compute`가 돌려주는 값입니다. 변수와 id가 겹치면 안 됩니다. `digits`는 소수 자릿수가 아니라 유효숫자이며 4~10으로 적습니다. 빼면 4입니다. true/false 출력은 화면에 숫자로 나오지 않고 조건식에서만 씁니다.
- `clock`: 시간이 흐르는 실험에만 씁니다. `runWhen`이 참인 동안 `compute`의 `t`(초)가 늘고, `resetOn`의 변수가 바뀌면 0이 됩니다.
- `columns`: 학생이 실제로 적는 값입니다. `role`은 `condition`(정한 조건, 하나 이상 필요하고 첫 번째 것을 추천의 기준으로 씀), `trial`(회차), `measured`(잰 값). `record`는 가상 실험에서 기록할 때 가져올 변수나 출력입니다. `altUnits`는 `{"단위": 기준 단위로 바꾸는 배율}`이며 CSV를 읽을 때와 단위 오류를 짐작할 때 씁니다. `record`가 없는 열은 학생이 직접 재서 적는 값이며, 가상 기록 때 빈칸으로 남습니다. 다이얼로 정한 조건이나 계기 화면의 값에는 `record`를 적으세요. 모든 열에 `record`가 없으면 학생이 줄마다 전부 손으로 적어야 합니다. 일부 세부 실험에서만 쓰는 열에는 `"runs": ["run id"]`를 붙입니다.
- `derived`: 열로 계산하는 값입니다. 앞에서 만든 derived도 쓸 수 있습니다. 0으로 나누거나 빈칸이 있어 계산할 수 없으면 플랫폼이 빈칸으로 보여 주므로 −1 같은 대체 숫자를 만들지 마세요. `runs`로 필요한 세부 실험에서만 보이게 할 수 있습니다.
- `analysis`: 데이터에 모델을 맞추고 다음 측정을 고르는 데 씁니다. `y ≈ predict(x, 매개변수)`가 됩니다. 서로 구별할 수 없는 매개변수를 함께 넣지 마세요(예: 곱으로만 나타나는 두 값). `priorRel`은 설계값을 얼마나 믿는지를 상대 표준편차로 적은 것입니다. `relNoise`(상대)와 `absNoise`(y 단위)는 측정 잡음 가정입니다. `candidates`는 실제로 잴 수 있는 조건의 범위입니다. 모델이 없는 실험이면 `analysis`를 빼세요.
- `targets`의 id는 매개변수 id이거나 `derive`가 돌려주는 값의 id입니다. `relSE`는 목표 상대 표준오차입니다.
- `physical`(열): `[최소, 최대]`. 물리로 정해지는 한계만 적고 한쪽은 `null`이어도 됩니다. 벗어난 값은 ‘불가능한 값’이 됩니다. 예: 질량과 시간은 `[0, null]`. 계획한 측정 범위는 여기가 아니라 규칙의 `range`에 적습니다.
- `recover`(열): 값이 빠졌을 때 다시 재지 않고 되살리는 방법. `from`은 `video`(찍어 둔 영상), `record`(장비나 다른 기록), `data`(표의 다른 값). `expr`에는 열의 id만 쓸 수 있으며, 플랫폼이 계산한 값을 보여 주고 학생이 확인해 적습니다. 정말 되살릴 수 있을 때만 적습니다.
- `computed`(열): 실험실에서 재지 않고 다른 세부 실험이나 회차를 분석한 뒤에 넣는 값에, 어떻게 구하는지를 한 문장으로 적습니다. 예: `"냉각 자료에서 구한 감쇠율을 옮겨 적습니다."`. 비어 있어도 빠뜨린 측정으로 세지 않고 ‘나중에 계산해 넣을 값’으로 알려 줍니다. 재거나 계기에서 읽는 값에는 쓰지 마세요. `required: true`, `record`와 함께 쓸 수 없습니다.
- `analyses`: 이 데이터로 하려는 분석의 목록. 어떤 측정이 빠지면 어떤 분석과 목표를 못 하는지 Exit Check가 이것으로 알려 줍니다. 보고서에 쓸 계산, 그래프, 결론을 3~8개로 나눕니다. `needs`는 필요한 열이나 `derived`의 id, `rows`는 필요한 줄 수, `conditions`는 서로 다른 조건의 수입니다. `runs`로 세부 실험을 좁힙니다. 매개변수 추정은 플랫폼이 `estimate`라는 이름으로 넣으므로 적지 않습니다.
- `runs`: 매뉴얼 하나에 세부 실험이 여럿이면 `[{ "id": "coil", "label": "원형 코일", "preset": "coil", "state": {"iset": 1}, "analysis": {...}, "note": "짧은 조건" }]`로 나눕니다. 데이터와 점검이 따로 저장됩니다. `preset`은 interaction.json의 시작 상태 id입니다. 세부 실험마다 그래프 축이 다르면 `"plot": { "x": ..., "y": ... }`도 넣습니다. 열은 기본으로 모든 세부 실험이 함께 쓰며, 열의 `runs`로 좁힐 수 있습니다. 세부 실험마다 값이 다른 `choice` 변수는 세부 실험 단추가 정하므로 조작 화면에서 숨겨집니다. 하나뿐이면 `runs`를 빼세요.

### What-if Lab

`whatIf`는 실험을 마친 학생이 가설을 세우고 조건을 바꿔 보는 탐구입니다. 매뉴얼에 없는 조건도 계산할 물리 모델이 있을 때만 넣습니다. 모델이 없으면 빼세요. 이때 `analysis`가 있는 실험에서는 플랫폼이 그 곡선만 바꿔 보게 합니다.

```json
"whatIf": [{ "id": "heat", "label": "저항과 전압 바꾸기", "question": "전압을 두 배로 올리면 소비 전력도 두 배가 될까?", "runs": [],
  "inputs": [{ "id": "V", "label": "전압", "unit": "V", "min": 0.5, "max": 40, "step": 0.5, "manual": 5, "valid": [0.5, 20], "note": "20 V를 넘으면 저항이 뜨거워져 식이 맞지 않는다" },
             { "id": "R", "label": "저항", "unit": "Ω", "min": 10, "max": 1000, "step": 10, "manual": 100, "scale": "log" }],
  "results": [{ "id": "I", "label": "전류", "unit": "A" }, { "id": "P", "label": "소비 전력", "unit": "W" }],
  "curve": { "x": "전압", "y": "전류", "xUnit": "V", "yUnit": "A" },
  "assumptions": ["저항이 온도에 따라 달라지지 않는다"], "limits": ["전원의 최대 전류를 따지지 않는다"],
  "match": { "inputs": { "V": "V" }, "results": { "I": "I" } } }]
```

- `manual`은 매뉴얼의 조건입니다. ‘매뉴얼 실험 재현’은 이 값으로 계산합니다. 매뉴얼에 값이 없으면 `note`에 가정이라고 적습니다.
- `min`·`max`는 고를 수 있는 범위, `valid`는 모델을 믿을 수 있는 범위입니다. `valid`를 벗어나면 플랫폼이 경고합니다. 모델이 완전히 깨지는 조건은 `min`·`max`로 막습니다.
- `inputs`는 2~6개. 실험의 핵심 조건(질량, 처음 속력, 각도, 반발계수, 마찰 등)을 고릅니다. 서로 구별되지 않는 조건을 함께 넣지 않습니다.
- `results`는 1~6개. 입력을 그대로 돌려주는 값은 넣지 않습니다.
- `curve`는 선택입니다. 넣으면 `explore`가 곡선의 점을 돌려줘야 합니다.
- `match`는 실측한 줄을 같은 조건의 모델과 견주는 식입니다. 왼쪽은 `inputs`와 `results`의 id, 오른쪽은 열과 `derived`로 쓴 식입니다(예: `"speed": "sqrt(u1x^2+u1y^2)"`). 단위가 다르면 식에서 바꿉니다.
- 계산은 `simulation.js`의 `explore`가 합니다(6번). 계산 시험에 `whatIf` 시험도 넣습니다(8번).

### 식

`runWhen`, `expr`, `done`, `when`, 규칙의 `min`·`max`·`center`에 씁니다. 숫자, 이름, `'문자열'`, `+ - * / ^`, 비교 `== != < > <= >=`, `&& || !`, 괄호와 함수 `abs sqrt log10 ln exp sin cos tan asin acos atan2 min max round pow`만 됩니다. 각은 라디안입니다. `acos`와 `asin`에는 `min(1, max(-1, …))`로 범위를 지켜 넣으세요. JavaScript 문법은 쓸 수 없습니다.

## 4. scene.json

길이는 cm이고 y가 위, z가 앞(사용자 쪽)입니다. 책상 윗면이 y = 0입니다. 실제 크기에 가깝게 만듭니다.

```json
{ "bench": { "size": [110, 64], "color": "#8d7257" },
  "views": [{ "id": "all", "label": "전체", "position": [0, 36, 68], "target": [0, 5, 0] }],
  "parts": [], "components": [{ "id": "R1", "label": "저항", "home": [20, 0, 20], "parts": [] }] }
```

모든 부품은 `type`, `id`(필요할 때), `pos: [x,y,z]`, `rot: [도,도,도]`, `color`, `material`, `parts`(자식)를 가질 수 있습니다. 자식의 위치는 부모 기준입니다. material은 plastic, metal, rubber, glass, wood, paint, copper, ceramic입니다.

| type | 필요한 값 | 방향 |
|---|---|---|
| `group` | `parts` | |
| `box` | `size: [w,h,d]`, 둥근 모서리 `radius` | |
| `cylinder` | `radius`, `height`, 위 반지름 `radiusTop` | 축이 y |
| `pipe` | `radius`, `inner`, `height` | 속이 빈 원통, 축이 y |
| `coil` | `radius`, `height`, `turns`(그릴 횟수 1~120), `tube`(도선 반지름) | 축이 y |
| `sphere` / `torus` | `radius` / `radius`, `tube` | torus 축은 z |
| `tube` | `radius`, `path: [[x,y,z], ...]` | 휘어진 관, 도선 |
| `text` | `text`, `textSize`(cm) | 글자가 +z를 봄. 바닥에 눕히려면 `rot: [-90,0,0]` |
| `display` | `size: [w,h]`, `source`, `label` | 화면이 +z를 봄 |
| `knob` | `id`, `radius`, `height`, `label` | 앞면(+z)에 붙음 |
| `button`, `toggle` | `id`, `size: [w,h,d]`, `label` | 앞면(+z)에 붙음 |
| `terminal` | `id`, `kind`: `banana`, `bnc`(앞면 +z) 또는 `hole`(윗면 +y), `label` | |
| `slot` | `id`, `size: [w,d]`, `accepts: ["부품 id"]`, `label` | 바닥에 눕는 자리 |
| `model` | `file: "assets/x.glb"`, `scale` | |

- `components`는 학생이 집어서 `slot`에 놓는 부품입니다. 놓으면 부품의 원점이 slot의 위치로 옮겨집니다. 움직이는 group 안에 slot을 넣으면 놓인 부품도 함께 움직입니다. `home`은 처음 놓인 곳입니다.
- `motion: [{ "target": "rotZ", "value": "needle" }]`는 부품을 움직입니다. target은 rotX, rotY, rotZ(도), posX, posY, posZ(cm)이며 처음 위치에 더해집니다. value는 `compute`가 돌려주는 `motion`의 이름입니다.
- 앞면에 붙는 부품은 본체 앞면보다 0.05~0.3 cm 앞에 둡니다. 조작부끼리, 단자끼리 2.5 cm 이상 떨어뜨리세요. 앞 장비가 뒤 장비의 단자나 화면을 가리지 않게 하세요.
- 장비는 상자 하나로 끝내지 말고 본체, 앞판, 화면 테두리, 다이얼, 단자, 글자, 받침을 나눠 만드세요. 부품은 모두 1500개까지입니다.
- 매뉴얼에 없는 상표, 모델명, 제조사 모양을 지어내지 마세요.

## 5. interaction.json

```json
{ "controls": [{ "part": "psu.v", "variable": "V", "gesture": "knob", "step": 0.1 }],
  "terminals": [{ "id": "psu.pos", "label": "전원 +" }],
  "start": "ready",
  "presets": [{ "id": "ready", "label": "완성된 회로", "state": { "V": 5 }, "wires": [["psu.pos", "r.a"]], "placements": { "slot1": "R1" } }],
  "guide": [{ "id": "g1", "text": "할 일", "hint": "선택", "done": "on && wired('psu.pos','r.a')", "view": "all" }],
  "feedback": [{ "when": "I > 1", "level": "warn", "text": "전류가 큽니다." }] }
```

- `gesture`: `knob`(끌거나 휠), `press`(toggle 뒤집기 또는 다음 값), `set`(`value`로 정함), `slide`(부품을 축을 따라 끌어 옮김. `axis`는 x·y·z, `perCm`은 1 cm당 변수의 변화량, `step`). `slide`는 id가 있는 어떤 부품에나 걸 수 있으며, 그 부품을 `motion`으로 움직여야 화면에서도 옮겨집니다.
- `launch`: 물체를 손으로 당겼다 놓아 출발시키는 조작입니다. 밀거나 던지거나 튕기는 과정이 실험에 있으면 재생 단추 대신 이것을 쓰세요. 예: `{ "part": "puck1", "gesture": "launch", "variable": "speed1", "angle": "angle1", "perCm": 0.08, "start": "playing", "when": "canLaunch" }`
  - `part`는 id가 있는 부품이나 group이고 바닥면(x–z)에서 끕니다. 당긴 반대쪽으로 나아갑니다. 플랫폼이 당기는 동안의 이동과 방향 화살표를 그립니다.
  - `variable`은 속력(number), `angle`은 방향(number, 도)입니다. 방향은 위에서 볼 때 +x가 0°, 반시계 방향(화면 안쪽, −z)이 +입니다. 모든 방향을 허용하려면 min −180, max 180으로 둡니다.
  - `perCm`은 1 cm 당길 때의 속력입니다. 속력의 max에서 8~12 cm가 되게 정하세요.
  - `start`는 움직임을 켜는 toggle입니다. 놓으면 true가 되고, 다시 잡아당기면 먼저 false가 되어 물체가 처음 자리로 돌아갑니다. 물체는 `start`가 false일 때 처음 자리에 있어야 합니다. `clock.resetOn`에 `start`를 넣으세요.
  - `arm: true`이면 놓아도 출발하지 않고 속력과 방향만 정해집니다. 두 물체를 함께 움직이려면 하나를 `arm`으로 먼저 준비하고, 다른 하나를 놓을 때 함께 출발하게 하세요.
  - `when`(선택)이 거짓이면 잡을 수 없습니다. 학생이 겨냥을 잘못해 물체가 빗나가는 경우도 `compute`가 계산해야 합니다.
- scene의 모든 `knob`, `button`, `toggle`은 `controls`에 연결해야 합니다. 모든 `terminal`은 `terminals`에 있어야 합니다.
- 기록표에 적기처럼 화면 상태로 확인할 수 없는 단계는 `done`을 빼세요. 학생이 직접 "이 단계를 마쳤습니다"를 누릅니다. 확인할 수 있는 조작에는 반드시 적으세요.
- `guide.done`과 `feedback.when`에서는 변수, 출력과 `wired('a','b')`(전선으로 이어짐), `placed('slot')`(놓인 부품 id, 없으면 `''`), `recorded()`(가상 측정 개수)를 쓸 수 있습니다.
- `level`은 info, warn, error입니다.

### 촬영과 영상 분석 (플랫폼이 제공)

`clock`이 있고 scene에 `motion`으로 움직이는 부품이 있으면 플랫폼이 "촬영 시작"과 "영상 분석"을 자동으로 보여 줍니다. 패키지에 따로 적을 것은 없습니다. 학생은 촬영을 켜고 물체를 움직인 뒤, 60 fps 영상에서 기준 길이 두 점과 물체의 위치를 찍고 t–x, t–y 그래프의 기울기(속도)나 이차식(가속도)을 구해 표에 넣습니다. 한 번에 최대 10초를 찍습니다.

- 실제 길이를 아는 자나 눈금을 움직임과 같은 높이에 두고, 길이를 글자로 적으세요.
- 움직임과 나란한 화면이 되는 시점(바로 위 또는 정면)을 `views`에 넣으세요. 그 시점에서 물체와 자가 모두 보여야 합니다.
- 추적할 물체에는 가운데를 알 수 있는 표시를 넣으세요.
- 속도 칸의 단위는 `m/s`, `cm/s`, `mm/s`, 가속도 칸은 `m/s²`, `cm/s²`로 쓰세요. 이런 칸에는 `record`를 넣지 마세요.
- 시각 `t`가 같으면 `compute`의 결과도 같아야 합니다. 플랫폼이 프레임마다 다시 계산합니다.

### 학생이 직접 읽는 값

플랫폼은 `outputs`를 처음에 숨깁니다. 학생은 3D의 계기 화면과 눈금을 읽어 표에 적습니다. 그러므로 `columns`에 적을 값은 계기 화면(`display`)이나 눈금에서 읽을 수 있거나 영상 분석으로 구할 수 있어야 합니다. `launch`가 쓰는 속력과 방향은 학생에게 숫자로 보여 주지 않고 당긴 거리만 보여 줍니다.

## 6. simulation.js

격리된 Worker에서 실행됩니다. 네트워크, DOM, 저장소, `import`를 쓸 수 없습니다. 한 번 계산은 2.5초(처음 한 번은 8초)를 넘기면 멈춥니다. 같은 입력에는 같은 값을 돌려줘야 하며 난수를 쓰지 않습니다.

```js
LabAccess.define({
  compute({ state, t, wires, placements }) {
    return {
      outputs: { I: 0.05 },               // experiment.json outputs의 id. 알 수 없으면 null
      displays: { meter: { kind: 'digits', on: true, value: '50.0', unit: 'mA', footer: ['DC'] } },
      motion: { needle: 30 },
      messages: [],                        // { level, text }
    };
  },
  predict: (x, p, run) => x / p.R0,        // analysis가 있으면 필수. 숫자를 돌려준다
  derive: (p, run) => ({ G: 1 / p.R0 }),   // 선택: 매개변수로 만드는 목표값
  // whatIf가 있으면 필수. values에는 inputs의 모든 값이 들어온다.
  explore({ id, values: v, run }) {
    const I = v.V / v.R;
    return { results: { I, P: v.V * I },    // results의 id. 정할 수 없으면 null
      curve: [{ x: 0, y: 0 }, { x: v.V, y: I }], // curve를 적었을 때만. 600점까지
      note: '' };                           // 선택: 이 조건에서 알릴 점
  },
});
```

- `state`는 변수 값, `wires`는 `[단자, 단자]` 배열, `placements`는 `{ slot id: 부품 id }`입니다.
- 화면 `kind`: `digits`(value, unit, footer), `text`(lines), `wave`와 `plot`(divX, divY, traces: `[{color, label, y: [...]}]`, y는 가운데가 0인 눈금 칸 단위, badge, footer).
- 배선이나 부품이 빠졌으면 실제처럼 0이나 null이 나와야 합니다. 정답처럼 보이는 값을 내보내지 마세요.
- `compute`, `predict`, `explore`는 같은 물리식을 써야 합니다. 식을 함수 하나로 빼고 셋이 함께 부르세요.
- `explore`는 한 번에 40개쯤의 조건으로 불립니다. 한 조건을 0.05초 안에 계산하세요.

## 7. validation.json

`{ "rules": [ ... ] }`. 공통: `id`, `type`, `label`, `goal`(objectives의 id), `severity`, `source`, `why`, 선택 `runs: ["run id"]`, 선택 `affects: ["analyses의 id"]`.

`affects`는 이 규칙이 걸리면 못 하게 되는 분석입니다(매개변수 추정은 `"estimate"`). 빼면 플랫폼이 열의 쓰임으로 짐작합니다. 짐작이 틀리는 때, 예를 들어 냉각 측정이 빠져 가열 분석의 보정을 못 하는 때에 적습니다.

`severity`: `missing`(데이터 누락), `error`(측정 오류 가능성), `check`(추가 확인 필요). 나머지 상태인 ‘단위·형식 오류’, ‘불가능한 값’, ‘정상적인 실험 오차’, ‘현재 정보로 판단 불가’는 사이트가 스스로 정합니다. 이론값과 다르다는 까닭만으로 `error`를 쓰지 마세요. `missing`은 매뉴얼이 요구하거나 없으면 결과값을 계산할 수 없는 측정에만 쓰고, 매뉴얼에 없는 권장 측정은 `check`로 두고 `"optional": true`를 함께 적으세요.

`optional`: 매뉴얼에 없지만 해 보면 좋은 측정에 `true`로 적습니다. 하지 않아도 문제로 세지 않고 참고로만 알려 줍니다. `coverage`, `both_sides`, `spacing`, `repeats`에만 쓸 수 있습니다. 매뉴얼이 시킨 측정이나, 없으면 결과를 계산할 수 없는 측정에는 쓰지 마세요.

| type | 값 | 뜻 |
|---|---|---|
| `required` | `columns` | 빈칸이 없어야 함 |
| `repeats` | `by: [열]`, `count` | 같은 조건을 count번 이상 |
| `range` | `column`, `min`, `max`(숫자) | 벗어나면 계산에서 빼고 단위 오류를 살핌 |
| `saturation` | `column`, `limit` | 절댓값이 측정 한계에 닿음 |
| `outlier` | `column`, `by`, `threshold` | 같은 조건 3회 이상일 때 중앙값에서 threshold(비율) 넘게 벗어남 |
| `coverage` | `column`, `min`, `max`(식 가능), `count` | 구간 안에 서로 다른 점이 count개 이상 |
| `both_sides` | `column`, `center`(식), `minEach` | 기준점 양쪽을 모두 잼 |
| `spacing` | `column`, `min`, `max`와 `maxGap`(등간격 계획) 또는 `maxRatio`(이웃 비율) | 측정 간격 |
| `estimable` | | 목표값의 정밀도가 relSE에 닿음. analysis 필요 |

- 두 조건을 엇갈려 재는 표(예: A 5개 × B 9개)는 두 값을 한 숫자로 합친 조건 코드로 만들지 마세요. 추천에 그 코드가 그대로 나와 학생이 무엇을 잴지 알 수 없습니다. A의 값마다 그때의 B를 담은 `derived`를 하나씩 만들고(예: label `"A 1.5일 때 B"`, expr `"B / (1 - min(1, round(abs(A - 1.5) / 0.12)))"`, A가 다르면 빈칸이 됨) 각각에 `spacing`을 거세요. 그러면 빠진 B의 값을 그대로 알려 줍니다.
- `coverage`의 `min`과 `max`가 같으면 그 한 점을 쟀는지 봅니다.

- 식에는 매개변수와 목표값의 id를 쓸 수 있습니다. 데이터로 추정이 되면 추정값을, 아니면 설계값(`init`)을 넣어 계산합니다. 예: `"min": "tau"`, `"max": "tau*3"`.
- `source`에는 매뉴얼의 위치를 적습니다. 매뉴얼에 없는 기준이면 `"기본값 (매뉴얼에 없음)"`이라고 적습니다. 매뉴얼에 없는 반복 횟수나 간격을 매뉴얼이 정한 것처럼 쓰지 마세요.

## 8. test_cases.json

`{ "cases": [{ "name": "", "state": {}, "wires": "preset id", "t": 0, "expect": { "I": 0.05 }, "tol": 0.001, "source": "" }] }`

`whatIf`의 시험은 `"explore": { "id": "heat", "values": { "V": 10 } }`를 넣고 `expect`에 `results`의 id를 씁니다. 적지 않은 조건은 `manual` 값이 됩니다. 매뉴얼 조건 하나와 바꾼 조건 하나 이상을 넣으세요.

값이 없어야 하는 출력(예: 빗나가서 충돌 시각이 없음)은 `expect`에 `null`로 적습니다.

`tol`은 상대오차입니다. 기대값은 `simulation.js`를 실행해 얻지 말고 매뉴얼의 예제, 손계산, 따로 짠 코드에서 가져오고 `source`에 적습니다. 3개 이상, 극단 조건을 하나 이상 넣으세요.

## 9. sources.json

`{ "items": [{ "id": "s1", "title": "매뉴얼 이름", "kind": "수업 매뉴얼", "locator": "3쪽 실험 과정", "usedFor": "측정 범위", "url": "선택" }] }`

지어낸 문헌이나 주소를 넣지 마세요. 가정으로 정한 값도 `"kind": "가정"`으로 적습니다. 매뉴얼의 문장과 그림을 그대로 옮기지 말고 위치만 적으세요.

### manual_check.json

매뉴얼을 패키지로 바꾸기 전에 검산한 결과입니다. 매뉴얼의 원문은 고치지 않습니다.

```json
{ "checked": ["단위와 차원", "기호의 뜻", "절차와 기록 항목", "필요한 측정이 충분한지", "앞뒤가 맞는지"],
  "items": [{ "where": "3쪽 식 (4)", "problem": "열손실률의 단위가 J로 적혀 있다.", "level": "error", "grounds": "에너지를 시간으로 나눈 양이라 단위는 W다.", "suggest": "W로 적는다.", "used": "W로 계산했다." }] }
```

- `level`: `error`는 계산이나 차원으로 틀렸음을 보일 수 있는 것, `candidate`는 틀렸거나 빠졌을 수 있지만 확인이 필요한 것입니다. `used`(선택)는 패키지에서 어떻게 했는지입니다.
- 찾은 것이 없으면 `items`를 빈 배열로 둡니다. `checked`에는 실제로 검산한 것만 적습니다.

## 10. recommendation.js (선택)

기본 추천은 목표값의 예상 불확도가 가장 많이 줄어드는 조건을 고릅니다. 바꿀 때만 만듭니다.

```js
LabAccess.recommend(({ defaults, points, budget, fitted, run }) => ({ suggestions: defaults.suggestions, note: '안내' }));
```

`null`을 돌려주면 기본 추천을 씁니다. `suggestions`는 `[{ x, repeats, reason }]`입니다.

## 11. 예시 데이터

`assets/`의 CSV는 ‘시험용 가상 데이터’로만 보입니다. 파일 이름 앞에 `합성-`을 붙이고, `runs`가 있으면 이름에 run id를 넣으세요. 머리글은 `열 이름 (단위)` 형식입니다. 실제로 잰 값처럼 적지 마세요.
