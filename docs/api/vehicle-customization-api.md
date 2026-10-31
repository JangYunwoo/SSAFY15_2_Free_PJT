# 차량 꾸미기 + 실차 사진 분석 API 계약 (Customization v1)

- 기준일: 2026-10-21
- 상태: Phase 0 동결 (변경은 통합 리드만)
- 상위 설계: `docs/designs/vehicle-customization-photo-mvp.md`
- 기계 판독 정본: `shared/vehicle-customization/`
  - `customization-v1.schema.json` — Customization v1 JSON Schema
  - `templates/seoul-car.v1.json` — VehicleTemplate v1 manifest (projection·마스크·합성 순서·3D surface)
  - `stock-decals.v1.json` — stock decal allowlist
  - `contract.v1.json` — 한도·job 상태 전이·오류 코드
  - `fixtures/` — schema conformance · 합성 golden · 사진 분석 golden · 3D pose

공통 규칙(세션 인증, 오류 본문 `{code,message,requestId,details}`, 남의 리소스는 404)은
`docs/api/mvp3-generation-api.md` §1 과 같다. 아래는 이 기능에서 새로 정한 것만 적는다.

---

## 1. 공통 계약

### 1.1 Customization v1

```json
{
  "version": 1,
  "vehicleAssetId": "3f0c2a54-8d1e-4b6a-9c2f-0a1b2c3d4e5f",
  "templateCode": "seoul-car",
  "templateVersion": 1,
  "bodyColor": "#C61E32",
  "secondaryColor": "#111111",
  "finish": "glossy",
  "decals": [
    { "ref": { "kind": "stock", "stockId": "stripe-01" }, "side": "left",
      "x": 0.45, "y": 0.52, "scale": 0.30, "rotation": 15, "flipX": false, "opacity": 1.0 }
  ],
  "source": "manual"
}
```

| 규칙 | 값 |
|---|---|
| 알 수 없는 필드 | 모든 object 에서 거부 (`additionalProperties: false`) |
| null | 어떤 필드도 null 불가 |
| 색 | 대문자 `#RRGGBB` (sRGB) |
| `finish` | `matte` · `glossy` · `metallic` |
| `source` | `manual` · `image` · `mixed` (mixed 가 되면 image 로 돌아가지 않음) |
| decal 수 | 최대 10. 배열 순서 = z-order (뒤가 위) |
| decal 참조 | `{kind:"stock", stockId}` 또는 `{kind:"upload", fileId}` 만 |
| `x`,`y` | 템플릿 좌상단 기준 decal **중심**, 0..1 |
| `scale` | 렌더 폭 / 템플릿 폭, (0, 1]. 원본 종횡비 유지 |
| `rotation` | degree, 시계 방향 +, 저장 형태는 `[-180, 180)` |
| `opacity` | 0..1 |
| 직렬화 크기 | UTF-8 16 KiB 이하 |
| v1 에 없는 것 | `wheelId`, `parts`, `front`, `rear` — 다음 schema version 에서 추가 |

**schema subset.** 세 언어 validator 는 schema 파일을 직접 읽어 다음 키워드만 해석한다:
`type properties required additionalProperties const enum pattern minimum maximum exclusiveMinimum
exclusiveMaximum maxItems items $ref oneOf $defs` (주석용 `$schema $id title description` 은 무시).
`fixtures/schema-cases.v1.json` 의 46개 케이스가 모든 언어에서 같은 판정을 내야 한다.

**rotation 정규화.** 클라이언트는 저장 전에 `r' = ((r+180) mod 360 + 360) mod 360 − 180` 으로 정규화한다.
서버는 유한한 숫자 rotation 이 범위를 벗어나면 같은 식으로 정규화한 뒤 schema 를 검사한다
(그래서 `rotation: 190` 은 `-170` 으로 저장된다). NaN·문자열은 `INVALID_CUSTOMIZATION`.

