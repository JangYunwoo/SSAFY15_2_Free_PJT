# 그림 총 배틀로얄 데모 검증

날짜: 2026-10-23. [실행·에셋 교체 안내](../drawn-gun-battle-demo.md). 테스트 결과는 현재 구현의 정확성에 대한 증거이며 재미·재방문율이나 운영 준비 완료를 뜻하지 않는다.

## 자동 검증

| 검증 | 결과 | 범위 |
|---|---|---|
| 백엔드 Battle + 기존 Survival | 56개 통과, 실패·스킵 0 | 새 배틀 19개 + 기존 서바이벌 회귀 |
| 프론트 Battle + 기존 Survival | 47개 통과, 실패·스킵 0 | 새 배틀 11개 + 기존 규칙·통신·그림 회귀 |
| Vite 프로덕션 빌드 | 성공 | 앱 등록과 CSS·공통 JSON 포함, 기존 대형 청크 경고 있음 |
| Chrome 1440×900 화면·입력 | 통과, pageerror 0 | 작업실·빈손·교전·강화·관전·로컬 사격 연습 |

백엔드 실행: Java 21에서 `backend` 폴더의 `./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' --offline`.

프론트 실행: `frontend` 폴더에서 다음 명령을 사용했다.

```sh
node --test tests/battle-royale.test.js tests/survival-client.test.js tests/survival.test.js tests/survival-rewards.test.js
npm run build
```

`BattleMatchTest`는 빈손과 첫 총 배치, 외형과 분리된 발사 원점·수치, 총 버리기/재획득의 탄약 보존, 동시 줍기 1인 소유, 장전·회복 취소, 강화 토큰·자동 선택·상한, 오래된 입력·끊긴 입력, 엄폐물과 비공개 위치, 동시 최후 사망, 30초 재접속, 5인 시작점, 다음 원 포함·걸을 수 있는 중심·원 피해, 라이플 연속 사격과 회복을 확인한다.

`BattleStoreTest`는 실제 JDBC와 Spring 트랜잭션 프록시로 작품 수정 충돌·전송용 외형 압축, 결과 멱등성, 한 참가자의 저장 실패 시 전체 롤백, 이전 서버 경기 중단 처리를 확인한다. **H2 PostgreSQL 호환 모드**를 사용했고 실제 V62 DDL에서 시간 타입만 H2 표현으로 바꿨다. 실제 PostgreSQL 검증으로 간주하지 않는다.

`BattleTransportTest`는 실제 내장 Tomcat과 JDK WebSocket 클라이언트 4개를 연결해 빈손 시작, 총 줍기, 다른 playerId를 보낸 입력이 실제 접속자에게만 적용되는 것을 확인한다. 로그인 principal은 테스트 전용 필터로 주입하고 저장소는 mock이다. 실제 계정 로그인부터 DB까지 잇는 전체 E2E는 아니다.

## 화면 증거와 재현

브라우저 fixture는 실제 `BattleRoyaleGame` 클래스와 Three.js 렌더러를 사용한다. 서버 요청만 메모리 fixture로 교체하며, 실제 서비스 코드에는 테스트 계정이나 대체 서버를 추가하지 않았다. 연습 표적은 명시적인 로컬 사격 연습이며 온라인 참가자가 아니다.

Vite를 실행한 뒤 `frontend`에서 `node tests/battle-browser-smoke.mjs`를 실행한다. Playwright가 설치된 기존 런타임을 사용하며 아래 환경 변수를 선택적으로 지정한다.

- `BATTLE_PREVIEW_URL`: 기본 `http://127.0.0.1:5188`.
- `PLAYWRIGHT_MODULE`: 기존 Playwright 패키지의 모듈 경로. 없으면 표준 `playwright` 패키지 import.
- `CHROME_PATH`: 사용할 기존 Chrome 실행 파일. 없으면 Playwright 기본 브라우저.

