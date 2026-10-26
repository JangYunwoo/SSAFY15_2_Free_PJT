# 그림 총 배틀로얄 데모 검증

날짜: 2026-10-23. [실행·에셋 교체 안내](../drawn-gun-battle-demo.md). 테스트 결과는 현재 구현의 정확성에 대한 증거이며 재미·재방문율이나 운영 준비 완료를 뜻하지 않는다.

## 구현 당시 검증 기록

다음 56개/47개 및 Chrome 화면 결과는 최초 구현 채팅의 기록이다. 최신 main에서의 MR 검증은 아래 별도 절에 구분한다.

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

`BattleStoreTest`는 실제 JDBC와 Spring 트랜잭션 프록시로 작품 수정 충돌·전송용 외형 압축, 결과 멱등성, 한 참가자의 저장 실패 시 전체 롤백, 이전 서버 경기 중단 처리를 확인한다. **H2 PostgreSQL 호환 모드**를 사용했고 실제 배틀 마이그레이션 DDL에서 시간 타입만 H2 표현으로 바꿨다. 실제 PostgreSQL 검증으로 간주하지 않는다.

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

- 최초 구현 때 Docker가 꺼져 실제 PostgreSQL 검증을 하지 못했다. MR 준비 중 별도 PostgreSQL 테스트를 추가했으며, 아래 결과를 따른다.
- 사람이 직접 브라우저를 조작하는 4~8인 경기, 교전·강화·새로고침과 재매칭은 추가 확인이 필요하다. 실제 로그인 세션을 사용하는 자동 클라이언트의 경기 수명주기 검증은 아래 후속 결과를 따른다.
- WAN 지연·패킷 손실·여러 방 동시 부하에서 서버 틱 지연, 전송 크기와 프레임을 측정하지 않았다. 게임은 단일 서버 메모리 방 모델이다.
- 사용자 제작 맵·총·장비 에셋이 전달되면 충돌·가림·첫 무기 실제 경로·최종 원 접근성·시야를 다시 검증한다.
- 모바일·게임패드·실제 사용자 접근성·재방문율·전체 분석 이벤트 수집은 이번 자동 검증 범위 밖이다. 첫 반복 플레이 실험은 데모 실행 안내의 절차를 따른다.

최초 구현 단계에서는 커밋·푸시·배포를 수행하지 않았다. MR 준비는 별도 브랜치에서 진행하며 원래 작업 폴더와 독립 3D 에셋을 보존한다.


## 최신 main 기준 MR 검증 (2026-10-23)

기준 main: `7427cdb90e66cfd3025066cee69687b5715d5330`. 이미 병합된 부동산·미니맵 변경은 재적용하지 않았고 축구 멀티플레이 등록도 보존했다. 독립 3D 에셋, 원시 조사 결과, 개인 세션 기록은 제외했다. 포함한 PNG는 정적 설계 또는 합성 fixture 화면이며 실제 사용자 자료가 아니다.

| 실행 명령 / 시나리오 | 관찰 결과 |
|---|---|
| Java 21: `./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' postgresTest --tests '*BattlePostgresTest' bootJar --offline` | 관련 단위/통신 56개 + PostgreSQL 6개, 실패·오류·스킵 0; bootJar 성공 |
| `npm ci --ignore-scripts --no-audit --no-fund` 후 `npm test` | 프론트 전체 865개 통과, 실패·스킵 0 |
| `npm run build` | 성공; 기존 대형 번들 경고 유지 |
| 실제 로그인 2개 계정과 JDBC 세션, CSRF 없는 PUT | 익명 401, CSRF 누락 403, 정상 저장 200, 충돌/잘못된 카테고리 400, 다른 계정 작품 비노출 |
| PostgreSQL 16 Testcontainers 빈 DB와 전체 Flyway | 기존 마이그레이션을 보존하고 V20261023033345 적용 성공; 실제 로컬/운영 DB 미사용 |
| 작품 동시 수정·결과 중복/롤백·이전 서버 복구 | 동시 수정 1건만 성공, revision 2; 결과 재확정 중복 없음; 한 참가자 FK 오류 시 전체 결과 롤백; 확정 기록 유지 |

실제 Spring 컨텍스트 검증에서 `@Repository`의 JPA 예외 변환이 도메인 검증 실패를 데이터 접근 예외로 감싸 500으로 만드는 것을 발견했다. JdbcClient의 SQL 예외 변환을 유지하면서 저장 컴포넌트의 검증 예외가 컨트롤러의 400 처리에 도달하도록 수정하고 위 HTTP 회귀 검사로 확인했다.

새 마이그레이션은 저장소 지침의 `scripts/new-migration.sh drawn_gun_battle`로 생성했다. 원본 로컬 V62는 미게시 초안으로 그대로 보존했으며 적용된 기존 파일을 수정하거나 이름을 바꾸지 않았다. 새 테이블 3개만 추가하고 기존 데이터는 변경하지 않는다.

이 MR 준비 단계에서 브라우저 화면 검사는 다시 실행하지 않았다. 위 Chrome/PNG 자료는 최초 구현 시 합성 fixture 검증이며, 이 시점에는 실제 로그인 4~8인 경기·재매칭 검증이 미실행이었다. 이후 자동 클라이언트 검증은 아래 후속 절에 기록하며, 사람의 브라우저 플레이와 WAN/부하/성능은 여전히 미실행이다. Java deprecated/unchecked 및 JVM class sharing 경고가 있었으며 이를 테스트 통과와 구분한다. 승인·병합·배포는 수행하지 않는다.