**source 전이.** 분석 결과(`image`)를 편집기로 열고 `bodyColor · secondaryColor · finish · decals`
중 하나라도 바꾸는 첫 편집에서 `mixed` 가 된다. 같은 값으로 되돌려도 `mixed` 다. 서버는 PATCH 에서
`mixed → image` 전환을 `INVALID_CUSTOMIZATION` 으로 거부한다.

### 1.2 VehicleTemplate v1 (`seoul-car` v1)

- side 별 1024×512, sRGB, straight alpha, side `left`·`right`.
- 두 템플릿 모두 차량 전방(+z)이 이미지 **오른쪽**, `u` 는 후방→전방, `v` 는 위→아래.
  오른쪽 면을 암묵적으로 반전하지 않는다. 바깥에서 보면 left 면은 거울상이므로 글자·방향이 있는
  decal 은 사용자가 `flipX` 로 맞춘다.
- 차량 local 좌표: 전방 +z, 위 +y, 운전자 기준 왼쪽 +x. 픽셀 ↔ 차량: `z = −1.3 + 2.6·u`, `y = 1.3 − 1.3·v`.
- body·secondary·protected 마스크와 3D decal geometry 는 manifest `regions` 의 같은 projection 에서 나온다.
- 합성 순서 (`composite.order`): 바탕 차체색 → 보조색 → decals(배열 순) → 명암 → 반사광(finish) → 보호 부품 → body mask.
  마지막 단계에서 body mask 밖 RGBA 는 전부 0 이다.
- 편집기 preview 와 주행 CanvasTexture 는 `frontend/src/vehicle/compositor.js` 하나가 만든 같은 raw RGBA 를
  쓴다. 백엔드는 렌더링하지 않고, worker 는 Customization v1 후보만 돌려준다.
- golden 비교는 PNG 바이트가 아니라 decode 한 1024×512 raw RGBA 의 SHA-256 으로 한다.

### 1.3 식별자·소유권

- `vehicleAssetId` = `owned_assets.id`. 꾸밀 수 있는 차는 **절차형 기준 차량**(`vehicle_instances.appearance_kind = 'PROCEDURAL'`,
  템플릿 `seoul-car` v1)뿐이다. 생성 GLB 차는 `INCOMPATIBLE_TEMPLATE`(목록에서는 `customizable=false`, 잠김 표시).
- 차량·preset·파일·작업이 내 것이 아니면 존재를 숨기고 `404 RESOURCE_NOT_FOUND`
  (파일은 `404 FILE_NOT_OWNED` — 없는 파일과 같은 코드).
- 요청 본문에 `playerId` 없음. 행위자는 세션에서만.

### 1.4 멱등성·낙관적 잠금

- `Idempotency-Key` 헤더(1..100자) **필수**: 기준 차량 받기, preset 생성, clone, 사진 분석 접수.
  같은 키 + 같은 요청 → 처음 응답 그대로(같은 status). 같은 키 + 다른 요청 → `409 IDEMPOTENCY_KEY_REUSED`.
  (저장소 기존 `business_operations` 패턴)
- 버전 비교는 **본문 `version`** 하나로 통일한다: PATCH 본문, active preset PUT 본문, DELETE 는 `?version=`.
  최신이 아니면 `409 VERSION_CONFLICT`, `details.currentVersion`. 응답의 `version` 은 1 부터 저장마다 +1.

### 1.5 오류 코드

