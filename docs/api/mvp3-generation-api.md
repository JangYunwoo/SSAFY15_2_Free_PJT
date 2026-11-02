# MVP 3 AI 자동차 API 계약

- 기준일: 2026-10-19
- 상태: 작성 중 (단계별로 채운다)
- 상위 설계: `docs/mvp.md` §7·§8·§13, `docs/erd-api-design.md` §12.1
- 구현 현황: `docs/mvp3/IMPLEMENTATION_CHECKLIST.md`

설계 문서는 MVP 3 엔드포인트 **목록**과 `/save` 예시 하나만 고정해 두었다
(`IMPLEMENTATION_CHECKLIST.md` D-09). 이 문서는 구현하면서 확정한 요청·응답을
프론트엔드가 그대로 쓸 수 있도록 적는다. 구현되지 않은 절은 "미구현"으로 둔다.

---

## 1. 공통 규칙

### 1.1 인증

- 세션 쿠키 `SEOULISLAND_SESSION` (`HttpOnly`, `SameSite=Lax`, 운영에서는 `Secure`).
- 모든 `/api/v1/**` 는 로그인 필요. 로그인은 `POST /api/v1/auth/login`.
- **요청 본문은 `playerId` 를 받지 않는다.** 행위자는 세션에서만 나온다.
- 남의 리소스는 존재를 숨겨 `404` 로 답한다 (`403` 을 주면 존재 여부가 샌다).

### 1.2 오류 형식

```json
{
  "code": "UNSUPPORTED_FILE",
  "message": "이미지 검사를 통과하지 못했습니다: 선언한 checksum 과 실제 내용이 다름",
  "requestId": "0192f1f0-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
  "details": { "fileId": "...", "scanStatus": "REJECTED", "rejectReason": "..." }
}
```

- `requestId` 는 응답 헤더 `X-Request-Id` 와 같은 값이다. 요청 때 같은 헤더로 보내면
  (영숫자·`-`·`_` 64자 이내) 그 값을 이어 쓴다.
- 코드 목록은 `docs/mvp.md` §13.2 를 따른다. MVP 3 에서 새로 쓰는 코드:
  `LEASE_INVALID`(409, worker lease 불일치·만료).

### 1.3 공통 한도

| 항목 | 기본값 | 설정 키 |
|---|---|---|
| 이미지 한 장 크기 | 12MB | `app.generation.max-image-bytes` |
| 이미지 픽셀 수 | 16,000,000 | `app.generation.max-image-pixels` |
| 임시 파일 보존 | 7일 | `app.generation.retention` |
| 업로드 URL 유효 시간 | 15분 | `app.storage.upload-url-ttl` |
| 미리보기 URL 유효 시간 | 5분 | `app.storage.preview-url-ttl` |
| 서버 전체 생성 대기열 상한 | 200건 | `app.generation.max-queue-depth` |
| 상태 변경 요청 빈도 (사용자별) | 60/분 | `app.rate-limit.max-requests` |
| 조회 요청 빈도 (사용자별, 쓰기와 따로 셈) | 600/분 | `app.rate-limit.max-read-requests` |

`429`·`503` 거절에 `details.retryAfterSeconds` 가 있으면 `Retry-After` 헤더도 같은 값으로 온다.
클라이언트는 그 시간이 지난 뒤 다시 시도한다.

**응답에 `storageKey` 는 절대 담기지 않는다.** 클라이언트는 `fileId` 와 짧게 사는
presigned URL 만 받는다.

---

## 2. 업로드 (구현 완료)

생성 입력 이미지는 **API 서버를 거치지 않고** 클라이언트가 Object Storage 로 직접 올린다.
서버는 올리기 전에 티켓을 끊고(presign), 올린 뒤에 실제 object 를 다시 읽어 검사한다(finalize).

```
1) POST /api/v1/uploads/presign          -> 업로드 티켓
2) PUT  <uploadUrl>                       -> 클라이언트 → Object Storage (서버 미경유)
3) POST /api/v1/uploads/{fileId}/finalize -> 서버가 재검증 후 CLEAN/REJECTED 확정
```

`CLEAN` 인 파일만 생성 작업 입력으로 쓸 수 있다.

### 2.1 `POST /api/v1/uploads/presign`

요청:

```json
{
  "mimeType": "image/png",
  "sizeBytes": 219,
  "checksum": "65c95eb2704e221f..."
}
```

| 필드 | 규칙 |
|---|---|
| `mimeType` | `image/png` · `image/jpeg` · `image/webp` 만 허용 |
| `sizeBytes` | 1 이상, `max-image-bytes` 이하 |
| `checksum` | 올릴 내용의 SHA-256, 소문자 hex 64자리 |

성공 `201 Created`:

```json
{
  "fileId": "3829f395-24ed-44a7-a99c-0dad72fcd6f4",
  "uploadUrl": "http://localhost:9000/seoulisland/uploads/source/<playerId>/<objectId>.png?X-Amz-...",
  "method": "PUT",
  "requiredHeaders": { "content-length": "219", "content-type": "image/png" },
  "uploadExpiresAt": "2026-10-19T11:15:00Z",
  "retentionExpiresAt": "2026-10-26T11:00:00Z"
}
```

- `requiredHeaders` 는 **서명에 묶인 값**이다. 하나라도 빠지거나 다르면 스토리지가 거절한다.
  즉 티켓에 적힌 것과 다른 형식·크기는 애초에 올라가지 않는다.
- `uploadExpiresAt` 이 지나면 다시 presign 한다.
- `retentionExpiresAt` 은 저장(결제)하지 않았을 때 파일이 삭제되는 시각이다.

오류:

