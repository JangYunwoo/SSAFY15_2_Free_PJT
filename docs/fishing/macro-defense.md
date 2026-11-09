# 낚시 매크로 방어

코드: `backend/.../fishing/FishingPaceGuard.java` · 연결: `FishingMarketService` (cast · claim) · 관리자: `GET /api/v1/admin/fishing/pace`, 관리자 콘솔 낚시 탭 「낚시 속도 감시」.

## 1. 왜 필요한가

실제 사례: 한 계정이 약 5시간 동안 785마리, 가장 많을 때 시간당 194마리를 낚았다.

낚시 한 번의 흐름은 이렇다.

1. `POST /fishing/casts` — 서버가 어종 · 크기 · 값 · **입질 시각(bite_at)** 을 정하고, 화면에는 `castId`, `challenge`, `biteInMs`, 필요한 연타 수만 준다.
2. 화면이 `biteInMs` 만큼 기다린 뒤 "!" 연타를 받는다.
3. `POST /fishing/casts/{id}/claim` — 화면이 `presses`(누른 횟수) · `hookMs`(연타에 걸린 시간) · `challenge` 를 보낸다.

**한계: `presses` 와 `hookMs` 는 화면이 스스로 적어 보내는 값(자기신고)이다.** 서버는 "사람이 낼 수 있는 범위인지"
(등급 표의 횟수 이상, 초당 16번 이하, 제한 시간 안)와 "서버 입질 시각 + 연타 시간보다 빨리 오지 않았는지"만 확인할 수 있다.
`biteInMs` 도 화면에 알려 주므로, 자동화 프로그램은 그만큼 기다렸다가 그럴듯한 값을 보내면 한 번의 요청만으로는 사람과 구별되지 않는다.
그래서 **여러 번에 걸친 속도 · 지속 시간 · 규칙성**으로 판단한다.

## 2. 이미 있던 방어 (그대로 유지)

| 방어 | 위치 |
| --- | --- |
| 다시 던지기 3초 대기 (`FISH_CAST_COOLDOWN`) | cast |
| castId 는 그 플레이어 것만 찾음 (다른 사람 castId → `FISH_CAST_INVALID`) | claim |
| 가장 최근에 던진 것만 끌어올릴 수 있음 | claim |
| `CASTING → OWNED` 한 번만 바뀜 (재사용 · 동시 요청 차단, players 행 잠금) | claim |
| 서버 입질 시각 기준 최소 · 최대 시간 (너무 이르면 · 입질 창 + 12초 지나면 거절) | claim |
| 던진 뒤 5분 지나면 거절 | claim |
| Idempotency-Key 같은 키 재전송 → 같은 응답 | cast · claim |

## 3. 이번에 더한 것

### 3.1 1회용 challenge

- 던질 때 24바이트 난수를 만들어 화면에 주고, 낚시 기록에는 SHA-256 만 둔다 (`sea_fish_catches.challenge_hash`).
  (같은 Idempotency-Key 재전송에 같은 응답을 주려고 저장하는 던지기 응답 `business_operations` 에는 원문이 남는다 — 본인 요청 재전송용.)
- 끌어올리기 본문에 `challenge` 가 없거나 다르면 `409 FISH_CHALLENGE_INVALID`.
- 한 번 끌어올린 cast 는 `OWNED` 라 같은 challenge 로 다시 낚을 수 없다.
- 배포 전에 던진(해시 없는) 행은 그대로 통과한다. `app.fishing.guard.require-challenge=false` 로 끌 수 있다.
- castId 가 다른 곳(화면 방송 · 로그 등)에 보여도 challenge 없이는 끌어올릴 수 없다.

### 3.2 속도 감시 (끌어올린 뒤 매번)

끌어올리기가 성공하면 **이번 물고기는 그대로 주고**, 그 플레이어의 숫자를 다시 본다.

