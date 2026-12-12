# Sites mobile UI 1 — private preview

기준: bda49f9a2ed7b7be8c353d53ff20a3683709dff5, PR #33 병합. 통합 CI #141 및 Chromium CI #2 성공(320/360/390/430/1280px). 브라우저 테스트 스크린샷: https://github.com/SoontaekLim/merchant-globe/actions/runs/48994240353/artifacts/16624667254

기존 운영 v0.9.1의 원본 경제 기준 5baee0df362f58baed7a415bf7043d11eb2ce68b 유지. 정적 15개 런타임 자산 중 index.html, realtime-app.js, realtime.css만 변경되었다. 나머지 12개는 원본 바이트와 일치. 독립 의뢰 모듈은 실제 연결되지 않았으므로 패키지에 포함하지 않는다. 기존 0.9.1 저장 키/스키마, 클래식 모드 유지. 이 패키지는 새 경제 버전이 아니라 UI 검토 버전이다.

CI에서 고정 모바일 revision 및 원본 경제 revision을 각각 checkout한다. Git blob/SHA-256 검증, 실제 변경 자산 목록 검사, 30시드 270 상태의 원본 경제와 브라우저 전역 비교(365일 복원 포함)를 수행한다. 결과물 dist/에는 원본 15개와 manifest만 포함한다. 기존 Sites PoC 기준선은 수정하지 않는다.

## Work/@Sites 적용 지침

기존 Merchant Globe 사이트의 새 비공개 검토 버전을 생성한다. 현재 운영 버전을 유지하고 Deploy하지 않는다. 이 브랜치의 CI artifact merchant-globe-sites-mobile-ui-1 또는 위 고정 커밋의 기존 정적 파일 15개를 입력으로 사용한다. manifest를 확인하고 파일을 그대로 사용한다. 별도 React 재작성, DB, 로그인, API, AI, 공개 공유 금지.

- 모바일 320/360/390/430 및 PC 1280에서 메뉴/상품 상세/뒤로가기/가로 넘침/하단 메뉴 safe-area/터치 영역 확인.
- 시장→매입→이동→도착→화물 판매, 운송 중 잠금, 날짜/시세, 저장/복원, 더보기의 속도/JSON/클래식 링크 검증. 의뢰 탭은 준비 중 표시만.
- 기존 저장을 덮어쓰거나 삭제하지 않는다. 미리보기의 격리 테스트 저장 또는 별도 브라우저 컨텍스트 사용. 운영과 동일 origin을 공유하는 경우 테스트 전에 중단하고 격리 가능 여부 보고.
- 15개 정적 파일 및 콘솔 오류 확인. HTML 플랫폼 삽입 스크립트와 저장 패키지 원본 해시를 구분. 운영 사이트 소유자 접근 제한 유지.
- 현재 검토 버전과 운영 버전 구분, 화면 캡처 및 결과 보고. 사용자 검토와 승인 전 Deploy 금지.

Chromium 자동 검증은 실제 Sites 호스트/iOS Safari/Android 기기 검증을 대신하지 않는다. 실제 비공개 미리보기 생성 도구는 Work/Codex에서만 접근 가능하며 이 PR에서는 배포하지 않는다.