| code | status | 언제 |
|---|---|---|
| `INVALID_REQUEST` | 400 | 형식 오류(본문 JSON 깨짐, 커서 등) |
| `INVALID_CUSTOMIZATION` | 400 | schema·크기·stock allowlist·source 전이 위반. `details.path`, `details.reason` |
| `UNSUPPORTED_IMAGE` | 400 | decal/cache 파일이 MIME·실제 포맷·해상도·checksum 불일치 |
| `RESOURCE_NOT_FOUND` | 404 | 없음 또는 남의 것 |
| `FILE_NOT_OWNED` | 404 | 업로드 파일이 없음·남의 것·finalize(CLEAN) 전 |
| `VERSION_CONFLICT` | 409 | 낙관적 잠금 실패 |
| `ACTIVE_CUSTOMIZATION` | 409 | 장착 중 preset 삭제 |
| `LAST_CUSTOMIZATION` | 409 | 차량의 마지막 preset 삭제 |
| `PRESET_LIMIT` | 409 | 차량당 preset 20개 초과 |
| `IDEMPOTENCY_KEY_REUSED` | 409 | 키 재사용 |
| `ANALYSIS_IN_PROGRESS` | 409 | 사용자당 진행 중 분석 1개 |
| `JOB_NOT_RETRYABLE` | 409 | COMPLETED·CANCELLED·retryable=false FAILED·attempt 상한 |
| `INVALID_STATE_TRANSITION` | 422 | 끝난 작업 취소, 쓸 수 없는 차량(비활성) |
| `INCOMPATIBLE_TEMPLATE` | 422 | GLB 차·템플릿 code/version 불일치 |
| `JOB_LEASE_LOST` | 409 | (worker) lease 만료·fencing token/attempt 불일치 |
| `IMAGE_QUALITY_TOO_LOW` · `MULTIPLE_VEHICLES` · `VEHICLE_TOO_SMALL` · `NO_VEHICLE_FOUND` · `UNSUPPORTED_IMAGE` | — | 분석 job `error.code` (사용자 원인, retryable=false) |
| `JOB_TIMEOUT` · `WORKER_INPUT_UNAVAILABLE` · `WORKER_INTERNAL` | — | 분석 job `error.code` (인프라 원인, retryable=true) |

---

## 2. 기준 차량

### `POST /api/v1/me/base-vehicle` (Idempotency-Key 필수)

꾸밀 수 있는 절차형 `seoul-car` 한 대를 무료로 받는다. 플레이어마다 평생 한 번
(`uq_vehicle_instance_procedural_creator`). 이미 받았으면 그 차를 `200` 으로 돌려준다.

```json
// 201 (처음) | 200 (이미 있음)
{ "vehicleAssetId": "3f0c2a54-…", "appearanceKind": "PROCEDURAL",
  "vehicleTemplate": { "code": "seoul-car", "version": 1 }, "activeCustomizationId": "b1e0…", "created": true }
```

받을 때 서버가 기본 preset(`기본 꾸미기`: `bodyColor #FF8FA3`, `secondaryColor #FFFFFF`, `matte`, decal 없음, `manual`)을
만들고 active 로 둔다. 차 보유 대수 제한은 없다 (2026-10-26 `VehicleCapacityPolicy` · `VEHICLE_CAPACITY_EXCEEDED` 삭제).
받은 차를 남에게 넘겼으면 다시 받을 수 없다 (`422 INVALID_STATE_TRANSITION`, `details.reason=BASE_VEHICLE_ALREADY_GRANTED`).

### `GET /api/v1/me/assets?type=VEHICLE` (기존, 필드 추가)

각 항목에 `appearanceKind`(`PROCEDURAL`|`GLB`), `customizable`(bool), `activeCustomizationId`(nullable) 추가.

---

## 3. 템플릿

### `GET /api/v1/vehicles/{vehicleAssetId}/template`

```json
200
{ "vehicleAssetId": "3f0c…", "templateCode": "seoul-car", "templateVersion": 1,
  "manifest": { …templates/seoul-car.v1.json 그대로… },
  "stockDecals": [ { "stockId": "stripe-01", "label": "레이싱 줄무늬", "width": 512, "height": 64, "tint": "secondary", "rawRgbaSha256": "…" } ] }
```

- 404: 차가 없음/남의 차. 422 `INCOMPATIBLE_TEMPLATE`: GLB 차.
- 템플릿·stock PNG 는 불변 정적 자산(프런트 번들, `shared/vehicle-customization/`)이며 URL 이 아니라
  `rawRgbaSha256` 로 무결성을 확인한다.

