# MVP 3 운영 안내서

AI 자동차 생성이 멈췄거나 이상할 때 무엇을 보고 무엇을 할 수 있는지 적어 둔 문서입니다.
명령은 전부 복사해서 그대로 쓸 수 있게 적었습니다.

> 이 문서에는 비밀번호·토큰을 적지 않습니다. 접속 정보는 `.env` 에만 둡니다 (`.env.example` 참고).

> 서버·DB·스토리지·worker 중 **어디가** 아픈지 가르는 상태 점검(liveness/readiness/generation)과
> 장애별 복구 절차는 `docs/ops/RUNBOOK.md` (8/12) 를 먼저 보세요. 이 문서는 작업 단위 SQL 점검입니다.

---

## 1. 5분 점검

문제가 생겼다는 말을 들었을 때 순서대로 봅니다.

| 순서 | 확인할 것 | 명령 |
|---|---|---|
| 1 | 백엔드가 살아 있나 | `curl -s localhost:8080/actuator/health` |
| 2 | DB·스토리지가 붙어 있나 | 같은 응답의 `components` (로그인 상태로 보면 자세히 나옵니다) |
| 3 | 대기열이 밀렸나 | 아래 "대기열 상태" SQL |
| 4 | worker 가 붙어 있나 | 아래 "worker 가 일하고 있나" SQL |
| 5 | 최근에 뭐가 깨졌나 | `grep "event=job_failed" backend.log \| tail -50` |

### 대기열 상태

```sql
SELECT status, count(*), min(created_at) AS 가장_오래된
  FROM generation_jobs
 GROUP BY status
 ORDER BY 2 DESC;
```

- `QUEUED` 가 쌓이고 `가장_오래된` 이 몇 분을 넘으면 worker 가 없거나 모두 바쁜 것입니다.
- `GENERATING`/`STYLING`/`OPTIMIZING` 이 오래 남아 있으면 worker 가 중간에 죽었을 수 있습니다.
  이때는 손대지 말고 2-1 을 보세요. 서버가 알아서 회수합니다.

### worker 가 일하고 있나

```sql
SELECT leased_by, count(*) AS 진행중, max(lease_expires_at) AS 임대_만료
  FROM generation_jobs
 WHERE lease_expires_at IS NOT NULL AND status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
 GROUP BY leased_by;
```

`임대_만료` 가 이미 지난 시각이면 그 worker 는 heartbeat 를 못 보내고 있는 것입니다.

---

## 2. 자주 겪는 상황

### 2-1. worker 가 죽어서 작업이 멈춰 있다

**아무것도 하지 않아도 됩니다.** 서버가 15초마다
(`app.generation.recovery-interval-ms`) 임대가 끊긴 작업을 찾아 되돌립니다.

- 시스템 재시도 예산(`app.generation.max-system-retries`, 기본 2)이 남아 있으면 `QUEUED` 로 돌아가
  다른 worker 가 집어 갑니다.
- 예산이 없으면 `TIMEOUT` 으로 끝납니다. 사용자는 `/retry` 로 다시 시도할 수 있고,
  **코인은 빠지지 않습니다** (저장에 성공할 때만 빠지기 때문입니다).

확인:

```
grep "임대가 끊긴 작업을 회수" backend.log | tail -20
```

되돌아갔는지 보려면:

```sql
SELECT id, status, attempt_count, user_retry_count, updated_at
  FROM generation_jobs WHERE id = '<작업 id>';
```

### 2-2. 특정 작업이 계속 실패한다

실패 이유부터 봅니다. 코드와 사람이 읽을 메시지가 같이 들어 있습니다.

```sql
SELECT status, error_code, error_message, attempt_count, user_retry_count
  FROM generation_jobs WHERE id = '<작업 id>';
```

