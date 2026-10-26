# 베타 운영 점검·장애 복구 절차 (8/12)

서버·DB·오브젝트 스토리지·AI Worker 중 어디가 아픈지 **5분 안에** 가르고, 상황별로 무엇을
하면 되는지 적은 문서입니다. 생성 작업 하나하나를 SQL 로 들여다보는 방법은
`docs/mvp3/OPERATIONS.md` 에 있고, 이 문서는 그 위의 "어디가 문제인가"를 다룹니다.

> 비밀번호·토큰은 이 문서에 적지 않습니다. 접속 정보는 `.env`(로컬) 또는 배포 환경 변수에만 둡니다.

---

## 1. 상태 점검 구조

| 경로 | 무엇을 보나 | 실패 시 | 누가 쓰나 |
|---|---|---|---|
| `GET /actuator/health/liveness` | 프로세스가 살아 있나 (외부 의존성은 **보지 않음**) | 503 | 컨테이너 재시작 판단 |
| `GET /actuator/health/readiness` | 요청을 받아도 되나: `db` + `objectStorage` + 종료 중 여부 | 503 | 로드밸런서 트래픽 판단 |
| `GET /actuator/health/generation` | 생성 파이프라인: `aiWorker` + `generationQueue` | **200 + `DEGRADED`** | 운영자·알림 |
| `GET /actuator/health` | 위 전부의 합 | DOWN 이면 503, DEGRADED 면 200 | 사람이 한눈에 |
| `GET /api/v1/admin/ops/status` | worker 별 마지막 활동, 대기열, 멈춘 작업 id, 기동 후 생성 성공률·실패율·처리 시간 | 403(관리자 아님) | 운영자 (ADMIN) |

원칙

- **liveness 는 DB 를 따라가지 않는다.** DB 가 죽었다고 백엔드를 재시작해도 낫지 않고, 재시작 루프만 생깁니다.
- **worker 장애는 readiness 를 내리지 않는다.** worker 가 없어도 로그인·조회·저장은 되고 생성 요청은
  대기열에 쌓였다가 worker 가 돌아오면 처리됩니다. 그래서 `DEGRADED`(200) 로만 알립니다.
- **상세는 관리자만.** 익명·일반 사용자는 `{"status":"UP"}` 만 봅니다. 관리자 세션으로 보면
  `components` 아래에 이유가 나옵니다 (`management.endpoint.health.roles: ADMIN`).

### 판정 기준 (모두 환경 변수로 조정)

| 항목 | 기준 | 설정 |
|---|---|---|
| worker 생존 | 마지막 활동(claim·heartbeat·complete·fail)이 2분 이내 | `OPS_WORKER_STALE_AFTER` |
| 밀린 대기 | `QUEUED` 로 10분 넘게 기다림 | `OPS_QUEUE_STALE_AFTER` |
| 멈춘 실행 | 실행 중인데 마지막 heartbeat 가 15분 넘게 없음, 또는 임대가 만료된 지 2분이 지났는데도 회수되지 않음 | `OPS_RUNNING_STALE_AFTER` |
| 점검 주기 | 60초마다 위를 점검해 경고 로그·게이지 갱신 | `OPS_MONITOR_INTERVAL_MS` |

worker 는 할 일이 없어도 몇 초마다 claim 을 부르므로, 대기 중인 worker 도 살아 있음이 기록됩니다
(`worker_heartbeats` 표, 같은 worker 의 빈 claim 은 15초에 한 번만 씁니다).

---

## 2. 5분 점검

한 번에: `./scripts/admin-check.sh` (liveness · readiness · GitLab 로그인 · 관리자 API 잠김 · 콘솔 화면).
베타 전 운영 연습은 [`admin-drills.md`](admin-drills.md).

