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

`artifact` 는 5단계에서 채운다(검사 결과 + 짧게 사는 미리보기 URL). 남의 작업은 `404`.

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

## 4. Worker 내부 API (미구현 — 4단계)

- `POST /internal/v1/generation-jobs/claim`
- `POST /internal/v1/generation-jobs/{jobId}/heartbeat`
- `POST /internal/v1/generation-jobs/{jobId}/complete`
- `POST /internal/v1/generation-jobs/{jobId}/fail`

## 5. 저장·자산 (미구현 — 6단계)

- `POST /api/v1/generation-jobs/{jobId}/save`
- `GET /api/v1/me/assets?type=VEHICLE`
- `PUT /api/v1/me/worlds/{worldId}/active-vehicle`