---

## 4. Preset (customization)

### 응답 형식 `CustomizationResponse`

```json
{
  "customizationId": "b1e0c9d8-…",
  "vehicleAssetId": "3f0c…",
  "name": "빨간 줄무늬",
  "templateCode": "seoul-car",
  "templateVersion": 1,
  "data": { …Customization v1… },
  "version": 3,
  "active": true,
  "decalFiles": [ { "fileId": "9a8b…", "url": "https://…signed…", "urlExpiresAt": "…", "width": 256, "height": 128, "rawRgbaSha256": "…" } ],
  "preview": { "left": { "url": "…", "rawRgbaSha256": "…" }, "right": null },
  "createdAt": "2026-10-21T01:00:00Z",
  "updatedAt": "2026-10-21T01:05:00Z"
}
```

- `decalFiles` 는 `data.decals[].ref.kind = "upload"` 인 파일의 짧은 signed URL. 저장 키는 노출하지 않는다.
- `preview` 는 cache artifact (§4.8). 없거나 현재 `version` 과 맞지 않으면 null.

### 4.1 `GET /api/v1/vehicles/{vehicleAssetId}/customizations?cursor=&size=20`

`200 { "items": [CustomizationResponse…], "nextCursor": "…" | null }` — `(created_at DESC, id DESC)` 커서,
size 1..50. **처음 호출에서 preset 이 하나도 없으면 서버가 기본 preset 을 만들고 active 로 둔다** (꾸밀 수 있는 차만).

### 4.2 `POST /api/v1/customizations` (Idempotency-Key 필수)

```json
{ "vehicleAssetId": "3f0c…", "name": "빨간 줄무늬", "data": { …Customization v1… }, "activate": false }
```

`201 CustomizationResponse`. `data.vehicleAssetId` 는 본문 `vehicleAssetId` 와 같아야 한다.
`name` 은 1..40자, 생략하면 `"꾸미기 N"`.

### 4.3 `GET /api/v1/customizations/{customizationId}` → `200 CustomizationResponse`

### 4.4 `PATCH /api/v1/customizations/{customizationId}`

```json
{ "version": 3, "name": "새 이름", "data": { …Customization v1 전체… } }
```

`name`, `data` 중 하나 이상. `200 CustomizationResponse`(version+1). 409 `VERSION_CONFLICT`.

### 4.5 `DELETE /api/v1/customizations/{customizationId}?version=3`

`204`. 409 `ACTIVE_CUSTOMIZATION` · `LAST_CUSTOMIZATION` · `VERSION_CONFLICT`.

### 4.6 `POST /api/v1/customizations/{customizationId}/clone` (Idempotency-Key 필수)

본문 선택 `{ "name": "복사본" }`. `201 CustomizationResponse` (version 1, active=false, 같은 decal 파일 참조).

### 4.7 `PUT /api/v1/vehicles/{vehicleAssetId}/active-customization`

```json
{ "customizationId": "b1e0…", "version": 3 }
```

`version` 은 그 preset 의 현재 version. `200 { "vehicleAssetId", "customizationId", "version", "updatedAt" }`.
차량·preset 소유권, 같은 차량의 preset 인지, template version 을 검사하고 transaction 으로 바꾼다.

### 4.8 cache artifact — `PUT /api/v1/customizations/{customizationId}/artifacts/{side}`

```json
{ "version": 3, "fileId": "…finalize 된 PNG 업로드…", "rawRgbaSha256": "…" }
```

클라이언트가 합성한 1024×512 PNG 를 cache 로 연결한다. 서버는 파일 소유권, CLEAN, 실제 PNG 포맷,
해상도 1024×512, 업로드 checksum, decode 한 raw RGBA SHA-256 이 `rawRgbaSha256` 과 같은지, preset
`version` 이 현재인지 확인한다. 정본은 JSON 이고 이 PNG 는 언제든 다시 만들 수 있는 cache 다.
`200 { "side", "rawRgbaSha256", "url" }`.