```bash
B=http://localhost:8080
curl -s -o /dev/null -w "liveness %{http_code}\n"  $B/actuator/health/liveness
curl -s -o /dev/null -w "readiness %{http_code}\n" $B/actuator/health/readiness
curl -s $B/actuator/health/generation                          # {"status":"UP"} 또는 "DEGRADED"
# 자세히 (관리자 세션 쿠키 필요)
curl -s --cookie "SESSION=<관리자 세션>" $B/actuator/health/readiness
curl -s --cookie "SESSION=<관리자 세션>" $B/api/v1/admin/ops/status
```

| liveness | readiness | generation | 뜻 | 갈 곳 |
|---|---|---|---|---|
| 응답 없음 | 응답 없음 | — | 백엔드 프로세스가 없음 | §3-1 |
| 200 | 503 | — | DB 또는 스토리지 장애, 또는 종료 중 | §3-2, §3-3, §3-6 |
| 200 | 200 | DEGRADED | worker 없음 또는 작업이 밀림/멈춤 | §3-4, §3-5 |
| 200 | 200 | UP | 인프라 정상. 개별 작업 문제면 `OPERATIONS.md` §2 | — |

관리자 지정: GitLab 로그인이 켜져 있으면 `ADMIN_GITLAB_USERS` 에 아이디를 넣고 재시작합니다 (§5 "관리자 콘솔 GitLab 로그인").
아래 SQL 은 GitLab 로그인이 꺼져 있을 때만 씁니다. `accounts.role` 을 `ADMIN` 으로 바꿉니다. `ops/status` 는 요청마다 DB 역할을 보므로
바로 열리지만, health 상세는 로그인 때 붙는 권한을 보므로 **다시 로그인**해야 보입니다.

```sql
UPDATE accounts SET role = 'ADMIN'
 WHERE id = (SELECT account_id FROM auth_identities WHERE provider_subject = '<로그인 아이디>');
```

---

## 3. 장애 상태별 확인·복구

### 3-1. 백엔드가 응답하지 않는다

1. 프로세스·컨테이너가 떠 있는지 확인합니다.
2. 기동 로그 첫 부분에서 다음을 찾습니다.
   - `필수 환경 변수가 올바르지 않아 기동을 멈춥니다: DB_PASSWORD(비어 있음), ...`
     → 적힌 **환경 변수 이름**을 채우고 다시 시작합니다 (§5). 값은 로그에 나오지 않습니다.
   - Flyway 오류 → 마이그레이션 실패. DB 를 손으로 고치지 말고 오류 메시지를 기록한 뒤 개발자에게 넘깁니다.
3. 기동은 되는데 바로 죽는다면 `event=` 가 붙은 WARN/ERROR 줄부터 봅니다.

### 3-2. readiness 503 — DB

관리자 세션으로 `/actuator/health/readiness` 를 보면 `components.db.status = DOWN`.

```bash
docker compose ps postgres
docker compose logs --tail 50 postgres
pg_isready -h <DB 호스트> -U seoulisland -d seoulisland
```

- DB 가 돌아오면 **백엔드는 재시작하지 않아도** 커넥션 풀이 다시 붙고 readiness 가 UP 으로 돌아옵니다.
- DB 가 죽은 동안 worker 보고가 실패해도 작업은 잃지 않습니다. 임대 만료 뒤 회수 스케줄러가
  대기열로 되돌립니다 (`OPERATIONS.md` §2-1).
- 감시 스케줄러는 `event=ops_check_failed` 경고만 남기고 계속 돕니다.

### 3-3. readiness 503 — 오브젝트 스토리지

`components.objectStorage.status = DOWN`, `details.error` 에 예외 종류가 나옵니다.

```bash
docker compose ps objectstorage
docker compose logs --tail 50 objectstorage
grep "오브젝트 스토리지에 닿지 못했습니다" backend.log | tail
```

- 로컬 `s3mock` 을 재기동했다면 버킷이 사라졌을 수 있습니다 → `docker compose up objectstorage-init`
  (이 경우 `details.error` 가 `NoSuchBucketException` 계열).