| 상태 | 코드 | 상황 |
|---|---|---|
| `400` | `UNSUPPORTED_FILE` | 허용하지 않는 `mimeType`, 크기 상한 초과 |
| `400` | `INVALID_REQUEST` | `checksum` 형식 오류 등 요청 형식 문제 |
| `401` | `AUTH_REQUIRED` | 로그인 안 함 |

### 2.2 `PUT <uploadUrl>` (Object Storage 직접 업로드)

`requiredHeaders` 를 그대로 싣고 파일 바이트를 본문으로 보낸다. 응답 `200`.
`Content-Length` 는 HTTP 클라이언트가 자동으로 넣는 경우가 많으니 중복 지정하지 않아도 된다.

### 2.3 `POST /api/v1/uploads/{fileId}/finalize`

요청 본문 없음.

성공 `200 OK`:

```json
{
  "fileId": "3829f395-24ed-44a7-a99c-0dad72fcd6f4",
  "scanStatus": "CLEAN",
  "mimeType": "image/png",
  "sizeBytes": 219,
  "widthPx": 160,
  "heightPx": 90,
  "expiresAt": "2026-10-26T11:00:00Z",
  "rejectReason": null
}
```

**서버가 다시 확인하는 것** — presign 때 클라이언트가 말한 값은 하나도 믿지 않는다.

| 검사 | 방법 |
|---|---|
| 실제 크기 | 스토리지 object 의 크기 ↔ 선언한 `sizeBytes` |
| 실제 내용 | 내려받은 바이트의 SHA-256 ↔ 선언한 `checksum` |
| 실제 형식 | 매직바이트로 판별한 형식 ↔ 선언한 `mimeType` |
| 해상도 | 머리글에서 읽은 가로×세로 ↔ `max-image-pixels` |

형식과 해상도는 **이미지를 디코딩하지 않고** 머리글만 읽어 판단한다. 작은 파일이 거대한
비트맵으로 부풀어 메모리를 터뜨리는 공격을 상한 검사 *전에* 막기 위해서다.

오류:

| 상태 | 코드 | 상황 |
|---|---|---|
| `400` | `UNSUPPORTED_FILE` | 재검증 실패. 파일은 `REJECTED` 로 **저장된 뒤** 이 응답이 나간다. `details.rejectReason` 참고 |
| `404` | `RESOURCE_NOT_FOUND` | 없는 파일 또는 **남의 파일** |
| `409` | `ALREADY_FINALIZED` | 이미 거부된 파일을 다시 finalize |
| `422` | `INVALID_STATE_TRANSITION` | 아직 올리지 않음 |

거부 사유(`details.rejectReason`):

- `선언한 크기와 실제 크기가 다름`
- `선언한 checksum 과 실제 내용이 다름`
- `선언한 형식과 실제 형식이 다름`
- `PNG · JPEG · WebP 이미지가 아님`
- `해상도 상한 초과`
- `크기 상한 초과`

동작 규칙:

- **중복 finalize 는 안전하다.** 이미 `CLEAN` 인 파일을 다시 부르면 상태를 바꾸지 않고 같은 응답을 준다.
- **한 번 거부된 파일은 다시 검사하지 않는다.** 같은 키에 다른 내용을 올려 거부를 우회하는 길을 막는다. 새로 presign 해야 한다.
- 남의 파일 finalize 는 상태를 바꾸지 않고 `404` 로 끊는다.

---

## 3. 생성 작업 (구현 완료)

AI 실행은 요청 안에서 하지 않는다. 작업을 접수해 `202 Accepted` 로 답하고,
별도 worker 가 queue 에서 가져간다. **생성과 미리보기는 무료다.**

### 3.1 `POST /api/v1/generation-jobs`

요청:

```json
{
  "vehicleTemplateCode": "seoul-car",
  "inputs": [
    { "fileId": "...", "viewRole": "FRONT" },
    { "fileId": "...", "viewRole": "LEFT" }
  ]
}
```

| 필드 | 규칙 |
|---|---|
| `vehicleTemplateCode` | 선택. 비우면 `seoul-car`. **버전은 받지 않는다** |
| `inputs` | 1~4장. `viewRole` 은 `FRONT`·`BACK`·`LEFT`·`RIGHT` |

입력 규칙:

- **`FRONT` 1장 필수.** 나머지 세 방향은 선택.
- 같은 방향 두 번 금지, 같은 파일을 두 방향에 쓰는 것도 금지.
- 모든 파일이 **요청자 소유**이고 **`CLEAN`** 이며 보존 기간이 남아 있어야 한다.

**서버가 정하는 값** — 요청에 넣어도 무시된다:
`jobType`(항상 `IMAGE_TO_VEHICLE`), 차량 템플릿 **버전**, 스타일 프로필과 버전,
`modelName`, `modelVersion`, 소유자.

성공 `202 Accepted`:

```json
{
  "jobId": "6585d5ab-4023-451d-9c34-41cc7f40d17d",
  "status": "QUEUED",
  "attemptCount": 0,
  "userRetryCount": 0,
  "createdAt": "2026-10-19T12:00:00Z"
}
```

작업 행과 `outbox_events`(`GENERATION_JOB_QUEUED`)가 같은 트랜잭션으로 남는다.
커밋된 작업이 queue 에 안 실리는 일이 없게 하기 위해서다.

오류:

