# Merchant Globe — Sites PoC 01

기준: v0.9.1 / 5baee0df362f58baed7a415bf7043d11eb2ce68b. 경제 기반 CI #129/#130 성공. 이 패키지는 Sites로 실제 배포하는 코드가 아니라 배포 입력과 호환성 검증 도구이다. 공개 배포, DB, 인증, MCP, AI 호출, API, 지도, 게임 UI 재설계 없음.

## 생성
Linux/WSL 또는 Git의 LF checkout에서 저장소 루트 기준:
```sh
node prototype/sites-poc/build.js
node prototype/sites-poc/test.js
```
dist/는 생성물이며 Git에 커밋하지 않는다. Git blob 해시로 원본 정적 파일 15개를 고정하고 SHA-256 manifest를 생성한다. CRLF checkout은 원본과 바이트가 다르면 실패한다. Python server.py나 Node 백엔드는 배포에 필요하지 않다. 브라우저 전역 스크립트와 기존 HTML/CSS 그대로 사용; 기존 30일 클래식 링크도 유지. CI artifact로 dist를 내려받을 수 있다.

## Work / Codex에서 Sites 미리보기 생성
현재 채팅은 Sites 생성 기능이 없으므로 ChatGPT 웹 Work 또는 데스크톱 Work/Codex에서 @Sites를 선택해 새 사이트를 생성한다. GitHub의 이 브랜치 및 dist artifact를 입력으로 사용. 프롬프트:
```text
@Sites Merchant Globe v0.9.1 비공개 호환성 PoC website를 만들어줘.
GitHub SoontaekLim/merchant-globe의 feat/sites-poc-v0.9.1 브랜치에서
prototype/sites-poc/build.js로 생성한 dist의 HTML/CSS/JS를 바이트 그대로 재사용해.
index.html을 시작 페이지로 제공하고 classic.html 및 모든 상대경로 정적 자산을 유지해.
필요한 호스팅 래퍼만 추가하고 manifest의 원본 파일 해시를 확인해.
기존 경제 엔진을 React 등으로 재작성하거나 변경하지 마.
Python 서버, DB, 자체 로그인, 외부 API, AI, MCP, 공개 공유를 추가하지 마.
새 테스트 저장만 사용하고 기존 로컬 저장 이전은 하지 마.
미리보기를 생성하고 콘솔 오류와 정적 파일 404, 매입/이동/판매, 저장/새로고침,
속도 변경, 장기 복원, JSON 플레이 기록 내보내기, 클래식 링크를 확인해.
검증 결과와 변경 파일, 해시 차이, 제약을 알려줘. 공개 배포 금지.
비공개 미리보기 검토 전 Deploy하지 마.
```

## 판정
- POC-01a: CI 정적 파일 해시, 링크, 브라우저 전역 경제 실행 및 동일 시드/행동 상태 비교. 30시드 × 9상태 비교, 365일 복원 포함. Node VM은 실제 브라우저나 Sites 호스트를 대체하지 않는다.
- POC-01b: Work/Codex에서 실제 Sites 미리보기 생성 후 브라우저 스크립트 로드, CSP, 타이머, localStorage 허용 및 동일 origin 재접속, Blob 다운로드, 모바일 표시, classic.html 링크 확인. 동일 시드 비교를 호스트에서도 수행하고 결과 기록. 호스팅 래퍼가 정적 자산을 변경하면 diff 검토 전 승인 금지.
- POC-02: 미리보기 검토 후 소유자 전용으로만 Deploy 승인 여부 결정. 공개 URL 공유 금지. 계정/워크스페이스 접근 설정 확인.
- 저장: 기존 키는 원본 유지, localStorage는 origin 별로 분리. 실제 Sites 저장 영속성 미검증. 기존 로컬 저장을 가져오지 않으며 플레이 기록 JSON은 복원용 저장이 아니다.
- 한계: 로컬 클라이언트 경제이며 조작 방지/멀티플레이/서버 권위 없음. 실제 Sites 생성·배포·호스트 검증은 이 PR에서 수행하지 않는다.

공식 안내: https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