- 자격 증명 오류(`S3Exception` 403)면 `STORAGE_ACCESS_KEY`/`STORAGE_SECRET_KEY` 를 확인합니다.
- 복구되면 사용자는 그대로 다시 시도하면 됩니다 (API 는 503 `STORAGE_UNAVAILABLE`, `retryable=true`).

### 3-4. generation DEGRADED — worker 가 없다 / 하트비트 만료

`components.aiWorker.details.reason`

| reason | 뜻 |
|---|---|
| `NO_WORKER_SEEN` | 이 DB 에 worker 가 한 번도 붙은 적이 없음 (처음 배포, 또는 기록을 지움) |
| `WORKER_HEARTBEAT_EXPIRED` | 붙어 있던 worker 가 모두 2분 넘게 조용함 |

`/api/v1/admin/ops/status` 의 `workers[]` 에서 worker 별 `lastSeenAt`·`lastAction`·`currentJobId` 를 봅니다.
로그에서는 대기 작업이 있는데 살아 있는 worker 가 없을 때만 `event=ops_worker_down` 이 1분마다 찍힙니다.

1. GPU PC 에서 worker 프로세스가 떠 있는지, 로그에 `claim failed`·`claim rejected` 가 있는지 봅니다.
   - `claim rejected` (401) → `WORKER_ID`/`WORKER_SECRET` 이 백엔드 `WORKER_CREDENTIALS` 와 다릅니다.
   - `claim failed` 반복 → 백엔드 주소(`BACKEND_URL`)나 네트워크 문제입니다.
2. worker 를 다시 띄웁니다 (`cd ai-worker && python -m seoulisland_worker`; 로컬 프로필은 백엔드가 기동할 때
   `LocalWorkerLauncher` 로 함께 띄우므로 백엔드 재시작). 처리하던 작업은 임대 만료 뒤
   회수되어 다시 대기열로 갑니다. 손으로 상태를 바꾸지 않습니다.
3. 몇 초 안에 `aiWorker` 가 UP 으로 돌아오는지 확인합니다.

worker 를 일부러 꺼 둔 시간(밤 등)에는 `aiWorker=DEGRADED` 가 정상입니다. 대기 작업이 없으면
`event=ops_worker_down` 경고도 나오지 않습니다.

### 3-5. generation DEGRADED — 작업이 밀리거나 멈췄다

`components.generationQueue.details` 에 `staleQueued`·`stuckRunning` 수와 작업 id(최대 20개)가 나옵니다.
로그는 `event=ops_stale_jobs ... staleQueuedJobIds=[...] stuckRunningJobIds=[...]`.

| 증상 | 원인 후보 | 할 일 |
|---|---|---|
| `staleQueued` > 0, worker 는 UP | worker 가 한 작업에 오래 붙어 있음 (GPU 1대 = 한 번에 1건) | 처리 시간이 정상인지 확인 (§4 `generation.job.duration`). 계속 늘면 worker 증설 검토 |
| `staleQueued` > 0, worker 는 DEGRADED | worker 없음 | §3-4 |
| `stuckRunning` > 0, 임대 만료 지남 | 회수 스케줄러가 돌지 않음 | `grep "임대가 끊긴 작업을 회수" backend.log` 가 최근에 없으면 백엔드 재시작. 그래도 남으면 `OPERATIONS.md` §3 의 수동 되돌리기 |
| `stuckRunning` > 0, 임대는 유효 | worker 가 heartbeat 로 임대는 늘리는데 진행이 없음 (모델이 멈춤) | worker 로그 확인 후 worker 재시작. 임대 만료 뒤 자동 회수됨 |

작업 하나의 이력은 jobId 로 찾습니다.

```bash
grep "job=<jobId>" backend.log      # 평문 로그: 요청·worker 보고·서버 처리 전부
grep "<jobId>" backend.log           # event=job_* 줄까지
```

### 3-6. readiness 503 — 종료 중

배포·재시작 중에는 정상입니다. 로그에 `event=shutdown_started inFlightRequests=N` 이 찍힌 뒤
처리 중 요청이 끝날 때까지(최대 `SHUTDOWN_TIMEOUT`, 기본 30초) 기다렸다가 종료합니다.