| `error_code` | 뜻 | 할 일 |
|---|---|---|
| `GLB_VALIDATION_FAILED` | 만들어진 모델이 검사를 통과하지 못함 | `generation_artifacts.validation_report_json` 의 `failures` 를 봅니다 |
| `GENERATION_FAILED` | worker 쪽 생성 실패 | worker 로그를 봅니다. 대개 VRAM 부족 또는 입력 사진 문제 |
| `UPSTREAM_TIMEOUT` | 모델이 시간 안에 못 끝냄 | 사진을 바꾸거나 품질을 낮춰 다시 시도 |

검사에 걸린 이유 자세히:

```sql
SELECT validation_status,
       validation_report_json -> 'failures' AS 실패이유
  FROM generation_artifacts WHERE generation_job_id = '<작업 id>';
```

> 검사에 걸린 작업은 자동으로 재시도하지 않습니다. 같은 사진으로 다시 만들어도 같은 이유로
> 걸릴 가능성이 높아 GPU 만 낭비하기 때문입니다. 사용자가 직접 `/retry` 하도록 둡니다.

### 2-3. 사용자가 "코인이 빠졌는데 차가 없다"고 한다

실제로 일어나면 안 되는 상황입니다. 차감과 자산 생성이 같은 트랜잭션이기 때문입니다.
확인 순서:

```sql
-- 1) 차감 기록
SELECT id, amount, reason, reference_id, created_at
  FROM coin_transactions WHERE player_id = '<플레이어 id>' ORDER BY created_at DESC LIMIT 10;

-- 2) 그 차감에 딸린 자산
SELECT * FROM owned_assets WHERE id = '<위 reference_id>';
```

둘 중 하나만 있다면 트랜잭션이 깨진 것이므로 **그대로 두고 기록을 남겨 주세요.**
손으로 행을 넣으면 멱등성 기록과 어긋나 더 꼬입니다.

같은 요청이 두 번 들어왔는지는 멱등성 기록으로 압니다:

```sql
SELECT idempotency_key, endpoint, status, created_at
  FROM idempotency_records WHERE player_id = '<플레이어 id>' ORDER BY created_at DESC LIMIT 10;
```

### 2-4. 사용자가 "차가 사라졌다"고 한다

산 차는 지워지지 않습니다. 정리 대상은 `expires_at` 이 남아 있는 파일뿐이고,
저장에 성공하면 그 값이 NULL 로 풀립니다. 확인:

```sql
SELECT f.id, f.purpose, f.expires_at, f.purged_at
  FROM uploaded_files f
  JOIN asset_files af ON af.uploaded_file_id = f.id
 WHERE af.asset_id = '<자산 id>';
```

`expires_at` 과 `purged_at` 이 모두 NULL 이어야 정상입니다.
`expires_at` 에 값이 남아 있다면 저장 트랜잭션이 중간에 끊긴 것이므로 기록을 남겨 주세요.

**저장하지 않은** 미리보기가 사라진 것은 정상입니다. 7일
(`app.generation.retention`) 이 지나면 지웁니다.

### 2-5. 업로드·저장이 503 으로 실패한다

```
503 {"code":"STORAGE_UNAVAILABLE","details":{"retryable":true}}
```

오브젝트 스토리지에 닿지 못한 것입니다. **서버 결함이 아니라 의존 서비스 장애**이므로
복구되면 그대로 다시 됩니다. 로그인·조회 같은 나머지 기능은 계속 동작합니다.

```
docker compose ps objectstorage          # 떠 있는지
docker compose logs --tail 50 objectstorage
grep "오브젝트 스토리지에 닿지 못했습니다" backend.log | tail
```

로컬에서 `s3mock` 을 재기동했다면 버킷이 사라졌을 수 있습니다:

```
docker compose up objectstorage-init
```

### 2-6. 429 가 나온다는 문의

| 응답 `code` | 층 | 뜻 |
|---|---|---|
| `RATE_LIMITED` | 호출 빈도 | 너무 자주 눌렀습니다. `details.retryAfterSeconds` 뒤에 다시 하면 됩니다 |
| `TOO_MANY_ACTIVE_JOBS` | 업무 규칙 | 동시에 만들 수 있는 수를 넘겼습니다. 진행 중인 작업이 끝나야 합니다 |