| 상태 | 코드 | 상황 |
|---|---|---|
| `400` | `INVALID_VIEW_SET` | FRONT 없음 / 방향 중복 / 같은 파일 중복 |
| `400` | `INVALID_REQUEST` | 입력이 비었거나 형식 오류 |
| `401` | `AUTH_REQUIRED` | 로그인 안 함 |
| `404` | `RESOURCE_NOT_FOUND` | 없는 파일 또는 **남의 파일** |
| `422` | `INVALID_STATE_TRANSITION` | `CLEAN` 이 아닌 파일, 보존 기간이 지난 파일 |
| `422` | `INCOMPATIBLE_TEMPLATE` | 없는/비활성 차량 템플릿 코드 |
| `429` | `GENERATION_LIMIT_EXCEEDED` | 진행 중 작업이 이미 있음, 하루 횟수 초과 |
| `503` | `GENERATION_QUEUE_FULL` | 서버 전체 대기열이 상한(`max-queue-depth`)에 닿음. `details.retryAfterSeconds` + `Retry-After` 헤더. 접수되지 않았으므로 같은 요청을 나중에 다시 보내면 된다 (9/12 신규) |

같은 사용자가 같은 요청을 동시에 여러 번 보내면(더블 클릭) 하나만 `202` 이고 나머지는 `429` 다.

동시 작업 제한은 세어 보는 것만으로는 동시 요청을 막지 못한다. 최종 방어선은
`uq_generation_job_active_requester` 부분 유일 인덱스이고, 그 위반도 같은 `429` 가 된다.

### 3.2 `GET /api/v1/generation-jobs/{jobId}`

성공 `200 OK`:

```json
{
  "jobId": "...",
  "status": "GENERATING",
  "progressPercent": 40,
  "errorCode": null,
  "errorMessage": null,
  "attemptCount": 0,
  "userRetryCount": 0,
  "cancelRequested": false,
  "vehicleTemplate": { "code": "seoul-car", "version": 1 },
  "modelName": "Hunyuan3D-2mv",
  "modelVersion": "hunyuan3d-dit-v2-mv-turbo",
  "inputs": [ { "fileId": "...", "viewRole": "FRONT" } ],
  "createdAt": "...", "startedAt": null, "finishedAt": null,
  "artifact": null
}
```

`artifact` 는 worker 가 결과를 보고한 뒤 채워진다.

```json
"artifact": {
  "validationStatus": "PASSED",
  "polygonCount": 41233,
  "fileSizeBytes": 5242880,
  "widthM": 1.80, "heightM": 1.45, "lengthM": 4.30,
  "validationReport": { "passed": true, "checked": [...], "failures": [],
                        "measured": { "minY": 0.0, "lengthM": 4.3, ... },
                        "reported": {...}, "generation": { "seed": 1234, "steps": 5 } },
  "previewUrl": "짧게 사는 signed URL (PASSED 일 때만)",
  "thumbnailUrl": "짧게 사는 signed URL (PASSED 일 때만)",
  "previewUrlExpiresAt": "...",
  "expiresAt": "저장하지 않으면 삭제되는 시각(7일)"
}
```

- **검사를 통과한 결과에만 미리보기 URL 을 준다.** `FAILED`·`PENDING` 이면 `previewUrl` 과
  `thumbnailUrl` 은 `null` 이다. 통과하지 못한 파일은 주소를 아는 것만으로 열 수 있으면 안 된다.
- URL 수명은 `app.storage.preview-url-ttl`(기본 5분). 만료되면 이 API 를 다시 호출한다.
- 저장 키(`storageKey`)는 어떤 응답에도 담기지 않는다.

남의 작업은 `404`.

상태 값: `QUEUED → PREPROCESSING → GENERATING → STYLING → OPTIMIZING → VALIDATING → SUCCEEDED`,
종료 상태는 `SUCCEEDED`·`FAILED`·`TIMEOUT`·`CANCELLED`.

### 3.3 `POST /api/v1/generation-jobs/{jobId}/cancel`

성공 `204 No Content`.

- `QUEUED` — 아무도 집어가지 않았으므로 **즉시** `CANCELLED`.
- 실행 중 — 중간에 죽일 수 없으므로 `cancel_requested_at` 만 적는다.
  worker 가 heartbeat 응답에서 이를 보고 스스로 멈춘다(4단계).
- 이미 끝난 작업 — `422 INVALID_STATE_TRANSITION`.

### 3.4 `POST /api/v1/generation-jobs/{jobId}/retry`

성공 `202 Accepted` (본문은 3.1 과 같음).

- **시스템 오류로 끝난 작업만** 다시 돌릴 수 있다 (`FAILED`·`TIMEOUT`).
  사용자가 취소했거나 이미 성공한 작업은 `409 JOB_NOT_RETRYABLE`.
- 사용자 재생성 횟수(`userRetryCount`)와 worker 자동 재시도 횟수(`attemptCount`)는
  **예산이 따로다**. 재시도하면 `attemptCount` 는 0 으로 돌아가고 `userRetryCount` 가 1 오른다.
- 재생성 횟수를 모두 쓰면 `429 GENERATION_LIMIT_EXCEEDED`.

### 3.5 `GET /api/v1/generation-jobs/recoverable`

차고를 다시 열었을 때 이어서 보여 줄 **내** 작업. 새로고침·로그아웃 뒤에도 브라우저가
`jobId` 를 들고 있을 필요가 없도록 서버 DB 가 정본이다.

- 있으면 `200 OK`, 본문은 3.2 와 같다 (성공 결과면 새로 서명한 `artifact.previewUrl` 포함).
- 없으면 `204 No Content` (오류 아님).
- 고르는 순서
  1. 진행 중 작업(`QUEUED`~`VALIDATING`, 취소 요청 중 포함)이 있으면 그것. 1인 1건이다.
  2. 없으면 **가장 최근에 끝난**(`finishedAt` 최신) 작업 1건만 본다.
     - `SUCCEEDED` 이고 아직 저장하지 않았고, 결과가 `PASSED`·보존 기간 안이면 돌려준다.
     - `FAILED`·`TIMEOUT` 이고 끝난 지 24시간 안이면 돌려준다.
     - 저장한 작업·`CANCELLED`·24시간 지난 실패면 `204`. 더 오래된 작업을 거슬러 찾지 않는다
       (이미 다음 걸음으로 넘어간 사용자에게 지난 결과를 다시 띄우지 않기 위해).