- 새 요청은 받지 않습니다. 로드밸런서는 readiness 503 을 보고 트래픽을 다른 곳으로 돌립니다.
- 스케줄러(회수·정리·감시)는 실행 중인 회차가 끝날 때까지 기다립니다.
- worker 가 들고 있던 작업은 DB 에 그대로 남습니다. 재기동 뒤 worker heartbeat 가 이어지면 계속 진행되고,
  끊겼으면 임대 만료 뒤 회수됩니다. **작업을 잃지 않습니다.**
- worker 쪽은 SIGTERM 을 받으면 지금 작업을 끝까지 보고한 뒤 종료합니다 (`ai-worker` `WorkerLoop`).

강제 종료(SIGKILL)는 피합니다. 해야 했다면 위와 같이 임대 만료 뒤 자동 회수됩니다.

### 3-7. 그림 저장이 "연결이 끊겼어요"로 실패한다 — 업로드 PUT

presign 은 되는데 브라우저가 presigned URL 로 PUT 하지 못한 경우가 대부분입니다.
`uploaded_files` 에 행은 생기는데 `finalized_at` 이 비어 있으면 이 경우로 확정합니다.

```sql
SELECT id, created_at, finalized_at FROM uploaded_files ORDER BY created_at DESC LIMIT 10;
```

```bash
docker inspect <백엔드 컨테이너> --format '{{range .Config.Env}}{{println .}}{{end}}' | grep STORAGE_PUBLIC
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://<도메인>/storage/<버킷>/x
```

- `STORAGE_PUBLIC_ENDPOINT` 가 `http://…` 이거나 `localhost` 면 → 페이지와 같은 `https://<도메인>/storage` 로 바꾸고
  백엔드를 재기동합니다 (env 는 재기동해야 반영).
- `/storage/…` 가 `text/html`(index.html) 을 돌려주면 nginx 에 `location /storage/` 가 없습니다 → README "배포" 의 블록 추가.
- 2026-10-22 운영에서 두 가지가 겹쳐 실제로 났습니다 (http 주소 + nginx location 없음).

---

## 4. 지표

`/actuator/metrics/<이름>` (로그인 필요). 외부 수집기는 같은 이름을 그대로 쓰면 됩니다.

| 이름 | 태그 | 뜻 | 출처 |
|---|---|---|---|
| `generation.job.transition` | `status`, `reason` | 상태 전이 횟수. `status:FAILED` 비율이 실패율 | 7단계 (기존) |
| `generation.job.duration` | `status` | 접수~종료 처리 시간 분포 | 7단계 (기존) |
| `generation.queue.depth` | — | 대기(QUEUED) 작업 수 | 8/12 |
| `generation.jobs.running` | — | 실행 중 작업 수 | 8/12 |
| `generation.queue.oldest.age` | — | 가장 오래 기다린 대기 작업의 대기 초 | 8/12 |
| `generation.jobs.stale` | `kind=queued\|running` | 밀린/멈춘 작업 수 | 8/12 |
| `ai.worker.alive` | — | 살아 있는 worker 수 | 8/12 |

생성 **성공률·실패율·처리 시간**은 새로 세지 않고 위 `generation.job.*` 메트릭을 그대로 읽습니다.

- 기동 후 누적: `/api/v1/admin/ops/status` 의 `generationSinceStart` (`succeeded`·`failed`·`timedOut`·`successRate`·`failureRate`·`successMeanMs`)
- 기간을 정한 집계·퍼널은 4/12 베타 계측 쪽 집계를 씁니다 (그 모듈이 들어온 뒤).

8/12 게이지는 60초 주기 점검 결과를 읽습니다(메트릭 조회가 DB 를 부르지 않게). 실시간 값은 health 나 ops/status 를 봅니다.

### 외부 모니터링 연결 (아직 연결하지 않음)

유료 서비스는 연결하지 않았고, 붙일 수 있는 형태까지만 만들었습니다.

