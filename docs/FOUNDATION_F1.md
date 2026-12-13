# Merchant Globe Foundation F1

F1은 독립 웹 클라이언트와 플랫폼 독립 TypeScript 패키지, v0.9.1 경제를 재현하는 비교 환경을 추가한다. 시작 시점의 GitHub `main`과 비교 엔진 기준은 `36c806d70915086de68dbbb1f8e0405191373998`이다. [PR #41](https://github.com/SoontaekLim/merchant-globe/pull/41)은 작업 시작 시 미병합 초안이었다. 해당 PR의 `b9b722a`에 있는 v2.0 지침을 적용하고, F1은 최신 `main`에서 별도 브랜치로 개발했다.

## 변경 범위

| 경로 | 내용 |
| --- | --- |
| `package.json`, `package-lock.json`, `tsconfig.base.json`, `vitest.config.ts`, `.gitignore` | npm 워크스페이스, 고정 의존성, 공통 타입 설정, 테스트와 빌드 스크립트 |
| `apps/web/` | React + Vite 웹 셸, Chromium 렌더링 및 저장 보존 검사 |
| `packages/game-core/` | 세션 생성에 필요한 입력 타입과 경제 기준 메타데이터 조회. Node에서 가져올 수 있는 ESM과 타입 선언 생성 |
| `packages/game-content/` | v0.9.1 도시 5곳과 상품 12종의 ID 및 이름 |
| `tests/parity/` | 고정 커밋의 레거시 엔진 재생기, 시나리오, JSON 기준값과 Vitest 검증 |
| `.github/workflows/ci.yml` | 기존 작업에 Foundation 워크스페이스 검증 작업 추가 |
| `README.md`, `docs/FOUNDATION_F1.md` | 실행 절차와 검증 보고서 |

의존성은 웹 클라이언트 → 코어 → 콘텐츠 순서다. 코어와 콘텐츠의 TypeScript 구성은 Node 및 브라우저 전역 타입을 가져오지 않는다. F1 클라이언트는 정적 카탈로그를 표시하며 저장소 접근이나 시간 진행을 수행하지 않는다. 기존 프로토타입, 클래식 모드와 Sites 프로젝트는 그대로 실행된다. 실제 경제 엔진 이관과 저장 어댑터는 F2 범위다.

## 비교 기준과 재현

`tests/parity/legacy.ts`는 고정 커밋의 `game-core.js`와 `realtime-core.js`를 Git에서 읽는다. 고정 커밋을 포함하는 체크아웃이 필요하다. 얕은 체크아웃이면 해당 커밋을 가져온 뒤 실행한다. 두 레거시 모듈은 테스트 프로세스의 전역 객체와 분리된 환경에서 실행한다. 현재 워킹 트리의 프로토타입 변경은 기준값에 반영되지 않는다.

각 JSON에는 기준 커밋과 형식 버전, 시드, 시작 시각, 시계 배율, 시간순 명령, 결과 및 상태가 들어 있다. 상태에는 현금, 화물, 신선도, 현지 가격, 운송 상태, 장부와 RNG 위치가 포함된다. 저장 시점에는 실제 레거시 재생 기록 또는 전체 체크포인트를 보존한다.

| 시나리오 | 확인 범위 |
| --- | --- |
| `trade-and-arrival` | 미방문 시세, 혼합 화물, 적재 확장, 틱 시점의 거래 거부, 운송 중 거래 거부, 정확한 도착 시각, 행동 기록 및 체크포인트 복원 |
| `intel-and-route-events` | 정보망 투자, 오래된 시세, 부분 시장 보고, 정체로 바뀐 운송비 및 일수 |
| `offline-recovery` | 물류 투자, 운송 중 시계 배율 변경, 365일 분할 복구, 부분 저장 재접속 및 시계 역행, 연속 실행과 최종 체크포인트 일치 |

기준값은 F2에서 같은 입력을 받을 엔진에 대한 기대 결과다. F1의 Vitest는 레거시 재생이 커밋된 JSON과 정확히 일치하는지 검사한다. F2 구현에서는 해당 JSON의 세션과 명령을 사용하고 결과와 상태를 단계별로 대조한다. 체크포인트와 엔진 조회 원본에는 내부 시장 정보가 포함되므로 테스트 자료로만 사용한다. 클라이언트로 전달할 시장 정보는 F2에서 별도 조회 계약으로 검증한다.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npx.cmd --no-install playwright install --only-shell chromium
npm.cmd run test:browser
```

`npm.cmd run fixtures:legacy`는 커밋된 JSON을 재생성한다. 기준값에 차이가 생기면 원인을 먼저 확인한다. 일반 테스트는 JSON을 읽기만 한다.

## 검증 결과

| 명령 또는 검사 | 로컬 결과 |
| --- | --- |
| `npm.cmd ci` | 루트 잠금 파일로 설치 성공 |
| `npm.cmd run typecheck`, `npm.cmd run build` | 코어·콘텐츠 타입 및 웹과 비교 도구 타입 검사, 웹 프로덕션 빌드 통과 |
| `npm.cmd test` | Vitest 7개 통과. 기준 재생 3건과 카탈로그, 거래·도착, 시세·이벤트, 장기 복구 검증 |
| `npm.cmd run test:browser` | Chromium 320/360/390/430/1280px 및 390×640 샌드박스 iframe 통과. 테스트용 실시간 v0.9.1·실시간 v1·클래식 저장 키와 값 유지 |
| `npm.cmd --prefix prototype/web-v0 test` | 기존 테스트 파일 19개 통과 |
| `npm.cmd --prefix prototype/web-v0 run simulate:quick` | RandomBot 및 GreedyBot 각 10회 실행 완료. 기존 밸런스 조사 경고 출력 |
| `npm.cmd --prefix prototype/web-v0 run simulate:ci` | GreedyBot 100회 실행 완료. 완주율 98%, 인삼 수익 집중(38%) 경고 |
| 프로토타입에서 `python tests/smoke_test.py` | v0.9.1 개발 서버, 실시간 및 클래식 응답 검사 통과 |
| 프로토타입에서 `node tests/mobile-browser.js` | 기존 5개 화면 너비, 샌드박스 내 초기화 및 iframe 검사 통과 |

Windows에서 Node 22.16.0과 Python 3.11.0으로 로컬 검증했다. 개발 환경의 브라우저 캐시를 지정해 Playwright를 실행했다. 실제 iOS·Android 기기와 Sites 호스트 검증은 F1 로컬 실행 범위에 포함되지 않았다.

## F2 착수 조건

F1의 비교 기준으로 Game/GameV091과 RealtimeSession을 단계별로 이관할 수 있다. F1 PR의 기존 및 신규 CI 완료 상태와 v2.0 문서 PR의 검토 상태를 확인한 뒤 F2를 별도 브랜치에서 시작한다. 이관 완료 기준은 TypeScript 코어에서 동일 행동·시간·시드의 결과, 체크포인트, 복구가 일치하고 새 저장 영역이 기존 저장과 독립적으로 작동하는 것이다.