- 남의 작업은 상태와 무관하게 절대 돌려주지 않는다. 로그인하지 않으면 `401`.

## 4. Worker 내부 API (구현 완료)

브라우저는 이 경로에 접근하지 않는다. GPU 가 달린 지정 PC 가 **바깥에서 안으로** 요청을
걸어 작업을 가져간다. 사용자 세션과 신뢰 경계가 완전히 분리되어 있다.

### 4.1 인증

| 헤더 | 쓰임 |
|---|---|
| `X-Worker-Id` | 서비스 신원 |
| `X-Worker-Secret` | 서비스 비밀값 |
| `X-Lease-Token` | claim 으로 받은 작업 임대 토큰 (claim 이후 모든 호출) |

- 자격은 `app.worker.credentials` 에 `id:secret,id:secret` 로 둔다. 여러 개를 동시에
  허용하므로 **무중단 회전**이 된다(새 키 추가 → worker 이전 → 옛 키 제거).
- 비교는 `MessageDigest.isEqual` 로 한다. 실패해도 어떤 헤더가 틀렸는지 알려 주지 않는다.
- 로그에는 worker id 앞 3글자만 남는다. 비밀값·토큰은 어떤 형태로도 남기지 않는다.
- 실패는 `401 AUTH_REQUIRED`.

### 4.2 `POST /internal/v1/generation-jobs/claim`

요청 본문 없음. 큐가 비면 `204 No Content`.

성공 `200 OK`:

```json
{
  "jobId": "...",
  "leaseToken": "평문, 이 응답에서 단 한 번만 나간다",
  "leaseExpiresAt": "...",
  "jobType": "IMAGE_TO_VEHICLE",
  "modelName": "Hunyuan3D-2mv",
  "modelVersion": "hunyuan3d-dit-v2-mv-turbo",
  "attemptCount": 0,
  "vehicleTemplate": { "code": "seoul-car", "version": 1, "limitConfig": { ... } },
  "styleProfile": { "code": "seoul-island", "version": 1, "shaderConfig": {}, "materialConfig": {}, "paletteConfig": {} },
  "inputs": [ { "viewRole": "FRONT", "downloadUrl": "presigned GET", "mimeType": "image/png",
                "sizeBytes": 219, "checksum": "..." } ],
  "upload": {
    "model":     { "fileId": "...", "url": "presigned PUT", "method": "PUT", "requiredHeaders": {...} },
    "thumbnail": { "fileId": "...", "url": "presigned PUT", "method": "PUT", "requiredHeaders": {...} }
  },
  "profile": { "code": "VEHICLE", "kind": "VEHICLE", "outputKind": "GLB", "limitConfig": { ... }, "inputRules": { ... } }
}
```

- `profile` (8번 공통 프로필, `generation_profiles`): 종류별 규격. `limitConfig` 는 서버가 결과를 검사할 기준이다 —
  프로필에 자기 `limit_config_json` 이 있으면 그것(물고기 등), 없으면 작업에 고정된 차량 템플릿 기준(차량, 예전과 같음).
  차량이 아닌 작업(`IMAGE_TO_FISH` 등)은 `vehicleTemplate` 이 `null` 이다. 예전 worker 는 `profile` 을 무시해도 된다.
- 대기열에서 가장 오래된 `QUEUED` 를 `FOR UPDATE SKIP LOCKED` 로 집는다. worker 를 여러 대로
  늘려도 **같은 작업이 두 곳에 가지 않는다**. 잠긴 행은 기다리지 않고 건너뛴다.
- 집은 작업은 `PREPROCESSING` 이 되고 lease 세 컬럼이 한꺼번에 채워진다.
- **임대 토큰 평문은 저장하지 않는다.** DB 에는 SHA-256 해시만 남는다. DB 가 통째로 새도
  남의 작업을 이어받아 결과를 덮어쓸 수 없다.
- 업로드 티켓은 서버가 미리 만든 파일 행의 키로만 서명된다. worker 는 그 작업 경로 밖으로
  한 바이트도 쓸 수 없다.
- `limitConfig` 는 JSON 그대로 내려간다. worker 가 이 상한에 맞춰 만들고, 서버가 같은
  기준으로 다시 검사한다.

### 4.3 `POST /internal/v1/generation-jobs/{jobId}/heartbeat`

요청 `{ "status": "GENERATING", "progressPercent": 40 }` →
응답 `{ "jobId", "status", "cancelRequested", "leaseExpiresAt" }`.

- 살아 있음을 알리고 **임대를 연장**한다.
- `cancelRequested` 가 사용자 취소를 worker 에게 전달하는 **유일한 통로**다. 실행 중인
  작업을 서버가 강제로 죽일 수 없기 때문이다.
- 파이프라인을 거꾸로 돌리려 하면 `422 INVALID_STATE_TRANSITION`.
- 토큰·worker 불일치 또는 임대 만료는 `409 LEASE_INVALID` → worker 는 작업을 놓는다.

### 4.4 `POST /internal/v1/generation-jobs/{jobId}/complete`

```json
{ "modelFileId": "...", "thumbnailFileId": "...",
  "polygonCount": 41233, "fileSizeBytes": 5242880,
  "widthM": 1.82, "heightM": 1.44, "lengthM": 4.31,
  "metadata": { "seed": 1234, "steps": 5, "octree": 256 } }
```

