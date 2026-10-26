# BOT 연습 경기 검증

날짜: 2026-10-24. [추가 설계](../designs/drawn-gun-battle-bots.md), 로컬 에셋 제작 목록(MR 범위 제외).

## 최초 구현 채팅의 결과

| 증거 | 결과 | 범위 |
|---|---|---|
| 서버 Battle + 기존 Survival | 63개 통과 / 실패·오류·스킵 0 | 새 BOT·연습 격리 7개 포함 |
| 프론트 Battle + 기존 Survival | 51개 통과 / 실패·스킵 0 | 전용 연습 경로·계정 변경 포함 |
| Chrome fixture | 통과 / pageerror 0 | 7봇 진입·빈손·BOT 안내·최종 결과·BOT 재시작, 기존 화면과 시점 전환 |
| Vite build | 성공 | 기존 대형 청크 경고는 남아 있음 |
| 실제 로그인·CSRF·WebSocket·PostgreSQL | 한 판 종료 확인 | 사람 테스트 계정 1명 + 7봇, 시간 배속/강제 승리/위치 변경 없음 |
| 실제 DB 확인 | match/result 모두 0건 | 완료한 연습 roomId로 대전 테이블을 직접 조회 |

실제 라이브 확인은 **42.10초**에 끝났고 아무 입력 없이 서 있던 테스트 참가자는 **6위**였다. 모든 생존자가 결정되거나 시간 상한에 도달하면 끝나는 원래 배틀로얄 규칙을 사용한다. 8분은 최대 시간이며 매 판 8분을 기다리게 하는 모드가 아니다. 이 한 판에서 후반 자기장/보급까지 모두 관찰했다고 주장하지 않는다. 실제 결과: [bot-live-check.json](../evidence/battle-demo/bot-live-check.json).

별도의 고정 시드 서버 시뮬레이션은 seed=3에서 54.90초, seed=17에서 54.55초, seed=41에서 82.85초에 정상 결과를 냈다. 각 판에서 실제 전투 피해/처치와 유효한 순위를 확인했다. 순위·승자는 미리 지정하지 않는다. 자기장 단계는 기존 서버 규칙 테스트도 함께 통과했다.

처음 작성한 ‘5초 뒤 현재 총 보유 봇 수=7’ 검증은 이미 총을 주운 봇이 탈락해 총을 떨어뜨리는 경우를 잘못 실패로 판정했다. 각 틱에서 실제 총 획득을 기록해 7명 전원이 먼저 총을 주웠는지 확인하도록 고쳤다. 봇의 초기 장비를 지급하거나 탈락을 막는 방식으로 통과시키지 않았다.

## 재현

Java 21에서 `backend`:

```sh
./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' --offline
```

`frontend`:

```sh
node --test tests/battle-royale.test.js tests/survival-client.test.js tests/survival.test.js tests/survival-rewards.test.js
npm run build
```

기존 Playwright·Chrome 런타임에서 `BATTLE_PREVIEW_URL=http://127.0.0.1:5173`을 지정하고 `node tests/battle-browser-smoke.mjs`를 실행했다. 최초 구현 채팅에서 실행한 이 UI 검증의 서버 요청은 fixture이며 [browser-checks.json](../evidence/battle-demo/browser-checks.json)에 구분해 남겼다. 실제 게임 증거와 같은 것으로 취급하지 않는다.

MR 기준의 실제 API·WebSocket·임시 PostgreSQL 검증은 `BattleSessionPostgresTest`의 봇 연습 검사로 재현한다. 로컬 전용 BattleLiveSmoke.java 스크립트는 게시 범위에서 제외했다.

```sh
./gradlew postgresTest --tests "*BattleSessionPostgresTest.authenticatedSoloBotRoundFinishesWithoutCompetitiveRecordsOrCurrency" --offline
```

최초 구현 채팅은 `seoulisland_battle_demo` DB를 유지하고 `local,battle-demo` 프로필로 실행했다. 로컬 실행용 application-battle-demo.properties는 게시에서 제외했다. 로컬 HTTP 쿠키를 위해 **local 프로필을 함께 활성화**해야 한다. battle-demo만 활성화하면 기존 보안 설정상 Secure 쿠키가 발급되어 JDK HTTP 검증 클라이언트가 쿠키를 재전송하지 않았고 CSRF 403이 났다. 인증/CSRF 코드를 우회하지 않고 로컬 실행 프로필을 바로잡아 실제 로그인·보호된 연습 진입을 검증했다.

