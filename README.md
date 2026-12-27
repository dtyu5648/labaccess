# LabAccess

**실험실의 제약을 넘어, 매뉴얼에서 시작하는 탐구.** ChatGPT Edu를 활용해 대학 실험 매뉴얼을 인터랙티브 3D 실험실로 전환하고, 실험 전의 반복 실습부터 실험 중의 데이터 검증, 실험 후의 확장 탐구까지 지원하는 학습 플랫폼입니다. 실제 실험을 대신하지 않습니다.

1. ChatGPT Edu가 매뉴얼을 읽어 실험 패키지(ZIP)를 만듭니다. 규격과 지시문은 [`docs/`](docs)에 있습니다.
2. 사이트가 ZIP을 검사하고 3D 장비로 보여 줍니다. 사이트 코드는 고치지 않습니다.
3. 학생이 예습하고, 실측값을 넣고, Exit Check로 못 하게 되는 분석과 다음에 잴 조건을 확인합니다. 실험이 끝나면 What-if Lab에서 조건을 바꿔 봅니다.

사이트에는 서버와 AI API가 없습니다. 데이터와 가져온 패키지는 사용자의 브라우저에만 저장됩니다.

## 실행

```bash
npm install
npm run dev                      # 개발
npm run check && npm test        # 형식 검사, 계산·규칙 시험
npm run build
npx playwright install chromium  # 처음 한 번
npm run e2e                      # dist를 실제 브라우저로 조작하는 시험
```

## GitHub Pages

저장소의 `main`에 올리면 `.github/workflows/pages.yml`이 시험, 빌드, 배포를 합니다. 처음에는 저장소 Settings → Pages → Source를 **GitHub Actions**로 바꿔 주세요. 주소가 `사용자.github.io/저장소이름/`이어도 그대로 열립니다.

## 누가 만들었나

- 플랫폼, 전류가 만드는 자기장, 개발용 견본(RLC, 물의 냉각): Claude Code
- 매뉴얼에서 만든 실험 패키지(당구의 역학, 에너지의 모습, 로렌츠힘, 알부민 농도 재기): ChatGPT Edu. Claude Code가 시험하고 고칠 점을 알려 주면 ChatGPT Edu가 고쳤습니다. 알부민은 첫 ZIP 그대로입니다. 각 패키지의 `manifest.json` `generator`에 만든 도구를 적습니다.

## 다른 자료를 바탕으로 만든 실험

`packages/albumin-biuret-standard-curve`는 [Determine Unknown Albumin Concentration](https://med.libretexts.org/Courses/Chabot_College/BIOS43_Lab_Manual/02%3A_Determine_Unknown_Albumin_Concentration)(Harmony Folse, Patricia Wu, Chabot College, Medicine LibreTexts, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ko))을 바탕으로 ChatGPT Edu가 고쳐 만들었습니다. 이 폴더도 CC BY-SA 4.0을 따릅니다. 원문과 사진은 넣지 않았습니다. 흡광도는 가정한 모델의 값이며 원저자가 확인하거나 보증한 것이 아닙니다.

## 문서

[사용 설명서](docs/USER_GUIDE.md) · [패키지 규격](docs/SPEC.md) · [ChatGPT 생성 지시문](docs/chatgpt-prompt.md) · [ChatGPT 스킬](docs/skill/SKILL.md) · [개발 문서](docs/DEVELOPER.md) · [보안과 한계](docs/LIMITS.md)
