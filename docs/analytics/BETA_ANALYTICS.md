# 베타 사용자 행동·오류 분석

AI 차량 생성 → 저장 → 월드 운전 과정의 **성공률 · 실패 원인 · 이탈 지점**을 재기 위한 이벤트 기록과 집계.

## 1. 이벤트

| 이벤트 | 단계 | 출처 | 기록 위치 | 중복 방지 키 | 처리 시간 |
|---|---|---|---|---|---|
| `generation_started` | GENERATION | SERVER | 작업 접수·사용자 재생성 접수 후 (`GenerationJobController`) | `{jobId}:{재생성 회차}` | – |
| `generation_succeeded` | GENERATION | SERVER | worker 완료 + GLB 검사 통과, 커밋 후 (`WorkerJobService`) | `{jobId}` | 같은 회차 시작부터 |
| `generation_failed` | GENERATION | SERVER | worker 실패·검사 탈락·시간 초과·취소 (커밋 후), 작업 생성 전 거절 | `{jobId}:{회차}` / `request:{eventId}` | 같은 회차 시작부터 |
| `vehicle_save_started` | SAVE | SERVER | 저장 요청 진입 (`SaveController`) | `{jobId}:{멱등 키 해시}` | – |
| `vehicle_saved` | SAVE | SERVER | 저장(결제) 커밋 후 | `{jobId}` | 요청 처리 시간 |
| `vehicle_save_failed` | SAVE | SERVER | 저장 요청이 오류로 끝남 | `{jobId}:{멱등 키 해시}:{코드}` | 요청 처리 시간 |
| `vehicle_drive_started` | DRIVE | CLIENT | 내가 만든 차에 탑승 (`POST /api/v1/analytics/events`) | `{jobId}` (차마다 첫 운전) | 저장부터 첫 운전까지 |

- 시스템 자동 재시도(대기열로 되돌림)는 사용자에게 아직 실패가 아니어서 기록하지 않는다.
- 취소는 `generation_failed` + `CANCELLED`, lease 만료로 끝난 작업은 `TIMEOUT` 으로 남는다.
- 작업 생성 전 거절(입력 방향 오류·생성 제한 등)은 `job_id` 가 비어 있는 `generation_failed` 다. 퍼널 분모에는 들어가지 않고 실패 집계에만 나온다 (`beforeJob=true`).

### 공통 값 (`analytics_events`, V17)

`event_id` · `occurred_at`(timestamp) · `actor_hash`(익명 사용자) · `job_id` · `stage` · `duration_ms` · `failure_code` · `source` · `dedup_key` · `client_event_id`

## 2. 신뢰·개인정보 원칙

- **핵심 성공·실패는 백엔드가 기록한다.** 프론트가 보내는 것은 운전 시작 하나뿐이다.
- 프론트 이벤트는 조작 가능 데이터로 본다. 이름은 허용 목록, 사용자는 세션에서, 작업 id 는 **내가 가진 AI 차량 자산**에서 서버가 찾는다. 처리 시간도 서버가 잰다. 차마다 첫 운전만 남겨 반복 전송으로 전환율을 부풀릴 수 없다.
- 퍼널은 코호트의 `job_id` **와** `actor_hash` 가 모두 같은 이벤트만 센다. 남의 작업 id 로 요청해도 그 작업의 전환율이 오르지 않는다.
- 사용자는 `HMAC-SHA256(ANALYTICS_ACTOR_SECRET, playerId)` 로만 남긴다. 원래 id 로 되돌릴 수 없다.
- 원본 이미지 · 파일 키 · signed URL · 이메일/로그인 id · 닉네임 · 세션/lease 토큰 · 멱등 키 원문 · 오류 메시지 문장은 **저장하지 않는다.** 오류는 `[A-Z0-9_]{1,60}` 코드만 남긴다 (DB CHECK 로도 강제).
- **기록 실패는 기능을 멈추지 않는다.** 모든 쓰기는 별도 트랜잭션(`REQUIRES_NEW`)이고 예외는 삼켜 `analytics.events.dropped` 메트릭과 경고 로그(`event=analytics_dropped`)만 남긴다. 트랜잭션 안에서 부른 기록은 커밋 뒤에만 쓴다(롤백된 "성공"이 남지 않게).
- 문제가 생기면 `ANALYTICS_ENABLED=false` 로 기능은 두고 기록만 끈다.