- **health**: `/actuator/health/readiness`·`/actuator/health/generation` 을 업타임 체커가 찌르면 됩니다.
  `generation` 은 장애여도 200 이므로 **본문의 `"status":"DEGRADED"` 문자열**로 알림을 거세요.
- **로그**: `prod`(또는 `json-logs`) 프로필이면 한 줄 JSON(ECS) 으로 나갑니다. `requestId`·`jobId`·`workerId`
  가 필드로 들어 있어 수집기에서 바로 필터됩니다. 알림 후보: `event=ops_stale_jobs`, `event=ops_worker_down`,
  `event=job_failed`, `event=worker_report_rejected`, `event=config_incomplete`.
- **메트릭**: Micrometer 이름 그대로입니다. Prometheus 로 긁으려면 `micrometer-registry-prometheus` 의존성을
  추가하고 `management.endpoints.web.exposure.include` 에 `prometheus` 를 더하면 됩니다. 이때
  `/actuator/**` 가 로그인 필요이므로 수집기 전용 접근 경로(내부망 제한 등)를 먼저 정해야 합니다.

---

## 5. 배포 전 필수 설정

`prod` 프로필(`SPRING_PROFILES_ACTIVE=prod`)은 아래 값이 **비었거나 `.env.example` 의 예시값(`change-me`)이면
기동을 멈춥니다.** 오류 메시지에 빠진 환경 변수 이름이 한 번에 모두 나옵니다. 값은 출력하지 않습니다.

| 환경 변수 | 용도 |
|---|---|
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | PostgreSQL |
| `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | 오브젝트 스토리지 |
| `WORKER_CREDENTIALS` | `workerId:secret` 하나 이상 (쉼표로 여러 개면 **모두** 진짜 값이어야 함 — 하나라도 `change-me` 면 멈춤) |
| `ANALYTICS_ACTOR_SECRET` | 분석 익명 식별자 (분석을 끄면 `ANALYTICS_ENABLED=false` 로 면제) |

로컬·테스트는 같은 검사를 경고(`event=config_incomplete`)로만 합니다. 로컬에서도 막으려면 `APP_OPS_STRICT_CONFIG=true`.

**`SPRING_PROFILES_ACTIVE=prod` 를 꼭 지정하세요.** 빠뜨리면 `application.yml` 의 `spring.profiles.default: local` 로 떠서
로그인 없이 벨·기록을 바꾸는 레거시 데모 API(`/api/players`, `/api/shop`, `/api/rankings`, `/api/games`)와
dev 도구 경로가 열립니다. 이때 기동 로그에 `event=default_profile` 경고가 남으니 배포 직후 확인하세요.

선택 설정: `SHUTDOWN_TIMEOUT`, `OPS_WORKER_STALE_AFTER`, `OPS_QUEUE_STALE_AFTER`, `OPS_RUNNING_STALE_AFTER`,
`OPS_MONITOR_INTERVAL_MS` (`.env.example` 참고).

### QA 파이프라인 GitLab 토큰 (선택, docs/designs/qa-pipeline.md)

`QA_GITLAB_PROJECT` · `QA_GITLAB_TOKEN` 이 둘 다 있어야 켜진다. 없으면 보상 · QA 보드는 그대로 되고 GitLab 이슈와 qatodo 커밋만 안 한다.

| 환경 변수 | 값 |
|---|---|
| `QA_GITLAB_PROJECT` | `s15-final/S15P31B206` |
| `QA_GITLAB_TOKEN` | 프로젝트 액세스 토큰 (아래) |
| `QA_TODO_BRANCH` | qatodo.md 를 커밋할 브랜치, 기본 `qa-todo` (main 아님 → 배포 안 돔) |
| `QA_REWARD_BASE` · `QA_REWARD_BONUS` | 신고 보상 코인, 기본 10 · 10 |

토큰 만들기 · 바꾸기:

1. GitLab 프로젝트 → Settings → Access Tokens → 이름 `qa-bot`, 역할 **Developer**, 스코프 **`api` 만**, 만료일은 베타 끝날 즈음
2. 값은 채팅 · 이슈 · 커밋에 붙이지 않는다. EC2 의 백엔드 환경 변수에만 넣고 재시작
3. main 이 보호 브랜치(Maintainer 만 push)인지 확인한다 — 이 토큰으로 main 이 바뀌면 안 된다
4. 새는 것 같으면 GitLab 에서 바로 Revoke → 새로 만들어 2번. 만료 전에 같은 방법으로 교체
5. 확인: 관리자 콘솔 QA 보드 → [📋 qatodo.md] 가 "GitLab 꺼짐" 이 아니고, [지금 다시 만들기] 가 커밋에 성공

### 관리자 콘솔 GitLab 로그인 (1025 TODO 13번)

넷 다 있어야 켜진다. 켜지면 `/admin/` 로그인 화면에 **GitLab 버튼만** 나오고 아이디 · 비밀번호 칸은 사라진다.
없으면 예전처럼 게임 계정(role=ADMIN) 로그인. 확인: `curl https://k15b206.p.ssafy.io/api/v1/admin/auth/config` → `{"gitlab":true}`

