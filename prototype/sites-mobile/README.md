# Sites Renaissance art v1 — private preview

기준: 36c806d70915086de68dbbb1f8e0405191373998, PR #39 병합. 통합 CI #155 및 Chromium CI #7 성공 (320/360/390/430/1280px, 짧은 viewport, 390x640 iframe, allow-modals 없는 새 게임). 스크린샷: https://github.com/SoontaekLim/merchant-globe/actions/runs/49026380729/artifacts/16639355668

사용자가 승인한 15~16세기 교역 시대 프리뷰의 실제 게임 통합 버전. 타이틀 항구/로고/시작 버튼, 양피지·청록·황동 테마, 반실사 상품 12종, 메뉴·기능 아이콘. 기존 실시간 앱 셸과 새 게임 확인창 수정 포함. 거래 시작은 기존 세션을 표시하며 저장을 초기화하거나 경제 시계를 정지하지 않는다. 의뢰 탭은 준비 중이다. 실제 도시 지리와 경제 상품 이름/수치 유지. 원본 제공 이미지 이용 권리는 공개 배포 전 별도 확인한다.

기존 운영 v0.9.1 원본 경제 기준 5baee0df362f58baed7a415bf7043d11eb2ce68b 유지. 기존 15개 런타임 자산 중 index.html, realtime-app.js, realtime.css만 원본과 다르다. 직전 reset-fix 패키지와 비교하면 index.html, realtime-app.js만 변경. merchant-theme.css 1개와 아트 25개가 추가되어 총 41개 런타임 파일이다. 목재 이미지는 기존 게임 상품 ID timber에 맞춰 art-timber.webp로 등록했다. 기존 저장 키/스키마, 클래식, 경제 엔진 유지. 아직 연결되지 않은 trade-contracts.js는 포함하지 않는다. 이전 패키지는 PR #38 병합 7c3b50a 및 당시 artifact에 보존.

CI는 고정 revision 두 개를 checkout하고 모든 41개 파일의 Git blob/SHA-256, 원본 15개 대비 변경 허용 목록, HTML/CSS 참조, 12 상품 ID별 이미지, WebP/SVG 파일 형식을 검사한다. 30시드 270 상태 원본 경제 vs 패키지 브라우저 전역 비교(365일 복원 포함)도 유지한다. dist에는 41개 정적 파일과 manifest.json만 포함. 기존 Sites PoC 기준선은 수정하지 않는다.

## Work/@Sites 적용 지침

기존 Merchant Globe 사이트의 **새 비공개 검토 버전**을 생성한다. 현재 운영 버전은 유지하고 Deploy하지 않는다. 이 PR의 성공한 패키지 CI artifact merchant-globe-sites-renaissance-art-v1을 입력으로 사용한다. manifest를 확인하고 41개 정적 파일을 바이트 그대로 사용한다. 별도 React 재작성, 외부 이미지 URL, DB, 로그인, API, AI, 공개 공유 금지.

- 타이틀: 항구 배경/로고/거래 시작 버튼 이미지가 모두 표시되며 화면에 맞는지 확인. 클릭 후 기존 저장 상태를 유지하고 실제 시장으로 진입한다. 재접속도 확인한다.
- 320/360/390/430px 모바일, 390x480 짧은 viewport, 390x640 iframe 및 PC 1280px 검증. HUD·하단 메뉴 고정, 중앙 스크롤, 가로 넘침, touch target, 상세/뒤로가기와 스크롤 복원 확인.
- 시장/상품 상세/화물에서 반실사 이미지 12종(목재 art-timber.webp 포함), 메뉴 아이콘, 이동 장면, 의뢰 placeholder 및 더보기 가독성 확인. 모든 아트/스타일/스크립트 정상 로드 및 콘솔 오류 확인. 390x844 타이틀/시장/상세/화물/이동/의뢰/더보기와 PC 화면 캡처 제공.
- 격리 테스트 저장에서 매입→이동→도착→판매, 운송 잠금, 시세 갱신, 기존 v0.9.1 저장 복원, 새 게임 취소/확인/재접속, 속도 및 JSON 검증. 새 게임 확인 시 서울/Day 1/10,000원/빈 20칸. 운영과 동일 origin을 공유하는 경우 테스트 전에 중단하고 격리 가능 여부 보고.
- 기존 사이트 주소, 비공개 설정, 소유자 및 기존 초대 테스터의 권한, 운영 저장 데이터 유지. 기존 초대 테스터 제거 금지. HTML 플랫폼 삽입 스크립트와 저장 패키지 원본 해시 구분.
- 현재 검토 버전과 운영 버전을 구분해 보고. 사용자 화면 검토 및 승인 전 Deploy 금지.

Chromium CI는 실제 Sites 호스트 및 iOS/Android 실기기 검증을 대신하지 않는다. 이 PR은 패키지 준비이며 실제 Sites 생성/배포는 별도 Work/Codex 작업이다.
