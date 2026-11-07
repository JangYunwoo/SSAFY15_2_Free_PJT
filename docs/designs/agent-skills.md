# 행동 기술 공통 계약 (로드맵 3단계)

낚시 · 미니게임 · 퀘스트를 개별 조건문이 아니라 같은 모양의 `Skill` 로 다룬다. 실행기 코드: `agents/skills/`.

## 계약

| 메서드 | 하는 일 |
|---|---|
| `id` | 기술 이름 (`fishing` · `minigame` · `quest`) |
| `canStart(world)` | `{ ok, reason? }` — 장소 · 쿨다운 · 한도 · 진행할 대상이 있는지 |
| `estimatedCost(world)` | 시작에 드는 냥 |
| `estimatedDuration(world)` | 대략 걸리는 ms |
| `expectedOutcome(world)` | `{ coins, items? }` |
| `start(ctx, args)` | 이동 · 입장 · 티켓. 실행 상태 `run` 을 돌려준다 |
| `observe(ctx, run)` | 한 걸음 진행 (한 번 던지기 · 15초 플레이 또는 점수 내기 · 체크포인트 하나 또는 보상 받기) |
| `isComplete(ctx, run)` | 끝났는지 |
| `cancel(ctx, run)` | 자세 · 단계 · 상태 정리. 성공 · 실패 · 중단 모두에서 늘 부른다 |
| `recover(error, ctx, run)` | `{ retry, delayMs?, restart? }` — 실패 하나를 어떻게 넘길지 |
| `result(ctx, run)` | `{ ok?, failure?, summary, coins, count }` (평가기 · 일기에 그대로 쓴다) |

선택 속성: `maxAttempts` (기본 3), `partialOk` (일부라도 해냈으면 성공으로 끝냄).

## 실행 순서 `runSkill(skill, ctx, opts)`

1. `canStart` 가 아니면 시작하지 않고 `PRECONDITION_FAILED` (평가기의 "잘못 고름").
2. `start` — 실패하면 `recover` 에게 묻고 허락하면 다시 (최대 `maxAttempts`).
3. `isComplete` 까지 `observe` 반복. 한 걸음마다 진행을 알려 하트비트 진행 카운터가 오른다 (멈춤 감지와 맞물림).
4. `observe` 실패 → `recover` → 다시 · 백오프 · 다시 시작 · 포기. 재시도는 평가기 `attempts` 에 남는다.
5. 시간 초과는 `TIMEOUT`, 더 급한 일 · 실행기 종료로 멈추면 `cancelled: PREEMPTED` (4단계 스케줄러가 재개 지점과 함께 다시 줄 세움).
6. 마지막에 늘 `cancel`.

공통 복구 규칙 (`defaultRecover`): 429 는 서버가 준 시간만큼, 서버 · 네트워크 · 타임아웃은 지수 백오프(1초 → 2초 → 4초 … 60초), 그 밖은 포기.

## 대표 기술

| 기술 | 특징 | 복구 |
|---|---|---|
| 낚시 `skills/fishing.mjs` | 긴 행동 · 서버 대기(입질 + 3초) · 중간 채팅 | 429 는 던진 횟수에 넣지 않고 다시 · 서버 오류 백오프 · 이동 실패는 다른 자리로 한 번 · 일부라도 낚았으면 성공 (`maxAttempts` 6) |
| 미니게임 `skills/minigame.mjs` | 입장 조건(잠김 · 하루 한도) · 실력(성향) · 결과 | 결과 보내기 실패는 같은 티켓으로 백오프 뒤 다시(멱등) · 잠김이면 `CONTENT_LOCKED` 와 6시간 쉼 |
| 퀘스트 `skills/quest.mjs` | 여러 체크포인트 · 장기 진행 · 보상 받기 | 409(이미 도착)는 도착으로 봄 · 이동 실패 한 번 다시 · 위치 없음은 `INVALID_TARGET` |

## 다음

농사 · 팔기 · 산책 · 같이 놀기는 아직 예전 함수 그대로다. 4단계 스케줄러와 7단계 콘텐츠 확장에서 같은 계약으로 옮긴다.