응답 `{ "jobId", "status", "validationStatus", "validationFailures": [] }`.

**worker 의 보고를 그대로 믿지 않는다.** 서버가 올라온 GLB 를 직접 열어 검사한다.

| 검사 | 기준 |
|---|---|
| GLB 컨테이너 | 매직 `glTF`, glTF 2.0, 머리글 길이 == 실제 크기 |
| 파일 크기 | `limitConfig.budget.maxFileSizeBytes`, 보고값 == 실제값 |
| 폴리곤 수 | `limitConfig.budget.maxPolygonCount` (기본 80,000) |
| 차량 치수 | `limitConfig.bounds` 의 길이·너비·높이 범위 |

통과하면 작업 `SUCCEEDED` + artifact `PASSED`(미리보기·저장이 열린다),
실패하면 작업 `FAILED` + artifact `FAILED`. 결과는 `validation_report_json` 에
검사 항목·실패 사유·보고값·생성 계보(모델·설정)와 함께 남는다.

> 5단계에서 glTF JSON 청크까지 파고들어 NaN·외부 URI·노드/재질/텍스처 수·축·바닥을 더 본다.

### 4.5 `POST /internal/v1/generation-jobs/{jobId}/fail`

요청 `{ "errorCode": "GPU_OOM", "errorMessage": "...", "retryable": true }` →
응답 `{ "jobId", "status", "attemptCount" }`.

- **재시도 예산은 서버가 센다** (`app.generation.max-system-retries`, 기본 2).
  worker 가 스스로 몇 번 돌릴지 정하면 죽은 worker 의 재시도가 영영 끝나지 않는다.
- `retryable` + 예산 남음 + 취소 요청 없음 → `QUEUED` 로 되돌리고 `attemptCount` 증가.
- 그 밖에는 `FAILED` 로 끝낸다.

### 4.6 임대 만료 회수 (스케줄러)

worker 가 죽거나 네트워크가 끊기면 작업이 "실행 중"인 채로 영원히 남고, 그 사용자는
동시 작업 제한에 걸려 새로 만들지도 못한다. 그래서 `lease_expires_at` 이 지난 진행 작업을
주기적으로 회수한다.

- 취소 요청이 있던 작업 → `CANCELLED`
- 재시도 예산 남음 → `QUEUED` (다른 worker 가 가져간다)
- 예산 소진 → `TIMEOUT`

회수 대상은 `FOR UPDATE SKIP LOCKED` 로 집는다(한 번에 최대 100건). worker 가 complete·fail·heartbeat
로 그 행을 잡고 있으면 이번 회차에서 건너뛴다. complete 는 GLB 를 잠금 없이 검사한 뒤 쓰기 직전에
행을 잠그고 임대를 다시 확인하므로, 검사하는 사이 임대가 끝나 회수·재claim 된 작업의 결과는
`409 LEASE_INVALID` 로 버려진다. 같은 결과를 동시에 두 번 complete 해도 한 번만 반영된다(나머지 `409`).
사용자 취소·재시도도 같은 행을 잠그고 바꾼다.

## 5. 저장·자산 (구현 완료)

### 5.1 `POST /api/v1/generation-jobs/{jobId}/save`

**MVP 3 에서 코인이 빠지는 유일한 지점이다.** 생성과 미리보기는 무료이고, 저장에
성공할 때만 차감한다. 그래서 실패 환불이 아예 생기지 않는다.

헤더: `Idempotency-Key` **필수** (없으면 `400 INVALID_REQUEST`).
요청 본문: **없음.**

성공 `201 Created`:

```json
{
  "operationId": "c84a645b-...",
  "assetId": "...",
  "vehicleTemplate": { "code": "seoul-car", "version": 1 },
  "chargedCoins": 500,
  "coinBalance": 500
}
```

서버가 확인하는 것: 작업이 `SUCCEEDED`, artifact 가 `PASSED`, 요청자 == 작업 소유자,
아직 구매되지 않음, 잔액 충분. 가격은 `vehicle_templates.template_item_id` →
`item_definitions.base_price` 에서 읽는다. **클라이언트는 가격을 보내지 않는다.**

한 트랜잭션에서 함께 일어나는 일:

| 기록 | 내용 |
|---|---|
| `players.coin_balance` | 차감 |
| `coin_transactions` | `VEHICLE_SAVE` leg (`balance_after` 포함) |
| `business_operations` | 멱등성 기록 + 응답 보관 |
| `owned_assets` | `VEHICLE`, `ACTIVE` |
| `generated_assets` | 작업·artifact·생성 계보 |
| `vehicle_instances` | 차량 템플릿 연결 |
| `asset_files` | GLB · THUMBNAIL |
| `asset_transfers` | `CREATE` |
| `uploaded_files.expires_at` | `NULL` 로 해제 (영구 승격) |

**잠금 순서는 작업 → artifact → 지갑** (docs/mvp.md:865). 모든 요청이 같은 순서로
잠가야 서로를 기다리다 교착하지 않는다.

중복 차감을 막는 장치가 세 겹이다.

1. `business_operations (actor, type, idempotency_key)` 유일 조건 — 같은 키 재시도는
   **저장된 응답을 그대로** 돌려준다.
2. `generated_assets.generation_job_id` 유일 조건 — 키가 달라도 같은 결과는 한 번만 팔린다.
3. 작업 행 잠금 — 동시 요청이 같은 검사를 동시에 통과하지 못한다.

오류:

| 상태 | 코드 | 상황 |
|---|---|---|
| `400` | `INVALID_REQUEST` | `Idempotency-Key` 없음 / 100자 초과 |
| `404` | `RESOURCE_NOT_FOUND` | 없는 작업 또는 **남의 작업** |
| `409` | `IDEMPOTENCY_KEY_REUSED` | 같은 키를 다른 요청에 사용 |
| `409` | `ALREADY_PURCHASED` | 이미 저장한 결과 |
| `409` | `ASSET_BUSY` | 같은 키의 요청이 처리 중 |
| `422` | `ARTIFACT_NOT_READY` | 작업이 `SUCCEEDED` 가 아니거나 artifact 가 `PASSED` 아님 |
| `422` | `INSUFFICIENT_COIN` | 잔액 부족 (`details.price`, `details.coinBalance`) |

### 5.2 `GET /api/v1/me/assets?type=VEHICLE&cursor=&size=20`

```json
{ "items": [ { "assetId": "...", "assetType": "VEHICLE", "lifecycleStatus": "ACTIVE",
               "vehicleTemplate": { "code": "seoul-car", "version": 1 },
               "glbUrl": "짧게 사는 signed URL",
               "thumbnailUrl": "짧게 사는 signed URL",
               "createdAt": "..." } ],
  "nextCursor": "opaque-cursor-or-null" }
```

내 것만 나온다. 저장 키는 담기지 않는다. 최신순(`created_at DESC, id DESC`)이다.

- `size` 기본 20, 1~50 으로 잘린다. `cursor` 는 앞 응답의 `nextCursor` 를 그대로 보낸다 (9/12 에서 추가).
- 커서는 `(created_at, id)` 를 담은 opaque 문자열이라 사이에 새 차가 생겨도 겹치거나 빠지지 않는다.
  잘못된 커서는 `400 INVALID_REQUEST`.
- 예전처럼 파라미터 없이 부르면 첫 20대만 온다. 다음 쪽이 있으면 `nextCursor` 가 `null` 이 아니다.
- 한 페이지는 차 수와 상관없이 목록 1·파일 1·템플릿 1 쿼리로 읽는다 (예전: 차 1대당 4~5개, N+1).

### 5.3 `PUT /api/v1/me/worlds/{worldId}/active-vehicle`

요청 `{ "vehicleAssetId": "..." }` → `200 { "worldId", "vehicleAssetId", "updatedAt" }`.

- 현재 소유자 · `VEHICLE` 유형 · `ACTIVE` 상태를 모두 확인한다 (docs/mvp.md:480).
- **월드마다 한 대**다 (`uq_player_vehicle_selection`). 다시 지정하면 바꿔 끼운다.
  처음 고르는 요청이 동시에 여러 번 와도 upsert 라 모두 `200` 이고 한 줄만 남는다 (9/12).
- 남의 차나 없는 월드는 `404`. 자동차가 아니면 `400`, 쓸 수 없는 상태면 `422`.

### 5.4 `GET /api/v1/me/worlds/{worldId}/active-vehicle`

게임이 월드에 들어갈 때 한 번 부른다. **모양(GLB)과 성능(템플릿)을 함께** 준다.

```json
{ "worldId": "...", "vehicleAssetId": "...",
  "vehicleTemplate": {
    "code": "seoul-car", "version": 1,
    "physics":    { "maxSpeed": 11, "boostSpeed": 16, "accel": 1.2, "brake": 20,
                    "reverse": 4, "steer": 1.9, "offroad": 0.5, "coast": 0.6 },
    "attachment": { "seat": [0, 0.32, -0.2],
                    "wheels": [[-0.72, 0.85], [0.72, 0.85], [-0.72, -0.85], [0.72, -0.85]],
                    "wheelRadius": 0.28,
                    "collisionSize": { "widthM": 1.5, "lengthM": 2.6 } } },
  "glbUrl": "짧게 사는 signed URL", "thumbnailUrl": "...", "updatedAt": "..." }
```

- **둘을 나눠 주지 않는 이유**: 모양만 먼저 받으면 기본 성능으로 달리는 어정쩡한 순간이 생긴다.
- 아직 차를 안 골랐으면 **`200` + 전부 `null`** 이다. `404` 가 아닌 이유는 "안 골랐다"가
  오류가 아니라 정상 상태이기 때문이다. 게임은 이때 기본 차로 탄다.
- `physics` · `attachment` 는 `vehicle_templates` 의 JSON 을 **그대로** 통과시킨다.
  서버가 구조를 정의하지 않는다 — 이 값은 게임 클라이언트와 콘텐츠 팀 사이의 약속이고,
  서버가 중간에서 모양을 고치면 템플릿을 늘릴 때마다 서버도 같이 고쳐야 한다.
- 차를 산 뒤 템플릿이 새 버전으로 올라가도 **살 때 박아 둔 버전**을 그대로 쓴다
  (`vehicle_instances.vehicle_template_id`). 어제 산 차가 오늘 다르게 달리면 안 된다.
- 없는 월드는 `404`.

### 5.5 `GET /api/v1/worlds`

```json
{ "items": [ { "id": "...", "code": "seoul-island", "name": "서울섬" } ] }
```

5.3 · 5.4 가 `worldId`(서버가 만든 UUID)를 요구하는데 클라이언트가 그것을 알 길이 없어서
넣었다. 코드를 하드코딩하게 두면 월드가 하나일 때는 돌아가지만 두 번째 월드가 생기는
순간 클라이언트를 고쳐야 한다. `ACTIVE` 인 월드만 내보낸다.

---

## 6. 프론트엔드 연동 (그려서 타기)

`frontend/` 가 위 API 를 쓰는 순서다. 화면은 `G` 키 또는 HUD 의 **🎨 차 만들기** 로 연다.