빈도 상한은 `app.rate-limit.max-requests`(기본 60/분)로 바꿉니다. 조회(GET)는 다른 바구니로
`app.rate-limit.max-read-requests`(기본 600/분)까지 받습니다. 정상 폴링의 수십 배라 일반 사용자는
닿지 않고, 탭 여러 개·고장 난 클라이언트의 폴링 폭주만 막습니다.

`503 GENERATION_QUEUE_FULL` 은 사용자 잘못이 아니라 **서버 전체 대기열이 가득 찬 것**입니다
(`app.generation.max-queue-depth`, 기본 200). worker 가 밀려 있다는 뜻이므로 §1 대기열 상태와
worker 생존을 먼저 봅니다. 상한을 올리는 것보다 worker 를 늘리는 것이 맞습니다.
**계수기가 백엔드 프로세스 메모리에 있습니다.** 백엔드를 여러 대로 늘리면 상한이 대수만큼
느슨해지고, 재시작하면 초기화됩니다.

---

## 3. 손으로 해도 되는 일 / 하면 안 되는 일

### 해도 되는 일

막힌 작업을 대기열로 되돌리기 — 회수 스케줄러가 못 잡는 예외 상황에서만:

```sql
UPDATE generation_jobs
   SET status = 'QUEUED', leased_by = NULL, lease_token_hash = NULL,
       lease_expires_at = NULL, updated_at = now()
 WHERE id = '<작업 id>' AND status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED');
```

정리를 즉시 돌리기 — 주기를 기다리지 않고 싶을 때는 백엔드를 재시작하면 기동 직후 한 번 돕니다.

### 하면 안 되는 일

- `coin_transactions` 행을 손으로 넣거나 지우는 것. 잔액은 이 원장으로 설명되어야 합니다.
- `players.coin_balance` 를 직접 고치는 것. 원장과 어긋납니다.
- `uploaded_files` 행을 지우는 것. 산 차가 어떤 사진에서 나왔는지 설명할 수 없게 됩니다.
  (바이트는 정리가 지우고 행은 남깁니다. 이것이 `purged_at` 이 있는 이유입니다.)
- `generation_jobs.status` 를 `SUCCEEDED` 로 손수 바꾸는 것. artifact 가 없는 성공이 생깁니다.

---

## 4. 로그 읽는 법

작업 상태가 바뀔 때마다 `generation.ops` 로거가 한 줄씩 남깁니다.

```
event=job_succeeded jobId=... status=SUCCEEDED worker=gpu-01 reason=- durationMs=48213 requestId=...
event=job_failed    jobId=... status=FAILED    worker=gpu-01 reason=GLB_VALIDATION_FAILED durationMs=51002 requestId=...
```

- `durationMs` 는 **접수부터 종료까지**입니다. 대기 시간이 들어 있어 사용자가 체감한 시간과 같습니다.
- `requestId` 는 사용자가 받은 오류 응답의 `requestId` 와 같습니다. 문의가 들어오면 이 값으로 찾습니다.

```
grep "requestId=<사용자가 알려준 값>" backend.log
```

실패와 타임아웃만 `WARN` 입니다. `grep WARN` 으로 한 번에 걸립니다.

**비밀은 로그에 남지 않습니다.** worker 는 `workerId` 로만 적고, 임대 토큰과 worker secret 은
어디에도 출력하지 않습니다 (토큰은 DB 에도 해시로만 둡니다).

---

## 5. 메트릭

`/actuator/metrics` 에서 봅니다. **로그인한 사용자만** 볼 수 있습니다 (`/actuator/health` 만 열려 있습니다).

| 이름 | 태그 | 쓰임 |
|---|---|---|
| `generation.job.transition` | `status`, `reason` | 상태별 전이 횟수. 실패가 갑자기 늘면 여기서 보입니다 |
| `generation.job.duration` | `status` | 접수부터 종료까지 걸린 시간 분포 |