| 환경 변수 | 값 |
|---|---|
| `ADMIN_GITLAB_CLIENT_ID` | GitLab 앱의 Application ID |
| `ADMIN_GITLAB_CLIENT_SECRET` | GitLab 앱의 Secret |
| `ADMIN_GITLAB_REDIRECT_URI` | `https://k15b206.p.ssafy.io/api/v1/admin/auth/gitlab/callback` (운영 nginx 가 `/api/` 만 넘기므로 이 주소) |
| `ADMIN_GITLAB_USERS` | 관리자로 들일 GitLab 아이디, 쉼표로 (예: `sa051,teammate2`) |
| `ADMIN_GITLAB_BASE_URL` | 기본 `https://lab.ssafy.com` (안 넣어도 됨) |

앱 등록 · 켜기:

1. lab.ssafy.com → 오른쪽 위 프로필 → **Edit profile → Applications → Add new application**
   - Name `서울섬 관리자`, Redirect URI 위 표의 값, **Confidential 체크**, Scopes **`read_user` 만**
2. 나온 Application ID · Secret 을 EC2 백엔드 환경 변수에 넣는다. **blue · green 두 색 모두** (배포 때 색이 바뀌어도 유지).
   값은 채팅 · 이슈 · 커밋에 붙이지 않는다
3. 백엔드 재시작(또는 main 배포) → 위 `curl` 로 `{"gitlab":true}` 확인
4. `/admin/` → [GitLab 으로 로그인] → 허용한 아이디는 들어가지고, 목록에 없는 아이디는 "관리자로 등록된 GitLab 계정이 아니에요"
5. 관리자를 늘리거나 줄일 때는 `ADMIN_GITLAB_USERS` 만 고치고 재시작. Secret 이 샌 것 같으면 GitLab 앱에서 Renew secret → 2번

### QA 자동 작업 (🤖 자동 작업 맡기기)

1. 관리자 콘솔 QA 보드 → 받아들인 티켓(GitLab 이슈가 생긴 것) → **🤖 자동 작업 맡기기** → 어떻게 고칠지 쓰고 확인
2. 서버가 이슈에 지시 댓글(`<!-- seoulisland:autofix-instruction -->`)과 라벨 `auto-fix` 를 붙인다 = 큐
3. 일꾼 PC 의 `./scripts/qa-autofix.sh` 가 큐를 가져가 worktree 에서 `claude -p` 로 고치고 MR(`Closes #n`)
   - 자동 머지는 하지 않는다 (`auto-fix:review`). 사람이 보고 머지 → 배포 → 이슈 닫힘 → 신고자 메일
     신고문은 테스터가 쓴 입력이라, 거기 숨긴 지시가 검토 없이 운영에 나가면 안 된다
   - 마이그레이션 · CI · 배포 · 보안 설정 · scripts/ 를 건드렸거나 400줄 넘게 바꿨으면 MR 에 ⚠️ 표시
   - 진행은 이슈 라벨: `auto-fix:working` → `done` · `review` · `failed` (+ 댓글). 다시 맡기면 진행 라벨을 떼고 처음부터