| 구분 | 신호 | 기본값 | 결과 |
| --- | --- | --- | --- |
| 확정 한도 | `RATE_10M` 최근 10분 낚은 수 | 60 초과 | 바로 쉬어가기 |
| 확정 한도 | `RATE_60M` 최근 60분 | 320 초과 | 바로 쉬어가기 |
| 확정 한도 | `RATE_6H` 최근 6시간 | 900 초과 | 바로 쉬어가기 |
| 확정 한도 | `CONTINUOUS_MAX` 쉬지 않고 이어 낚은 시간 (던지기 간격 10분 미만이 이어짐) | 240분 이상 | 바로 쉬어가기 |
| 의심 신호 | `RATE_60M_HIGH` 최근 60분 | 160 초과 | 경고 |
| 의심 신호 | `CONTINUOUS_LONG` 이어 낚은 시간 | 120분 이상 | 경고 |
| 의심 신호 | `SUCCESS_HIGH` 최근 40번 던지기 성공률 | 98% 이상 | 경고 |
| 의심 신호 | `REGULAR_TIMING` 최근 20번 입질→끌어올리기 간격 표준편차 / hookMs 표준편차 | 60ms / 25ms 미만 | 경고 |

- **경고**: 의심 신호가 하나라도 보이면 claim 응답에 `pace: { stage: "WARN", reasons, reasonText, message }`. 화면은 안내 토스트만 띄운다. 던지기는 막지 않는다.
- **쉬어가기**: 확정 한도를 넘거나, 경고가 기억되는 동안(30분) 의심 신호가 2개 이상이면.
  claim 응답에 `pace: { stage: "COOLDOWN", cooldownUntil, ... }`, 그 뒤 던지기는
  `429 FISH_PACE_COOLDOWN` (메시지에 사유 · 다시 던질 수 있는 시각, `details.retryAt` · `retryAfterSeconds` · `reasons`).
- 쉬어가기 시간: 10분 → 24시간 안에 또 걸리면 20 → 40 → 80 → 최대 120분. **시간이 지나면 저절로 풀린다.**
- 쉬어가기는 **새로 던지기만** 막는다. 가방 · 판매 · 도감 · 퀘스트는 그대로.
- **의심만으로 계정 정지 · 아이템 삭제 · 재화 회수를 하지 않는다.** 그런 조치는 관리자가 기록을 보고 따로 판단한다.

### 3.3 기본값을 이렇게 둔 이유 (정상 사용자 오탐 줄이기)

- 화면으로 가장 빨리 낚아도 한 번에 입질 대기 4~10초(평균 7초) + 반응 · 연타 · 결과 연출 몇 초가 든다.
  확정 한도(10분 60마리 = 10초에 한 마리를 10분 내내)는 사람이 꾸준히 내기 어려운 속도 위에 두었다.
- 시간당 194마리는 **아주 빠른 사람도 짧게는 낼 수 있는 속도**라 속도만으로는 확정하지 않는다.
  대신 "오래 쉬지 않음 · 놓치지 않음 · 박자가 기계처럼 일정함"이 함께 보일 때만 쉬어가기로 간다.
- 실제 사례 패턴(1시간 194마리 · 성공률 100% · 같은 박자)은 1시간 안에 경고 → 쉬어가기, 4시간째에는 확정 한도에 걸린다
  (`FishingPaceGuardTest.the_reported_macro_pattern_is_caught`).
- 운영 데이터를 본 뒤 기준값은 환경 변수로 바로 조정한다 (아래 표).

> 아직 운영 낚시 속도 분포(사람 플레이어 상위 1% 속도)를 뽑지 못했다. 배포 뒤 관리자 「낚시 속도 감시」의 경고 기록과
> `sea_fish_catches.claim_delay_ms` 분포를 보고 기준값을 다시 맞추는 것을 권장한다.

### 3.4 설정 (`app.fishing.guard.*`)