이 세션은 호스트에 이미 설치된 Playwright와 Chrome을 사용했다. 추가 브라우저·의존성을 설치하지 않았다. [기계 판독 결과](../evidence/battle-demo/browser-checks.json)는 외형 저장 revision=2, 빈손 무기 메시 숨김, 두 빈 슬롯, pickup·reload 전송, 그림 스코프가 없어도 라이플 zoom=44, 발급된 강화 토큰 전송, 스냅샷 후 관전 패널 재등장 없음, 연습 표적 적중, pageerror=0을 확인한다.

| 화면 | 증거 |
|---|---|
| 계정별 카테고리 작업실 | [workshop.png](../evidence/battle-demo/workshop.png) |
| 시작 무기 없는 HUD와 근처 총 안내 | [empty-start.png](../evidence/battle-demo/empty-start.png) |
| 교전·안전지대·카테고리와 탄약 | [combat.png](../evidence/battle-demo/combat.png) |
| 무적 없는 강화 선택과 기한 | [upgrade.png](../evidence/battle-demo/upgrade.png) |
| 탈락 후 관전 | [spectating.png](../evidence/battle-demo/spectating.png) |
| 보상·기록 없는 사격 연습 | [training.png](../evidence/battle-demo/training.png) |

초기 검증에서 총을 버렸다 다시 주우면 예비 탄약 1발이 생기는 오류와 빈손 시작 때 이전 미리보기 총 메시가 남는 오류를 발견해 수정했다. 서버 상태 보존 테스트와 브라우저 무기 비표시 검증에 각각 재현 조건을 남겼다.

## 남은 실제 환경 확인

- 호스트 Docker 데몬이 실행 중이 아니어서 실제 PostgreSQL migration·동시 저장 검증은 수행하지 못했다. H2 결과와 구분한다.
- 실제 로그인 계정 4~8명으로 연결, 6~8분 경기 완료, 새로고침·재접속, 결과 저장과 재매칭을 한 번에 확인해야 한다.
- WAN 지연·패킷 손실·여러 방 동시 부하에서 서버 틱 지연, 전송 크기와 프레임을 측정하지 않았다. 게임은 단일 서버 메모리 방 모델이다.
- 사용자 제작 맵·총·장비 에셋이 전달되면 충돌·가림·첫 무기 실제 경로·최종 원 접근성·시야를 다시 검증한다.
- 모바일·게임패드·실제 사용자 접근성·재방문율·전체 분석 이벤트 수집은 이번 자동 검증 범위 밖이다. 첫 반복 플레이 실험은 데모 실행 안내의 절차를 따른다.

커밋·푸시·배포는 수행하지 않았다. 이 작업과 무관하게 이미 변경 중이던 부동산·하우징·지도 파일은 작업 대상으로 삼지 않았다.

## 추가 로컬 실행 확인

같은 날 후속 요청으로 실제 로컬 실행을 확인했다. 권한을 갖춘 프로세스에서는 기존 Docker PostgreSQL 16.15에 접근할 수 있었다. 기존 `seoulisland_local`은 V33·V34 체크섬 불일치로 기동 검증을 통과하지 못해 수정하지 않고 보존했다. 별도 `seoulisland_battle_demo` DB에서 V62를 포함한 전체 60개 마이그레이션 적용과 서버 기동이 성공했다.

프론트 `http://127.0.0.1:5173/`, 백엔드 8080을 실행했고 프록시 HTTP 200, liveness HTTP 200, PostgreSQL의 V62 성공 상태를 확인했다. 차량 AI Worker가 필요 없는 `battle-demo` 실행 프로필과 기존 DB 비밀번호를 사용했다. 데모 전용 계정을 준비해 실제 회원 로그인·주민 초기 설정·야외 배틀로얄 작업실·라이플 사격 연습까지 진입했다. 실제 실행 화면 (개발 작업 폴더의 로컬 기록, MR 미포함). 실제 계정 4~8명의 전체 경기 검증은 여전히 남아 있다.
