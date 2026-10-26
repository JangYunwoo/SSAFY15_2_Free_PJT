# BOT 연습 경기 검증

날짜: 2026-10-24. [추가 설계](../designs/drawn-gun-battle-bots.md), 에셋 제작 목록 (개발 작업 폴더의 로컬 기록, MR 미포함).

## 결과

| 증거 | 결과 | 범위 |
|---|---|---|
| 서버 Battle + 기존 Survival | 63개 통과 / 실패·오류·스킵 0 | 새 BOT·연습 격리 7개 포함 |
| 프론트 Battle + 기존 Survival | 51개 통과 / 실패·스킵 0 | 전용 연습 경로·계정 변경 포함 |
| Chrome fixture | 통과 / pageerror 0 | 7봇 진입·빈손·BOT 안내·최종 결과·BOT 재시작, 기존 화면과 시점 전환 |
| Vite build | 성공 | 기존 대형 청크 경고는 남아 있음 |
| 실제 로그인·CSRF·WebSocket·PostgreSQL | 한 판 종료 확인 | 사람 테스트 계정 1명 + 7봇, 시간 배속/강제 승리/위치 변경 없음 |
| 실제 DB 확인 | match/result 모두 0건 | 완료한 연습 roomId로 대전 테이블을 직접 조회 |
| 에셋 표 | 58개 / 중복 ID 0 | 재사용 3·P0 41·P1 14; VFX 16개 포함 |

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

기존 Playwright·Chrome 런타임에서 `BATTLE_PREVIEW_URL=http://127.0.0.1:5173`을 지정하고 `node tests/battle-browser-smoke.mjs`를 실행했다. 이 UI 검증의 서버 요청은 fixture이며 [browser-checks.json](../evidence/battle-demo/browser-checks.json)에 구분해 남겼다. 실제 게임 증거와 같은 것으로 취급하지 않는다.

실제 API 검증은 서버가 실행된 상태에서 `backend`의 다음 명령을 사용한다. 로컬에 임시 테스트 계정을 생성하고 로그인한 뒤 실제 방을 끝까지 관찰한다. 기존 사용자 계정을 수정하거나 자격 정보를 출력하지 않는다.

```sh
java scripts/BattleLiveSmoke.java ../docs/evidence/battle-demo/bot-live-check.json
```

이 세션은 `seoulisland_battle_demo` DB를 유지하고 `local,battle-demo` 프로필로 실행했다. `application-battle-demo.properties`는 차량 AI Worker와 카지노를 켜지 않는다. 로컬 HTTP 쿠키를 위해 **local 프로필을 함께 활성화**해야 한다. battle-demo만 활성화하면 기존 보안 설정상 Secure 쿠키가 발급되어 JDK HTTP 검증 클라이언트가 쿠키를 재전송하지 않았고 CSRF 403이 났다. 인증/CSRF 코드를 우회하지 않고 로컬 실행 프로필을 바로잡아 실제 로그인·보호된 연습 진입을 검증했다.

## 화면·한계

- 실제 작업실 / BOT 시작 버튼 (개발 작업 폴더의 로컬 기록, MR 미포함)
- [fixture의 연습 경기](../evidence/battle-demo/bot-practice-fixture.png)
- [fixture의 연습 결과](../evidence/battle-demo/bot-result-fixture.png)

봇은 기본 테스트용이다. 팀 전술·소리 추적·숙련자 수준의 엄폐 전투는 제공하지 않는다. 혼자 조작·파밍·전투·관전·결과·반복 진입을 확인하는 데 사용하며 실제 사람과의 재미/밸런스 검증을 대신하지 않는다. 최대 방 수 전체의 성능·WAN 지연·장시간 동시 접속은 이번 검증 범위 밖이다. 새 아트 에셋은 생성하지 않았으며 제작 목록의 계획 상태를 유지한다.

작업실을 실제 데모 계정으로 열어 두었고, 사용자는 **봇 7명과 한 판 시작**을 누르면 된다. 커밋·푸시·배포는 하지 않았다. 기존에 수정 중이던 부동산·하우징·지도 코드는 변경 대상으로 삼지 않았다.