### 4.9 사용자 decal — `POST /api/v1/customization-decals`

```json
{ "fileId": "…finalize 된 PNG/JPEG 업로드…" }
```

서버가 원본을 내려받아 디코드하고 metadata 없는 RGBA PNG 로 다시 인코딩(긴 변 1024 초과 시 축소)한
**불변 derivative** 를 만든다. `201 { "fileId": "<derivative>", "width", "height", "rawRgbaSha256", "url", "urlExpiresAt" }`.
같은 원본으로 다시 부르면 같은 derivative(`200`). customization 의 `upload` 참조는 이 derivative `fileId` 만 받는다
(임시 업로드 원본 id 는 `FILE_NOT_OWNED`). WebP 는 브라우저에서 PNG 로 바꿔 올린다.

---

## 5. 차량 장착 (기존 API, 응답 확장)

`PUT /api/v1/me/worlds/{worldId}/active-vehicle` 와 `GET …/active-vehicle` 응답에 다음을 더한다.

```json
{ "worldId": "…", "vehicleAssetId": "3f0c…", "vehicleTemplate": { … }, "glbUrl": null, "thumbnailUrl": null,
  "appearanceKind": "PROCEDURAL",
  "activeCustomization": { …CustomizationResponse… } | null,
  "updatedAt": "…" }
```

GLB 차는 `appearanceKind: "GLB"`, `activeCustomization: null` 이고 동작은 전과 같다.

---

## 6. 사진 분석

### 6.1 `POST /api/v1/vehicle-images/analyze` (Idempotency-Key 필수)

```json
{ "fileId": "…finalize 된 JPG/PNG/WebP…", "vehicleAssetId": "3f0c…", "templateCode": "seoul-car", "templateVersion": 1 }
```

한 transaction 에서: finalize(CLEAN) 검사 → 파일 소유권 → 차량 소유권 → template 호환 → job `QUEUED` 생성
→ outbox `VEHICLE_IMAGE_JOB_QUEUED` 기록. `202 { "jobId", "status": "QUEUED", "attempt": 1 }`.
업로드 UI/파일 상태(`UPLOADED`)와 job 상태는 다르다. 사진 분석은 재화를 쓰지 않는다.

### 6.2 `GET /api/v1/vehicle-images/jobs/{jobId}`

```json
{
  "jobId": "…", "vehicleAssetId": "3f0c…", "status": "COMPLETED", "progressPercent": 100,
  "attempt": 1, "retryable": false,
  "error": null,
  "candidates": [
    { "candidateId": "dominant", "label": "대표색", "customization": { …Customization v1, source "image"… },
      "metrics": { "bodyLab": [42.1, 61.3, 35.0], "coverage": 0.31, "confidence": 0.86 } }
  ],
  "createdAt": "…", "updatedAt": "…"
}
```

실패 예: `"status": "FAILED", "retryable": false, "error": { "code": "IMAGE_QUALITY_TOO_LOW", "message": "사진이 너무 어두워요", "reason": "dark" }`.

### 6.3 `POST …/jobs/{jobId}/retry` → `202 { jobId, status: "QUEUED", attempt }`

FAILED+retryable 또는 TIMEOUT 만. attempt+1 (최대 3), lease 를 비운다. 그 외 `409 JOB_NOT_RETRYABLE`.

### 6.4 `POST …/jobs/{jobId}/cancel` → `200 { jobId, status: "CANCELLED" }`

QUEUED 는 바로 CANCELLED. 진행 중이면 `cancel_requested_at` 을 남기고 CANCELLED 로 바꾸며 lease 를 끊는다
(이후 worker 보고는 `JOB_LEASE_LOST`). 끝난 작업은 `422 INVALID_STATE_TRANSITION`.