4. 일꾼은 관리자 지시만 따르고 신고 본문은 설명으로만 넘긴다 (CLAUDE.md "QA TODO")

일꾼 켜기 — 팀원 누구나 자기 PC 에서 (10분마다, PC 가 켜져 있을 때만):

1. 준비: `glab auth login --hostname lab.ssafy.com` · `claude` 한 번 실행해 로그인 · `frontend` 에서 `npm ci`
2. 저장소 루트에서 `./scripts/qa-autofix-install.sh` (Windows 는 Git Bash → 작업 스케줄러, 맥 · 리눅스는 crontab)
3. 끄기 `./scripts/qa-autofix-install.sh --off` · 지금 큐 보기 `./scripts/qa-autofix.sh --dry` · 로그 `../S15P31B206-autofix/run.log`

여러 명이 켜 둬도 된다: 이슈마다 "🤖 일꾼 가져감" 댓글을 먼저 단 PC 하나만 작업하고 나머지는 건너뛴다.
작업은 그 팀원의 Claude 계정 · git 이름으로 돈다.

---

## 6. 로그와 민감정보

모든 로그 줄에 문맥이 붙습니다.

```
2026-10-20T14:30:01.123+09:00  WARN [nio-8080-exec-3] c.s.s.g.worker.WorkerJobController [rid=5f1c... job=3f2b... worker=gpu-01] : event=worker_report_rejected action=HEARTBEAT code=LEASE_INVALID
```

- `rid` 는 사용자가 받은 오류 응답의 `requestId` 와 같습니다. 문의가 오면 `grep "rid=<값>"`.
- `job` 은 경로에 작업 id 가 있는 요청과 worker claim 에 붙습니다. 경로 값이 UUID 가 아니면 넣지 않습니다(로그 위조 방지).

출력 직전에 다음을 가립니다 (평문·JSON 모두, `ops.logging.LogMasker`).

| 대상 | 예 → 결과 |
|---|---|
| 비밀번호·secret·토큰·키·쿠키·세션 | `password=abc` → `password=****`, `X-Worker-Secret: x` → `X-Worker-Secret: ****` |
| Bearer 토큰 | `Bearer eyJ...` → `Bearer ****` |
| presigned URL 서명 | `X-Amz-Signature=...` → `X-Amz-Signature=****` |
| 원본 이미지·파일 바이트 | `data:image/png;base64,...` → `data:<omitted>`, 200자 이상 base64 → `<binary omitted>` |
| 이메일 | `hong@example.com` → `****@example.com` |

마스킹은 마지막 방어선입니다. 비밀을 로그 인자로 넘기지 않는 것이 먼저입니다.

---

## 7. 알려진 한계

| 한계 | 영향 | 대처 |
|---|---|---|
| 감시·회수 스케줄러에 잠금이 없음 | 백엔드를 여러 대로 늘리면 같은 경고가 대수만큼 찍힘 | 한 대 운영 (`docs/mvp3/TODO.md` §4) |
| worker 생존 기록은 worker 가 백엔드를 부를 때만 갱신 | 네트워크만 끊긴 worker 와 죽은 worker 를 구분하지 못함 | worker PC 로그로 구분 |
| 파일 로그 설정 없음 (`logback-spring.xml` 은 콘솔만) | 파일로 남기려면 실행 시 리다이렉트 | `java -jar ... > backend.log 2>&1` 또는 수집기 |
| 관리자 지정 화면 없음 | 환경 변수 수정 · 재시작이 필요 | `ADMIN_GITLAB_USERS` (GitLab 꺼짐이면 §2 의 SQL) |
| 알림 연동 없음 | 사람이 봐야 앎 | §4 의 연결 지점 사용 |