## 화면·한계

- 실제 로그인 작업실 화면은 사용자 자료가 포함되어 MR에서 제외했다.
- [fixture의 연습 경기](../evidence/battle-demo/bot-practice-fixture.png)
- [fixture의 연습 결과](../evidence/battle-demo/bot-result-fixture.png)

봇은 기본 테스트용이다. 팀 전술·소리 추적·숙련자 수준의 엄폐 전투는 제공하지 않는다. 혼자 조작·파밍·전투·관전·결과·반복 진입을 확인하는 데 사용하며 실제 사람과의 재미/밸런스 검증을 대신하지 않는다. 최대 방 수 전체의 성능·WAN 지연·장시간 동시 접속은 이번 검증 범위 밖이다. 새 아트 에셋은 생성하지 않았으며 제작 목록의 계획 상태를 유지한다.

최초 구현 채팅에서 작업실을 실제 데모 계정으로 열어 두었으며, 사용자는 **봇 7명과 한 판 시작**을 누르면 된다. 최초 구현 채팅에서는 커밋·푸시·배포를 하지 않았다. 이번 예약에서는 검증 후 기존 MR을 갱신한다. 기존에 수정 중이던 부동산·하우징·지도 코드는 변경 대상으로 삼지 않았다.


## 最新 main 통합 검증 (2026-10-24 14시, Asia/Seoul)

기준 main: `cbf48ea072703859c66c0927f1d69fcc6daf6564`. 이전 MR의 그림 저장 충돌 400 처리와 1·3인칭 전환을 유지하면서 7봇 연습을 추가했다. 에셋 제작 목록·프롬프트·로컬 전용 실행 프로필/스크립트·실제 로그인 작업실 PNG는 게시 범위에서 제외했다. 새 DB 마이그레이션과 필수 환경 변수는 없다. API에는 기존 세션/CSRF 보호를 받는 `POST /api/v1/survival/battle/practice`만 추가된다.

| 실행 | 결과 |
|---|---|
| Java 21: `./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' postgresTest --tests '*Battle*PostgresTest' bootJar --offline` | 서버 단위/통신 63개 + 실제 PostgreSQL 9개 통과, 실패·오류·스킵 0, bootJar 성공; 전체 약 8분 32초 |
| `npm ci --ignore-scripts --no-audit --no-fund` 후 `npm test` | 전체 857개 통과, 실패·스킵 0 |
| `npm run build` | 성공, 기존 대형 청크 경고 유지 |

기존 4인·8인 실제 세션 대전 검사에 더해, 실제 가입/로그인·쿠키·CSRF·WebSocket·20Hz 스케줄러·임시 PostgreSQL에서 1명+7봇 연습을 검증했다. 재접속 후 봇의 정상 전투와 자기장으로 자연 종료까지 관찰하고 경기/결과 테이블 0건, 사용자 기록 없음, 재화 불변, 새 연습 방 재시작을 확인했다. 시간·순위·위치·체력을 강제로 바꾸지 않았다. 일반 대전의 결과 저장/재매칭 검사도 재통과했다.

```text
BATTLE_SESSION_QA participants=4 wallSeconds=109 simulationSeconds=103.05 results=4 reconnect=true requeue=true
BATTLE_SESSION_QA participants=8 wallSeconds=222 simulationSeconds=214.15 results=8 reconnect=true requeue=true
BATTLE_BOT_QA humans=1 bots=7 wallSeconds=44 simulationSeconds=41.10 competitiveRows=0 walletUnchanged=true reconnect=true replay=true
```

별도 합성 fixture를 in-app browser에서 열어 봇 시작 버튼, 생존 8명·BOT 표기·빈손·기록/보상 없음 안내를 다시 확인했다. 이번 준비에서 전체 Playwright smoke를 재실행하지 않았으며 기존 JSON/PNG는 최초 구현 채팅의 증거로 구분한다. 사람의 조작감·재미·WAN/다중 방 부하는 미검증이다. Java/JVM 및 기존 번들 경고를 통과 결과와 구분한다.
