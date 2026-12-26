# LabAccess

**From Manual to Experiment.** 실험 매뉴얼을 3D 가상 실험으로 바꾸고, 실험실을 나가기 전에 실측 데이터가 충분한지 확인하는 정적 웹사이트입니다.

1. ChatGPT Edu가 매뉴얼을 읽어 실험 패키지(ZIP)를 만듭니다. 규격과 지시문은 [`docs/`](docs)에 있습니다.
2. 사이트가 ZIP을 검사하고 3D 장비로 보여 줍니다. 사이트 코드는 고치지 않습니다.
3. 학생이 예습하고, 실측값을 넣고, Exit Check로 빠진 측정과 다음에 잴 조건을 확인합니다.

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
- 매뉴얼에서 만든 실험 패키지(당구의 역학): ChatGPT Edu. Claude Code가 시험하고 고칠 점을 알려 주면 ChatGPT Edu가 고쳤습니다. 각 패키지의 `manifest.json` `generator`에 만든 도구를 적습니다.

## 문서

[사용 설명서](docs/USER_GUIDE.md) · [패키지 규격](docs/SPEC.md) · [ChatGPT 생성 지시문](docs/chatgpt-prompt.md) · [ChatGPT 스킬](docs/skill/SKILL.md) · [개발 문서](docs/DEVELOPER.md) · [보안과 한계](docs/LIMITS.md)