## 3. 운영 조회 API

```
GET /api/v1/admin/analytics/funnel?from=2026-10-13T00:00:00Z&to=2026-10-20T00:00:00Z
```

- `ADMIN` 이고 `ACTIVE` 인 계정만 (요청마다 `accounts.role` 을 DB 에서 확인, 거래소 관리자 API 와 같은 방식). 일반 사용자 403, 비로그인 401.
- 기간 기본값은 최근 7일, 최대 92일.

| 필드 | 뜻 |
|---|---|
| `funnel` | 기간 안에 생성을 시작한 작업(코호트)이 각 단계까지 간 **작업 수**와 단계 간 전환율 (`generationSuccessRate`, `saveStartRate`, `saveSuccessRate`, `driveRate`, `overallConversionRate` = 운전/생성 시작) |
| `stages[]` | 기간 안 이벤트 기준 단계별 시도·성공·실패·거절 수, 성공률·실패율(끝난 것 중), 성공/실패 처리 시간 `count·avg·p50·p95·max` (ms) |
| `failures[]` | 단계 · 이벤트 · 실패 코드 · 작업 전 거절 여부별 건수와 작업 수 (많은 순) |

## 4. psql 집계 쿼리

같은 집계를 DB 에서 직접 돌릴 때 (`:from`, `:to` 는 timestamptz).

```sql
-- 생성 시작 -> 운전 퍼널 (작업 수)
WITH cohort AS (
    SELECT DISTINCT job_id, actor_hash FROM analytics_events
     WHERE event_name = 'generation_started' AND job_id IS NOT NULL
       AND occurred_at >= :'from' AND occurred_at < :'to')
SELECT e.event_name, COUNT(DISTINCT e.job_id) AS jobs
  FROM analytics_events e
  JOIN cohort c ON c.job_id = e.job_id AND c.actor_hash = e.actor_hash
 GROUP BY e.event_name;

-- 단계별 건수·처리 시간
SELECT stage, event_name, COUNT(*) AS events,
       percentile_cont(0.5)  WITHIN GROUP (ORDER BY duration_ms) AS p50_ms,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95_ms
  FROM analytics_events
 WHERE occurred_at >= :'from' AND occurred_at < :'to'
 GROUP BY stage, event_name ORDER BY stage, event_name;

-- 실패 단계·코드
SELECT stage, failure_code, (job_id IS NULL) AS before_job, COUNT(*) AS events
  FROM analytics_events
 WHERE failure_code IS NOT NULL AND occurred_at >= :'from' AND occurred_at < :'to'
 GROUP BY 1, 2, 3 ORDER BY events DESC;

-- 이탈 지점: 생성은 성공했지만 저장을 시도하지 않은 작업
SELECT s.job_id FROM analytics_events s
 WHERE s.event_name = 'generation_succeeded'
   AND NOT EXISTS (SELECT 1 FROM analytics_events x
                    WHERE x.job_id = s.job_id AND x.event_name = 'vehicle_save_started'
                      AND x.actor_hash = s.actor_hash);
```

## 5. 설정

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `ANALYTICS_ENABLED` | `true` | 끄면 아무것도 기록하지 않음 |
| `ANALYTICS_ACTOR_SECRET` | (빈 값) | 익명 식별자 HMAC 키. 비우면 프로세스마다 임시 키(재기동 시 식별자가 바뀜) — 베타 운영에서는 반드시 설정 |