| 키 | 환경 변수 | 기본 |
| --- | --- | --- |
| enabled | `FISH_GUARD_ENABLED` | true |
| require-challenge | `FISH_GUARD_REQUIRE_CHALLENGE` | true |
| max-10m / max-60m / max-6h | `FISH_GUARD_MAX_10M` / `_60M` / `_6H` | 60 / 320 / 900 |
| warn-60m | `FISH_GUARD_WARN_60M` | 160 |
| session-gap-minutes | `FISH_GUARD_SESSION_GAP_MINUTES` | 10 |
| continuous-warn-minutes / continuous-max-minutes | `FISH_GUARD_CONTINUOUS_WARN_MINUTES` / `_MAX_MINUTES` | 120 / 240 |
| success-sample / success-warn-rate | `FISH_GUARD_SUCCESS_SAMPLE` / `_WARN_RATE` | 40 / 0.98 |
| timing-sample / timing-warn-stddev-ms / hook-warn-stddev-ms | `FISH_GUARD_TIMING_SAMPLE` / `_TIMING_WARN_STDDEV_MS` / `_HOOK_WARN_STDDEV_MS` | 20 / 60 / 25 |
| warning-memory-minutes | `FISH_GUARD_WARNING_MEMORY_MINUTES` | 30 |
| cooldown-base-minutes / cooldown-max-minutes | `FISH_GUARD_COOLDOWN_BASE_MINUTES` / `_MAX_MINUTES` | 10 / 120 |

### 3.5 저장 · 관측

- `sea_fish_catches`: `challenge_hash`, `hook_presses`, `hook_ms`, `claim_delay_ms` (서버가 잰 입질 → 끌어올리기 ms). 실패한 던지기는 `CASTING` 으로 남아 성공률 계산에 쓰인다.
- `fishing_pace_state`: 플레이어당 한 줄 (경고 시각 · 쉬어가기 끝 시각 · 사유 · 24시간 횟수).
- `fishing_pace_events`: 경고 · 쉬어가기 기록 (사유 코드 · 그때 숫자). 토큰 · IP · 개인정보 없음.
- 관리자 `GET /api/v1/admin/fishing/pace?limit=100`: 기준값, 지금 쉬는 플레이어(풀리는 시각 · 사유), 최근 기록, 24시간 횟수, 이 서버가 켜진 뒤 쉬는 중 던지기 거절 수.
- 서버 로그에는 새로 남기는 것이 없다.

## 4. 남은 우회 가능성

- **사람처럼 흉내 내는 매크로**: 쉬는 시간을 섞고, 일부러 가끔 놓치고, 박자에 무작위 지연을 넣으면 의심 신호를 피할 수 있다.
  이 경우에도 확정 한도(10분 · 60분 · 6시간 · 연속 4시간) 때문에 **무제한 반복은 안 되고**, 얻는 양은 빠른 사람 수준으로 묶인다.
- **여러 계정**: 한도는 플레이어마다라 계정을 나누면 합계는 늘어난다 (가입 · 기기 단위 제한은 이 작업 범위 밖).
- **자기신고 연타 값**: 여전히 범위만 검증한다. 진짜 입력인지 확인하려면 아래 5장.
- **경고 기억**: 경고 뒤 30분 동안 의심 신호를 1개 이하로 유지하면 쉬어가기에 가지 않는다.

## 5. 후속 작업 제안: 실시간 입력 검증 (별도 작업)

지금 claim 은 연타 결과를 한 번에 요약해서 보낸다. 서버가 입력을 직접 보려면:

1. 입질 시각에 서버가 WebSocket(기존 섬 실시간 채널)으로 "!" 신호를 보낸다 — 화면에 `biteInMs` 를 미리 알려 주지 않는다.
2. 화면은 연타 하나하나를 실시간 채널로 보내고, 서버가 받은 시각으로 횟수 · 속도 · 간격 분포를 직접 잰다.
3. claim 은 서버가 센 결과로만 성공 여부를 정한다.

범위가 크다 (실시간 서버 · 화면 낚시 상태 기계 · 지연 보정 · 재접속 처리). 이 MR 에서는 기록 컬럼(`hook_ms`, `claim_delay_ms`)만 준비해 두고 별도 작업으로 분리한다.