예:

```
curl -s --cookie "SESSION=<세션>" \
  'localhost:8080/actuator/metrics/generation.job.transition?tag=status:FAILED'
```

---

## 6. 설정 한눈에

| 키 | 기본값 | 뜻 |
|---|---|---|
| `app.generation.retention` | `7d` | 저장하지 않은 파일을 얼마나 두는가 |
| `app.generation.cleanup-interval-ms` | `300000` | 정리 주기 |
| `app.generation.recovery-interval-ms` | `15000` | 끊긴 임대 회수 주기 |
| `app.generation.max-system-retries` | `2` | 시스템 오류로 다시 돌릴 횟수 |
| `app.generation.max-user-retries` | `3` | 사용자가 다시 시도할 수 있는 횟수 |
| `app.generation.max-active-jobs` | `1` | 한 사람이 동시에 돌릴 수 있는 작업 수 |
| `app.rate-limit.max-requests` | `60` | 창 하나당 상태 변경 요청 상한 |
| `app.rate-limit.max-read-requests` | `600` | 창 하나당 조회 요청 상한 (쓰기와 따로 셈) |
| `app.generation.max-queue-depth` | `200` | 서버 전체 대기열 상한. 넘으면 503 + Retry-After |
| `spring.datasource.hikari.maximum-pool-size` | `20` (`DB_POOL_MAX`) | DB 커넥션 풀. 백엔드 대수 x 이 값 < PostgreSQL `max_connections` |
| `spring.datasource.hikari.connection-timeout` | `30000` ms (`DB_POOL_CONNECTION_TIMEOUT_MS`) | 풀이 마르면 기다리는 시간. 5초로 줄이면 붐빌 때 500 이 난다 (LOAD_TEST §4) |
| `server.tomcat.threads.max` / `accept-count` | `200` / `100` | 요청 스레드 / 스레드가 다 찼을 때 대기 줄 |
| `spring.task.scheduling.pool.size` | `4` | `@Scheduled` 스레드. 섬 0.1초 틱이 정리·회수 작업 뒤에 밀리지 않게 |
| `app.rate-limit.window` | `1m` | 그 창의 길이 |
| `app.worker.lease-ttl` | `5m` | 임대 유효 시간. heartbeat 가 끊기면 이만큼 뒤 회수 |

---

## 7. 알려진 한계

| 한계 | 영향 | 지금의 대처 |
|---|---|---|
| 빈도 제한 계수기가 프로세스 메모리에 있음 | 백엔드를 여러 대로 늘리면 상한이 느슨해짐 | 백엔드 한 대 운영. 늘릴 때 공유 저장소로 옮겨야 함 |
| 정리 스케줄러에 잠금이 없음 | 여러 대면 같은 일을 중복 수행 | 같은 이유로 한 대 운영. 중복해도 결과는 같지만 스토리지 호출이 낭비됨. (회수 스케줄러는 9/12 에서 `SKIP LOCKED` 로 바뀌어 여러 대여도 같은 작업을 이중 회수하지 않는다) |
| 관리자 전용 화면·API 없음 | 위 작업이 전부 SQL | 이 문서의 SQL 사용 |
| 알림 연동 없음 | 실패가 늘어도 사람이 봐야 앎 | `grep WARN` 또는 메트릭을 외부 수집기에 연결 |
| 버킷을 만드는 주체가 백엔드가 아님 | 로컬 `s3mock` 을 재기동하면 버킷이 사라져 업로드가 404 | `docker compose up objectstorage-init` (실제 S3 는 버킷이 durable 이라 재현되지 않음) |
| ~~`/actuator/health` 가 스토리지 상태를 반영하지 않음~~ | 8/12 에 해결 | `objectStorage` 가 readiness 에 들어감 (`docs/ops/RUNBOOK.md` §3-3) |