| 단계 | 호출 | 파일 |
|---|---|---|
| 1. 그리기 | — (캔버스 → PNG `Blob`) | `components/DrawCanvas.jsx` |
| 2. 올리기 | `POST /uploads/presign` → 스토리지 `PUT` → `POST /uploads/{id}/finalize` | `api/generationApi.js` |
| 3. 생성 | `POST /generation-jobs` | `api/generationApi.js` |
| 4. 진행률 | `GET /generation-jobs/{id}` 2초 간격 | `game/garageJob.js` |
| 4-1. 복구 | 차고를 열 때 `GET /generation-jobs/recoverable` (회원만) | `game/garageJob.js` |
| 4-2. 취소·재시도 | `POST /generation-jobs/{id}/cancel` · `/retry` | `game/garageJob.js` |
| 5. 미리보기 | `artifact.previewUrl` → `GLTFLoader` | `components/VehiclePreview.jsx` |
| 6. 저장 | `POST /generation-jobs/{id}/save` (+`Idempotency-Key`) | `api/generationApi.js` |
| 7. 고르기 | `GET /me/assets` · `PUT .../active-vehicle` | `api/vehicleApi.js` |
| 8. 섬에서 타기 | `GET .../active-vehicle` → `car.setTemplate()` · `car.setBody()` | `game/myVehicle.js` |

- **그림 바이트는 백엔드를 거치지 않는다.** presign 으로 받은 주소로 브라우저가 스토리지에
  직접 올린다. 큰 그림을 올려도 서버 메모리가 늘지 않는다.
- 4번 폴링 간격이 2초인 이유: 생성은 분 단위라 더 자주 물어도 알 수 있는 게 없다.
- **창 닫기와 생성 취소는 다르다.** 창 닫기는 화면과 폴링만 멈추고 서버 작업은 계속 돈다.
  `생성 취소` 버튼만 3.3 을 부른다. 취소 뒤에는 상태를 다시 조회해 `QUEUED` 였으면 바로
  `CANCELLED`, 실행 중이었으면 worker 가 멈출 때까지 폴링한다.
- 차고를 다시 열면 4-1 로 작업을 찾아 진행 중이면 같은 `jobId` 로 폴링을 다시 시작하고,
  성공 결과면 미리보기·저장 화면을, 실패·timeout 이면 이유와 `다시 시도`(3.4) 를 보여 준다.
  `jobId` 는 `localStorage` 에 두지 않는다.
- 회원이 바뀌거나 로그아웃하면 이전 회원 작업 화면을 즉시 지우고, 그 뒤에 도착한 이전 응답은 버린다.
  같은 작업을 지켜보는 폴러는 한 번에 하나뿐이다.
- 미리보기 주소(`previewUrlExpiresAt`)가 끝나기 30초 전에 3.2 를 다시 불러 새 주소를 받는다.
- 8번이 실패하면(로그인 안 함·네트워크·GLB 깨짐) **조용히 기본 차로 탄다.** 차를 못
  불러온다고 게임이 멈추면 안 된다.

## 7. 운영자 미리 만들기 — 물고기 프로필 (8번 공통 플랫폼 2단계)

차량과 **같은 대기열 · worker · lease · 재시도 · 검사기**를 쓴다. 다른 것은 `generation_profiles` 의 `FISH` 행뿐이다.
냥을 쓰지 않고, 관리자가 승인하기 전에는 게임에 나오지 않는다. 모든 관리자 API 는 `AdminGuard` + 감사 로그(`admin_actions`).

| 메서드 · 경로 | 설명 |
|---|---|
| `POST /api/v1/admin/generation/fish-jobs` | `{speciesCode, sourceFileId, extraInputs?[{fileId, viewRole}], sourceKind: AI_IMAGE\|HAND_DRAWN, prompt?, promptVersion?, imageModel?, imageModelLicense?, imageSeed?, displayLengthM?, reason?}` → 202 `{assetId, jobId, status: GENERATING}`. 실제 사진(`PHOTO`)은 400. AI 그림은 프롬프트 · 모델 · 라이선스 필수. `displayLengthM` 을 비우면 `fish_species` 평균 길이 |
| `GET /api/v1/admin/generation/content-assets?profile&status&contentKey` | 목록 (작업이 실패로 끝났으면 `FAILED` 로 보임, 실패 이유 `errorCode`/`errorMessage`) |
| `GET /api/v1/admin/generation/content-assets/{id}` | 2D · 3D 나란히 비교: `sourceUrl`(2D) · `modelUrl`(상세) · `lodUrl`(월드) · `thumbnailUrl` (10분), 체크섬 · 프롬프트 · 모델 버전 |
| `POST .../content-assets/{id}/approve` · `/reject` | `{reason}` 필수. 승인하면 같은 어종의 이전 승인본은 `SUPERSEDED`. 반려하면 결과 파일은 보존 기간 뒤 정리 |
| `GET /api/v1/fish-models` | 게임(7번 도감)용 **승인본만** `{models: [{contentKey, modelUrl, lodUrl, thumbnailUrl, modelSha256, lodSha256, displayLengthM, approvedAt}]}` |

worker 쪽:

- claim 응답 `jobType: IMAGE_TO_FISH`, `vehicleTemplate: null`, `profile.limitConfig`(물고기 기준), `content: {contentKey, displayLengthM, headHint: "+X", promptVersion}`,
  `upload.lod` (월드 LOD 자리 — 프로필 `lod.count >= 2` 일 때).