## 실제 로그인 세션 4인·8인 후속 검증 (2026-10-23)

`./gradlew postgresTest --tests '*BattleSessionPostgresTest' --offline`를 Java 21에서 실행했다. 매개변수 검사 2개가 실패·오류·스킵 없이 통과했다. 전체 실행은 약 5분 47초였다. 기존 서버 판정·규칙·스케줄러·DB 설정은 변경하지 않고 테스트만 추가했다.

| 인원 | 테스트 벽시계 시간 | 경기 시뮬레이션 시간 | 저장 결과 |
|---|---:|---:|---:|
| 4 | 172초 | 166.95초 | 4건 |
| 8 | 134초 | 128.30초 | 8건 |

임시 PostgreSQL 16에 테스트 계정을 가입·로그인시키고 실제 JDBC 세션 쿠키와 CSRF로 방에 참가했다. JDK WebSocket 클라이언트 4개/8개가 동일 방에 접속하고 방장의 정상 시작 요청으로 경기가 시작됐다. 빈손·회복 0개와 4인 360초/8인 480초 최대 시간을 확인했다. 한 참가자가 정상 연결 종료 후 같은 세션으로 재접속해 본인과 체력을 유지했고, 각 참가자는 정상 이동 입력으로 근처 총을 주웠다.

총을 얻은 위치에 머문 상태에서 실제 20Hz 스케줄러와 안전지대 피해로 경기를 끝까지 진행했다. 서버 시간·방 상태·좌표·체력·결과를 직접 수정하지 않았고 서비스 메서드나 테스트 principal 주입도 사용하지 않았다. 마지막 생존/탈락으로 제한 시간 전에 정상 종료됐으므로 6분·8분 전체 제한 시간을 소진한 검증은 아니다.

모든 클라이언트가 결과 저장 완료 스냅샷을 받았으며 DB의 finished 상태와 참가자 수만큼의 결과를 확인했다. 참가자별 실제 HTTP 기록 조회에서 해당 경기 1건을 확인했다. 이어 전원이 원래 방과 다른 동일한 새 방에 재매칭되고 퇴장한 뒤에도 원래 결과 수가 유지되는 것을 확인했다.

이 검사는 합성 테스트 계정의 자동 통신 검사이며 브라우저 렌더링이나 사람이 참여한 플레이가 아니다. 발사·명중·장전·강화·새로고침·작품 편집을 포함한 전체 브라우저 통합 흐름, WAN 지연·부하·프레임, 조작감·재미는 이번 추가 검사의 범위 밖이다. 별도 3D 에셋과 원래 작업 폴더는 보존했다.


## 카메라 후속 작업과 최신 main 통합 (2026-10-24)

기준 main: `2e713ebcd9f907a219e4ac4f28d624d22b01859b`. 배틀과 오리배 멀티플레이 등록을 함께 살려 병합 충돌을 해결했다. [3인칭 기본·1인칭 전환](drawn-gun-battle-camera.md)을 추가했으며 서버 전투 규칙은 그대로다.

| 실행 | 결과 |
|---|---|
| Java 21: `./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' postgresTest --tests '*Battle*PostgresTest' bootJar --offline` | 서버 단위/통신 56개 + 실제 PostgreSQL 8개 통과, 실패·오류·스킵 0, bootJar 성공; 전체 약 8분 35초 |
| `npm test` | 현재 main 구성에서 전체 855개 통과, 실패·스킵 0 |
| `npm run build` | 성공, 기존 대형 청크 경고 유지 |

최신 main 통합 상태에서 실제 로그인 쿠키·WebSocket·스케줄러·임시 PostgreSQL을 사용하는 4인/8인 검사를 다시 실행했다. 서버 시간을 건너뛰지 않고 무기 획득·재접속·경기 종료·전체 결과 저장/조회·새 방 재매칭을 확인했다. 실행 요약은 다음과 같다.

```text
BATTLE_SESSION_QA participants=4 wallSeconds=108 simulationSeconds=103.25 results=4 reconnect=true requeue=true
BATTLE_SESSION_QA participants=8 wallSeconds=223 simulationSeconds=215.25 results=8 reconnect=true requeue=true
```

이 추가 검증도 자동 클라이언트 검사다. 사람의 브라우저 교전/강화·시점 선호·멀미·접근성·WAN/부하 검증으로 취급하지 않는다. Java deprecated/unchecked·JVM class sharing 경고와 Vite 대형 번들 경고를 통과 결과와 구분한다. 최신 main의 기존 `spring.flyway.out-of-order: true` 정책을 유지하고 배틀 마이그레이션의 버전/내용은 바꾸지 않았다.


## 7봇 연습 후속 검증 (2026-10-24 14시)

[봇 연습 검증](drawn-gun-battle-bots.md)의 최신 main 통합 절을 따른다. 서버63+실제 PostgreSQL9, 프론트857 및 양쪽 빌드가 통과했다. 사람 대전 4인/8인 저장·재매칭을 재확인했고, 1명+7봇 연습은 실제 세션에서 완주·재접속·재시작하면서 대전 테이블0건·재화불변을 확인했다. 에셋 제작 자료와 실제 계정 화면은 제외했다.