### 6.5 상태 전이

```
QUEUED → ANALYZING → REMOVING_BACKGROUND → EXTRACTING_STYLE → GENERATING → COMPLETED
  활성 상태 어디서나 → FAILED | TIMEOUT | CANCELLED   (QUEUED 는 FAILED 없음)
FAILED(retryable) | TIMEOUT --retry--> QUEUED (attempt+1)
```

표는 `contract.v1.json analysisJob.transitions`. TIMEOUT: QUEUED 15분 초과, 또는 진행 중 lease 만료(120초).
실패·취소·timeout·재시도는 preset·장착·재화를 바꾸지 않는다. 결과는 사용자가 편집기에서 저장할 때만 preset 이 된다.

---

### 6.x 저장 위치 — 공통 생성 대기열 (8번 4단계, 2026-10-31)

API 모양 · 상태 이름 · worker 계약은 그대로다. 저장만 바뀌었다.

- 작업 행은 `generation_jobs` (job_type · profile = `PHOTO_STYLE_ANALYSIS`, output_kind = JSON). 대기열 · lease · heartbeat ·
  취소 · 시간 초과 · 관리자 검색(`/api/v1/admin/generation/jobs?profile=PHOTO_STYLE_ANALYSIS`) · 지표가 차량 생성과 같은 표다.
- 분석에만 있는 값은 `photo_analysis_jobs`, 결과 후보는 `photo_analysis_results`, 예전 모양 읽기는 `photo_analysis_jobs_view`.
- 상태 대응 (순서 같음): QUEUED=QUEUED · ANALYZING=PREPROCESSING · REMOVING_BACKGROUND=GENERATING · EXTRACTING_STYLE=STYLING ·
  GENERATING=OPTIMIZING · COMPLETED=SUCCEEDED · FAILED · TIMEOUT · CANCELLED. `attempt` = `user_retry_count + 1` (1~3).
- 예전 `vehicle_image_jobs` · `vehicle_image_job_results` 는 읽기 전용(트리거)으로 남는다. 마이그레이션이 모든 행을 같은 id 로 옮겼다 —
  진행 중이던 작업도 lease token 해시 · worker id · attempt 가 그대로라 worker 가 다음 heartbeat 부터 이어서 끝낸다.
- GPU worker(`/internal/v1/generation-jobs/claim`) 와 GPU 대기열 상한 · 회수(`GenerationJobRecovery`)는 사진 분석을 건드리지 않는다.
  사진 분석 회수는 지금처럼 `VehicleImageJobRecovery` (lease 만료 · 15분 대기 → TIMEOUT).
- 1인 1건 진행 중 제한은 종류마다다 (차량 생성과 사진 분석은 동시에 가능, 예전과 같음).

## 7. Worker 내부 API (`/internal/v1/vehicle-image-jobs`, `X-Worker-Id`·`X-Worker-Secret`)

GLB 생성(`/internal/v1/generation-jobs`)과 경로·테이블이 분리된다.

| 호출 | 요청 | 응답 |
|---|---|---|
| `POST /claim` | 없음 | `200` 아래 / `204` |
| `POST /{jobId}/heartbeat` | 헤더 `X-Lease-Token`, `{ "attempt": 1, "status": "EXTRACTING_STYLE", "progressPercent": 60 }` | `{ jobId, status, cancelRequested, leaseExpiresAt }` |
| `POST /{jobId}/complete` | 헤더 `X-Lease-Token`, `{ "attempt": 1, "candidates": [...], "analysis": {...} }` | `{ jobId, status: "COMPLETED" }` |
| `POST /{jobId}/fail` | 헤더 `X-Lease-Token`, `{ "attempt": 1, "errorCode", "errorMessage", "retryable", "reason" }` | `{ jobId, status, retryable }` |

claim 응답:

```json
{ "jobId": "…", "attempt": 1, "leaseToken": "<fencing token, 이번 한 번만 평문>", "leaseExpiresAt": "…",
  "vehicleAssetId": "3f0c…",
  "template": { "code": "seoul-car", "version": 1 },
  "source": { "downloadUrl": "…presigned GET…", "mimeType": "image/jpeg", "sizeBytes": 113342, "checksum": "…" },
  "limits": { "maxBytes": 10485760, "minSidePx": 256, "maxPixels": 40000000 } }
```

- claim 은 `FOR UPDATE SKIP LOCKED` 로 가장 오래된 QUEUED 를 집어 ANALYZING 으로 바꾸고 새 fencing token 과
  lease 를 발급한다 (DB 에는 SHA-256 만).
- heartbeat·complete·fail 은 token 해시·attempt·lease 미만료·활성 상태가 모두 맞아야 한다. 아니면 `409 JOB_LEASE_LOST`.
  heartbeat 상태는 전이표를 따라 앞으로만 간다.
- complete 는 후보 검증(각 후보가 Customization v1, `source: "image"`, 같은 vehicleAssetId·template, 최대 5개,
  stock 만 참조)과 결과 저장·COMPLETED 전환을 한 transaction 에서 한다.
- `fail.errorCode` 는 `contract.v1.json errorCodes` 중 `worker` 가 `user`·`infra` 인 코드만 받는다 (그 밖은 400).
  사용자 원인은 항상 `retryable=false` 로 저장하고, 인프라 원인은 attempt < 3 일 때만 retryable 이다.
  `reason` 은 짧은 자유 문자열(길면 서버가 자름)이며 화면 안내 분기에만 쓴다.
- worker 가 자기 처리 제한 시간(기본 60초)을 넘겨 `JOB_TIMEOUT` 을 보고하면 job 은 `FAILED` 가 아니라 `TIMEOUT` 이 된다.
- heartbeat 는 현재 상태 반복 또는 다음 한 단계만 허용하고, complete 는 `GENERATING` 에서만 받는다.
- `complete.analysis` 는 worker 가 정하는 진단 JSON(입력 크기·품질·전경·스타일 지표)이며 그대로 저장한다.
- 사용자가 취소하면 서버가 lease 를 바로 끊으므로 worker 는 다음 보고에서 `JOB_LEASE_LOST` 를 받고 멈춘다
  (heartbeat 의 `cancelRequested` 는 lease 가 살아 있는 동안의 예비 신호다).
- worker 는 lease 를 잃으면 아무것도 보고하지 않는다. 로그에 원본 이미지·mask·signed URL·secret·위치 metadata 를 남기지 않는다.

---

## 8. 저장·파일 수명

| 대상 | 정본/캐시 | 수명 |
|---|---|---|
| `vehicle_customizations.data_json` | 정본 | 차량이 내 것인 동안. 거래로 넘어가면 삭제 |
| 사용자 decal derivative (`CUSTOMIZATION_DECAL`) | 불변 자산 | 참조하는 preset 이 있는 동안 보존. 마지막 참조가 사라지고 7일 뒤 정리 |
| 임시 decal 업로드·분석 원본 사진 (`GENERATION_SOURCE`) | 원본 | 기존 7일 retention |
| 합성 PNG cache (`CUSTOMIZATION_PREVIEW`) | 재생성 가능 cache | preset 삭제 시 함께 삭제, 새 version cache 가 생기면 이전 것 정리 |
| 분석 결과 후보 | 기록 | job 과 같이. 원본 사진이 지워져도 남는다 |

원본 사진이 retention 으로 지워져도 preset JSON, decal derivative, texture 재생성, 주행 외형은 그대로다.

## 9. 거래소 이전

차량 거래 transaction 안에서: active customization 해제 → 그 차량의 preset·cache·decal 참조 삭제 →
구매자 소유 기본 preset 생성·active. 판매자의 decal 파일은 구매자에게 URL 로도 노출되지 않는다.
GLB·차량 자산 자체는 전과 같이 이전된다.