- worker 후처리(`ai-worker/seoulisland_worker/fish.py`): 긴 축 → X, 머리 → +X, 바닥 y=0 · X/Z 중심 · 표시 길이로 축척, 좌우 대칭 검사
  (90분위 거울 거리 / 몸길이 ≤ `checks.symmetry.maxAsymmetryRatio`), LOD 2개(상세 ≤ 1.5MB · 30k 폴리곤, 월드 ≤ 500KB · 3k 폴리곤).
  차량 전용 단계(바퀴 마스크 · 섀시 · 도색 마스크 · 차량 품질 검사)는 없다.
- complete 에 `lodFileId` · `lodPolygonCount` · `lodFileSizeBytes` 를 더한다. 서버는 상세 GLB 를 프로필 기준으로, 월드 LOD 를 월드 상한으로 같은 `GlbValidator` 로 검사한다.
  LOD 가 빠지거나 넘치면 `GLB_VALIDATION_FAILED`.
- 서버 검사기는 X 폭을 `widthM`, Z 를 `lengthM` 으로 잰다. 물고기는 몸길이가 `widthM` 이고 `lengthM` 은 몸 두께다.
- 대기열 순서: 사용자 작업이 먼저, 운영자 미리 만들기는 뒤 (35종을 한꺼번에 줄 세워도 사용자가 기다리지 않게). 물고기 작업은 1인 1건 진행 중 제한에서 빠진다.
- 3D 모델은 프로필 데이터가 아니라 worker 설정이다 (모델 무관). Hunyuan3D 라이선스 지역 문제(`docs/fishing/fishing-collection-design.md` §4)는 아직 확인 전이다.

## 8. 관리자 — 모든 종류의 생성 작업 (8번 공통 플랫폼 3단계)

관리자 콘솔 `/admin/` → **AI 생성** 탭. 모두 `AdminGuard`, 바꾸는 요청은 사유 필수 + `admin_actions` 감사 (같은 트랜잭션).

| 메서드 · 경로 | 설명 |
|---|---|
| `GET /api/v1/admin/generation/jobs?player&profile&status&from&to&limit` | 검색. `player` = 플레이어 id 또는 닉네임 일부, `status` = 상태 또는 `ACTIVE`(진행 중 전부), `from`/`to` = ISO 시각(만든 때). 실패 이유 `errorCode`/`errorMessage`, 걸린 시간 `totalSeconds`, 저장 자산 `assetId`/`assetDisabled`, 운영자 콘텐츠 `contentKey`/`contentStatus` |
| `GET /api/v1/admin/generation/jobs/{id}` | 상세 + 입력 파일 · 검사 보고서(`artifact.report`) · 이 작업의 감사 기록 |
| `POST .../jobs/{id}/retry` `{reason}` | FAILED · TIMEOUT · CANCELLED → QUEUED. 시스템 재시도 예산 새로, 오류 · 취소 요청 지움. **냥을 다시 받지 않고 사용자 재생성 횟수도 쓰지 않는다.** 같은 사람의 다른 작업이 진행 중이면 429 |
| `POST .../jobs/{id}/cancel` `{reason}` | 대기 중이면 바로 CANCELLED + 비용 환불, 실행 중이면 취소 요청 (worker 가 heartbeat 에서 보고 멈춤) |
| `POST /api/v1/admin/generation/assets/{assetId}/disable` · `/enable` `{reason}` | 저장된 생성 자산 끄기 · 켜기. 꺼지면 내 자산 · 활성 차 · 섬 공유 응답에서 GLB · 썸네일이 빠져 **게임은 기본 모양**을 쓴다. 소유권 · 계보는 그대로 |
| `POST /api/v1/admin/generation/content-assets/{id}/disable` · `/enable` | 운영자 미리 만들기 승인본 끄기 · 다시 켜기 (도감은 기본 모양) |

섬에서 이미 보이고 있는 차는 다음 차 정보 갱신(입장 · 차 바꾸기) 때 기본 모양으로 바뀐다.

## 9. 지표 · 복구 (8번 공통 플랫폼 5단계)

`GET /api/v1/admin/generation/metrics?hours=24` (AdminGuard) — 관리자 콘솔 **운영 상태** · **AI 생성** 탭에 표로 보인다.

- 프로필마다: 최근 N시간 만든 수 · 성공 · 실패 · 시간 초과 · 취소, 실패율 = (실패 + 시간 초과) / (성공 + 실패 + 시간 초과),
  재시도율 = 시스템 재시도나 사용자 재생성이 한 번이라도 있었던 작업 비율, 걸린 시간(성공만) 접수→끝 평균 · p95 · 실행(시작→끝) 평균 · p95,
  지금 대기 · 실행 중 · 가장 오래 기다린 시간.
- `queueCapacity`: 설정된 GPU 대기열 상한(`app.generation.max-queue-depth`)과 제안값 = 10분 ÷ (GPU 프로필 실행 p95). 실측이 없으면 제안 없음.
- `gpuMemory` 는 `null` (worker 가 보고하지 않음).
- 모든 숫자는 `generation_jobs` 행에서 계산한다 → 서버 재시작에도 남는다.

복구 훈련 (`GenerationRecoveryDrillTest`): worker 강제 종료(heartbeat 멈춤 → lease 만료) → `GenerationJobRecovery` 가 다시 대기열로 →
새 worker 가 끝냄, 옛 worker 의 늦은 완료는 409 `LEASE_INVALID` → 결과 1개 · 비용 1번 (차량 · 물고기 모두). 서버 재시작은 메모리 상태 없이
살아 있던 worker 가 같은 token 으로 이어서 끝내고, 꺼진 사이 lease 가 끝난 작업만 회수되는 것으로 확인한다. 사진 분석은 같은 표에서
`VehicleImageJobRecovery` 가 TIMEOUT · 재시도로 처리한다 (`VehicleImageJobApiTest`).
