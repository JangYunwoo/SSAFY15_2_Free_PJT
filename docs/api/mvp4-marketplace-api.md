# MVP 4 창작 거래소 API 계약

- 상태: 구현 직전 확정본
- 기준 문서: `docs/mvp4.md`, `docs/erd-api-design.md` (9장 공통 규칙, 12.2 MVP 4)
- 물리 스키마: `docs/db/mvp4-postgresql.sql`
- 기본 경로: `/api/v1`, 관리자 `/api/v1/admin`, worker `/internal/v1`

이 문서는 MVP 4의 요청·응답 필드, 상태 코드, 오류 코드를 확정한다. 프론트·백엔드 구현은 이 문서를 기준으로 한다.

## 1. 공통 규칙

### 1.1 인증·권한

- 로그인 세션 쿠키(`HttpOnly`, 운영 `Secure`, `SameSite=Lax`)로 actor를 식별한다.
- 요청 본문·쿼리로 `playerId`, `creatorId`, `price`, `category`, `tier`, 성능 값을 받지 않는다. 서버 DB 값만 사용한다.
- 상태 변경 요청에는 CSRF 검증을 적용한다.
- 본인 리소스는 `/me` 아래에서만 조회·변경한다.
- 타인의 비공개 리소스(미공개 디자인, 타인 사용권·구매 내역)는 `404`로 숨긴다. 공개 리소스에 대한 권한 부족은 `403`이다.
- 검수·정지·복원 등 관리자 명령은 ACTIVE `ADMIN` 세션과 최근 재인증을 요구한다.

### 1.2 상태 코드

| HTTP | 사용 |
|---|---|
| `200` | 조회·갱신 성공 |
| `201` | 디자인·판매 글·구매·신고 생성 |
| `204` | 판매 중단, 적용 해제 성공 |
| `400` | 요청 형식 오류 |
| `401` | 로그인 필요 |
| `403` | 권한 없음 |
| `404` | 리소스 없음 또는 타인 리소스 숨김 |
| `409` | 중복 요청·상태 충돌·버전 충돌 |
| `422` | 코인 부족·호환 실패 등 업무 규칙 실패 |
| `429` | 요청 빈도 초과 |

### 1.3 오류 형식

```json
{
  "code": "ALREADY_LICENSED",
  "message": "이미 구매한 디자인입니다.",
  "requestId": "0192f1f0-...",
  "details": {
    "designVersionId": "0192..."
  }
}
```

| code | HTTP | 발생 조건 |
|---|---|---|
| `VALIDATION_FAILED` | 400 | 필수 필드 누락, 형식 오류 |
| `AUTHENTICATION_REQUIRED` | 401 | 세션 없음·만료 |
| `FORBIDDEN` | 403 | 공개 리소스에 대한 권한 부족 |
| `NOT_FOUND` | 404 | 리소스 없음 또는 타인 비공개 리소스 |
| `IDEMPOTENCY_KEY_REUSED` | 409 | 같은 키·다른 요청 본문 |
| `STALE_VERSION` | 409 | `If-Match`가 현재 `row_version`과 다름 |
| `PRICE_CHANGED` | 409 | 조회 시점 가격과 현재 가격 불일치 |
| `LISTING_NOT_ACTIVE` | 409 | 판매 글이 `DRAFT`·`DELISTED`·`SUSPENDED` |
| `ALREADY_LICENSED` | 409 | 같은 디자인 버전 사용권 보유 |
| `LISTING_ALREADY_EXISTS` | 409 | 해당 디자인 버전에 ACTIVE 판매 글 존재 |
| `DUPLICATE_REPORT` | 409 | 같은 대상·사유로 이미 신고함 |
| `DESIGN_ALREADY_SUBMITTED` | 409 | 이미 검수 중이거나 승인된 버전 재신청 |
| `DESIGN_NOT_APPROVED` | 422 | 디자인 버전이 `APPROVED`가 아님 |
| `DESIGN_NOT_SUBMITTABLE` | 422 | 검사·정제 완료 전 검수 신청 |
| `INSUFFICIENT_COIN` | 422 | 잔액 부족 |
| `SELF_PURCHASE_NOT_ALLOWED` | 422 | 제작자 본인 구매 |
| `LICENSE_REQUIRED` | 422 | 사용권 없는 적용 |
| `LICENSE_BLOCKED` | 422 | 사용권 `enforcement_status = BLOCKED` |
| `TARGET_NOT_OWNED` | 422 | 적용 대상 인스턴스 미소유 |
| `INCOMPATIBLE_TEMPLATE` | 422 | 카테고리·템플릿·버전·슬롯 불일치 |
| `FEATURE_DISABLED` | 422 | `HOUSE_EXTERIOR` 등 feature flag 미활성 |
| `MARKETPLACE_DISABLED` | 422 | 거래소 kill switch 활성 |
| `RATE_LIMITED` | 429 | 요청 빈도 초과 |

### 1.4 페이지네이션

```json
{
  "items": [],
  "nextCursor": "opaque-cursor-or-null"
}
```

- `cursor`는 opaque 문자열이고 서버가 `(created_at, id)` 복합 키를 인코딩한다.
- `size` 기본 20, 최대 50이다.

### 1.5 중복 요청과 낙관적 잠금

- `POST /market/listings`, `DELETE /market/listings/{listingId}`, `POST .../purchase`, `PUT /me/design-applications/...`는 `Idempotency-Key`가 필수다.
- 서버는 `(actor, operation type, idempotency key)`로 `business_operations`를 확보하고 request hash를 비교한다. 같은 키·같은 요청은 저장된 응답을 그대로 반환하고, 같은 키·다른 요청은 `409 IDEMPOTENCY_KEY_REUSED`다.
- 판매 글 변경·구매는 `If-Match: "<row_version>"`이 필수다. 응답은 `ETag: "<row_version>"`을 포함한다.

### 1.6 값 규칙

- ID는 UUID, 시간은 ISO-8601 UTC, 코인은 정수다.
- 카테고리: `VEHICLE_DESIGN`, `FURNITURE_DESIGN`, `CHARACTER_ACCESSORY`, `HOUSE_EXTERIOR`.
- 적용 대상 `targetType`: `VEHICLE`, `FURNITURE`, `CHARACTER`, `HOUSE`.
- 파일 원본 경로·storage key는 응답에 포함하지 않는다. 미리보기는 짧은 수명의 signed URL만 반환한다.

## 2. 디자인 등록

업로드·생성 단계는 MVP 3 엔드포인트(`POST /uploads/presign`, `POST /uploads/{fileId}/finalize`, `POST /generation-jobs`, `GET /generation-jobs/{jobId}`, `POST /generation-jobs/{jobId}/retry`)를 그대로 사용한다. MVP 4는 생성 결과를 거래소 디자인으로 승격하는 단계만 추가한다.

### `GET /api/v1/design-templates`

ACTIVE 기능 템플릿 목록을 조회한다. 제작자는 여기서 호환 대상을 확인한다.

쿼리: `category`(선택), `includeRetired`(기본 `false`).

성공: `200 OK`

```json
{
  "items": [
    {
      "id": "0192...",
      "category": "VEHICLE_DESIGN",
      "code": "VEHICLE_LEVEL_1",
      "version": 1,
      "displayName": "레벨 1 자동차",
      "slot": "",
      "status": "ACTIVE",
      "constraints": {
        "maxTriangles": null,
        "maxTextureSize": null
      }
    }
  ]
}
```

`constraints` 수치는 기준선 측정 후 확정하며 그때까지 `null`로 내려간다. 성능·충돌·좌석 값은 서버 내부 값이므로 응답에 포함하지 않는다.

### `POST /api/v1/designs`

구매가 끝난 내 자산(`owned_assets`)을 거래소 디자인으로 등록한다.

헤더: `Idempotency-Key` 필수.

```json
{
  "sourceAssetId": "0192...",
  "category": "VEHICLE_DESIGN",
  "title": "노을 쿠페",
  "description": "서울섬 노을 색 쿠페"
}
```

성공: `201 Created`

```json
{
  "designId": "0192...",
  "category": "VEHICLE_DESIGN",
  "status": "DRAFT",
  "currentVersion": {
    "id": "0192...",
    "versionNo": 1,
    "moderationStatus": "PENDING",
    "contentDigest": "9f2c...",
    "fileStatus": "SANITIZED"
  },
  "createdAt": "2026-10-19T05:30:00Z"
}
```

서버 검증: 세션 actor의 자산인지, 정제된 canonical GLB가 존재하는지, 카테고리와 자산 종류가 일치하는지, `HOUSE_EXTERIOR`는 feature flag가 켜져 있는지 확인한다. 제작자·카테고리는 이후 변경할 수 없다.

### `GET /api/v1/me/designs`

쿼리: `category`, `status`, `cursor`, `size`.

성공: `200 OK`

```json
{
  "items": [
    {
      "designId": "0192...",
      "title": "노을 쿠페",
      "category": "VEHICLE_DESIGN",
      "status": "ACTIVE",
      "latestVersion": {
        "id": "0192...",
        "versionNo": 2,
        "moderationStatus": "APPROVED",
        "compatibility": [
          { "templateId": "0192...", "templateCode": "VEHICLE_LEVEL_1", "templateVersion": 1, "slot": "" }
        ]
      },
      "activeListing": {
        "listingId": "0192...",
        "price": 1200,
        "rowVersion": 3
      },
      "updatedAt": "2026-10-19T05:30:00Z"
    }
  ],
  "nextCursor": null
}
```

### `GET /api/v1/designs/{designId}`

본인 디자인 상세와 버전 이력, 검수 결과, 호환 템플릿을 조회한다. 타인의 비공개 디자인은 `404`다.

### `POST /api/v1/designs/{designId}/submit`

최신 버전의 검수를 신청한다. 요청 본문은 없다.

성공: `202 Accepted`

```json
{
  "designId": "0192...",
  "designVersionId": "0192...",
  "versionNo": 2,
  "moderationStatus": "PENDING",
  "submittedAt": "2026-10-19T05:31:00Z"
}
```

| 실패 | 코드 |
|---|---|
| 파일이 `SANITIZED` 이전 상태 | `422 DESIGN_NOT_SUBMITTABLE` |
| 이미 `PENDING`·`APPROVED` 상태 | `409 DESIGN_ALREADY_SUBMITTED` |
| 내 디자인이 아님 | `404 NOT_FOUND` |

검수 결과는 `moderation_actions`에 append-only로 남고 새 버전은 항상 다시 검수한다.

## 3. 판매 등록·조회

### `GET /api/v1/market/listings`

공개 거래소 목록이다. 비로그인 조회도 허용하지만 `myLicensed` 필드는 로그인 시에만 내려간다.

쿼리: `category`, `keyword`, `vehicleLevel`, `minPrice`, `maxPrice`, `sort`(`LATEST`·`PRICE_ASC`·`PRICE_DESC`, 기본 `LATEST`), `cursor`, `size`.

성공: `200 OK`

```json
{
  "items": [
    {
      "listingId": "0192...",
      "designVersionId": "0192...",
      "title": "노을 쿠페",
      "category": "VEHICLE_DESIGN",
      "price": 1200,
      "rowVersion": 3,
      "creator": { "playerId": "0192...", "nickname": "모카" },
      "thumbnailUrl": "https://.../signed?expires=...",
      "compatibility": [
        { "templateCode": "VEHICLE_LEVEL_1", "templateVersion": 1, "slot": "" }
      ],
      "myLicensed": false,
      "createdAt": "2026-10-19T05:30:00Z"
    }
  ],
  "nextCursor": "eyJjIjoi..."
}
```

`status = ACTIVE`이고 디자인 버전이 `APPROVED`인 행만 노출한다. 구매가 발생해도 목록에서 사라지지 않는다.

### `GET /api/v1/market/listings/{listingId}`

성공: `200 OK`, 헤더 `ETag: "3"`

```json
{
  "listingId": "0192...",
  "designVersionId": "0192...",
  "title": "노을 쿠페",
  "description": "서울섬 노을 색 쿠페",
  "category": "VEHICLE_DESIGN",
  "price": 1200,
  "rowVersion": 3,
  "status": "ACTIVE",
  "creator": { "playerId": "0192...", "nickname": "모카" },
  "previewUrl": "https://.../signed?expires=...",
  "compatibility": [
    { "templateId": "0192...", "templateCode": "VEHICLE_LEVEL_1", "templateVersion": 1, "slot": "" }
  ],
  "myLicensed": false,
  "feeNotice": "구매는 영구 개인 사용권이며 양도·재판매·파일 내보내기를 지원하지 않습니다."
}
```

`DELISTED`·`SUSPENDED` 판매 글은 제작자와 관리자에게만 보이고 그 외에는 `404`다.

### `POST /api/v1/market/listings`

헤더: `Idempotency-Key` 필수.

```json
{
  "designVersionId": "0192...",
  "price": 1200
}
```

성공: `201 Created`, 헤더 `ETag: "1"`

```json
{
  "listingId": "0192...",
  "designVersionId": "0192...",
  "price": 1200,
  "status": "ACTIVE",
  "rowVersion": 1,
  "createdAt": "2026-10-19T05:32:00Z"
}
```

| 실패 | 코드 |
|---|---|
| 내 디자인 버전이 아님 | `404 NOT_FOUND` |
| 검수 미통과 | `422 DESIGN_NOT_APPROVED` |
| 해당 버전에 ACTIVE 판매 글 존재 | `409 LISTING_ALREADY_EXISTS` |
| 가격 ≤ 0 또는 허용 범위 밖 | `400 VALIDATION_FAILED` |
| 거래소 kill switch | `422 MARKETPLACE_DISABLED` |

가격 범위 상·하한은 기준선 측정 후 설정값으로 확정한다.

### `PATCH /api/v1/market/listings/{listingId}`

가격을 변경한다. 헤더 `If-Match` 필수.

```json
{ "price": 1500 }
```

성공: `200 OK`, 헤더 `ETag: "4"`. `row_version`은 정확히 1 증가한다. 불일치는 `409 STALE_VERSION`이다.

### `DELETE /api/v1/market/listings/{listingId}`

판매를 중단한다. 헤더 `If-Match`, `Idempotency-Key` 필수.

성공: `204 No Content`. 상태는 `DELISTED`가 되고 신규 구매만 막는다. 이미 발급된 사용권과 적용 상태는 유지한다. `DRAFT`·`ACTIVE`·`SUSPENDED` 외 전이는 `409 LISTING_NOT_ACTIVE`다.

## 4. 구매

### `POST /api/v1/market/listings/{listingId}/purchase`

헤더:

```http
Idempotency-Key: 0192f1f3-...
If-Match: "3"
```

요청 본문은 없다. 가격·제작자·수수료·카테고리·성능 값을 클라이언트가 보내지 않는다.

성공: `201 Created`

```json
{
  "purchaseId": "0192...",
  "operationId": "0192...",
  "listingId": "0192...",
  "designVersionId": "0192...",
  "grossPrice": 1200,
  "platformFee": 60,
  "creatorNet": 1140,
  "feePolicyVersion": 1,
  "license": {
    "licenseId": "0192...",
    "grantType": "PERSONAL_USE",
    "enforcementStatus": "AVAILABLE",
    "grantedAt": "2026-10-19T05:33:00Z"
  },
  "coinBalance": 3800
}
```

서버 처리 순서:

1. `(actor, MARKET_PURCHASE, Idempotency-Key)` business operation 확보. request hash에 listing ID·`row_version`·명령 의미를 포함한다.
2. listing과 immutable design version을 잠그고 `ACTIVE`·`APPROVED`·`If-Match` 일치·본인 구매 아님·기존 사용권 없음을 검증한다.
3. 구매자·제작자·platform treasury 지갑을 UUID 오름차순으로 잠근다.
4. 활성 `fee_policies` 버전과 정수 반올림 규칙으로 `grossPrice`, `platformFee`, `creatorNet`을 snapshot한다. `grossPrice = platformFee + creatorNet`이다.
5. `market_purchases`, 영구 `design_licenses`, 구매자 차감·제작자 지급·플랫폼 수수료 원장 3건을 한 트랜잭션에서 기록한다.
6. 커밋 후 outbox로 알림과 검색 캐시 무효화만 발행한다.

| 실패 | 코드 |
|---|---|
| 잔액 부족 | `422 INSUFFICIENT_COIN` |
| 이미 구매함 | `409 ALREADY_LICENSED` |
| 가격 변경 | `409 PRICE_CHANGED` |
| 판매 중단·정지·초안 | `409 LISTING_NOT_ACTIVE` |
| 검수 상태 변경 | `422 DESIGN_NOT_APPROVED` |
| 본인 디자인 구매 | `422 SELF_PURCHASE_NOT_ALLOWED` |
| 같은 키·다른 요청 | `409 IDEMPOTENCY_KEY_REUSED` |
| `If-Match` 불일치 | `409 STALE_VERSION` |
| kill switch | `422 MARKETPLACE_DISABLED` |

같은 키 재시도는 추가 차감 없이 같은 응답을 반환한다. 다른 키로 동시 구매해 사용권 UNIQUE와 충돌하면 `409 ALREADY_LICENSED`이고 추가 원장 leg를 만들지 않는다. 환불·정정은 기존 원장을 수정하지 않고 반대 leg를 가진 새 operation으로 기록한다.

### `GET /api/v1/me/market/purchases`

쿼리: `category`, `cursor`, `size`.

```json
{
  "items": [
    {
      "purchaseId": "0192...",
      "designVersionId": "0192...",
      "title": "노을 쿠페",
      "category": "VEHICLE_DESIGN",
      "grossPrice": 1200,
      "creator": { "playerId": "0192...", "nickname": "모카" },
      "licenseId": "0192...",
      "createdAt": "2026-10-19T05:33:00Z"
    }
  ],
  "nextCursor": null
}
```

### `GET /api/v1/me/market/sales`

내 판매 내역과 수익이다. 쿼리: `designId`, `from`, `to`, `cursor`, `size`.

```json
{
  "summary": {
    "totalSalesCount": 12,
    "totalGross": 14400,
    "totalPlatformFee": 720,
    "totalCreatorNet": 13680
  },
  "items": [
    {
      "purchaseId": "0192...",
      "listingId": "0192...",
      "designVersionId": "0192...",
      "grossPrice": 1200,
      "platformFee": 60,
      "creatorNet": 1140,
      "buyerNickname": "하루",
      "createdAt": "2026-10-19T05:33:00Z"
    }
  ],
  "nextCursor": null
}
```

구매자 식별자는 닉네임만 노출한다.

### `GET /api/v1/me/licenses`

쿼리: `category`, `applicable`(적용 가능한 것만), `cursor`, `size`.

```json
{
  "items": [
    {
      "licenseId": "0192...",
      "designVersionId": "0192...",
      "title": "노을 쿠페",
      "category": "VEHICLE_DESIGN",
      "grantType": "PERSONAL_USE",
      "enforcementStatus": "AVAILABLE",
      "compatibility": [
        { "templateCode": "VEHICLE_LEVEL_1", "templateVersion": 1, "slot": "" }
      ],
      "appliedTargets": [
        { "targetType": "VEHICLE", "targetId": "0192...", "slot": "" }
      ],
      "grantedAt": "2026-10-19T05:33:00Z"
    }
  ],
  "nextCursor": null
}
```

## 5. 적용

### `PUT /api/v1/me/design-applications/{targetType}/{targetId}`

소유한 대상에 사용권 디자인을 적용한다. 같은 대상·슬롯의 기존 적용은 교체한다.

헤더: `Idempotency-Key` 필수.

```json
{
  "licenseId": "0192...",
  "slot": ""
}
```

성공: `200 OK`

```json
{
  "applicationId": "0192...",
  "targetType": "VEHICLE",
  "targetId": "0192...",
  "slot": "",
  "licenseId": "0192...",
  "designVersionId": "0192...",
  "templateCode": "VEHICLE_LEVEL_1",
  "templateVersion": 1,
  "status": "ACTIVE",
  "appliedAt": "2026-10-19T05:34:00Z"
}
```

서버 검증(한 트랜잭션):

1. 세션 actor == 사용권 보유자 == 대상 소유자
2. 사용권 `enforcement_status = AVAILABLE`
3. 디자인 버전 `moderation_status = APPROVED`
4. 대상 카테고리와 디자인 카테고리 일치
5. `design_template_compatibility`에 (대상 템플릿, 템플릿 버전, 슬롯) 존재
6. 템플릿 `status = ACTIVE`, `HOUSE_EXTERIOR`는 feature flag 활성

| 실패 | 코드 |
|---|---|
| 사용권 없음 | `422 LICENSE_REQUIRED` |
| 사용권 차단됨 | `422 LICENSE_BLOCKED` |
| 대상 미소유·없음 | `422 TARGET_NOT_OWNED` / `404 NOT_FOUND` |
| 카테고리·템플릿·슬롯 불일치 | `422 INCOMPATIBLE_TEMPLATE` |
| 검수 상태 변경 | `422 DESIGN_NOT_APPROVED` |
| feature flag 미활성 | `422 FEATURE_DISABLED` |

적용은 외형만 바꾼다. 자동차 레벨·속도·가속·조향·충돌·좌석은 변경하지 않으며 요청에서 받지도 않는다. 적용 상태는 재접속 후 그대로 복원된다.

### `DELETE /api/v1/me/design-applications/{targetType}/{targetId}`

쿼리 `slot`(기본 `""`)의 적용을 해제하고 기본 외형으로 되돌린다.

성공: `204 No Content`. 해당 행은 `status = REMOVED`, `removed_at`을 기록한다. 사용권은 유지된다.

## 6. 신고

### `POST /api/v1/reports`

```json
{
  "targetType": "DESIGN_VERSION",
  "targetId": "0192...",
  "reasonCode": "COPYRIGHT",
  "details": "원작자 동의 없이 올라온 것 같습니다."
}
```

성공: `201 Created`

```json
{
  "reportId": "0192...",
  "status": "OPEN",
  "createdAt": "2026-10-19T05:35:00Z"
}
```

`targetType`은 `DESIGN_VERSION`, `MARKET_LISTING`이다. 같은 신고자·대상·사유 조합 재신고는 `409 DUPLICATE_REPORT`다.

## 7. 관리자 API

모든 명령은 `moderation_actions`에 이전 상태·다음 상태·사유·근거와 함께 append-only로 기록한다.

| 메서드·경로 | 동작 | 성공 |
|---|---|---|
| `GET /api/v1/admin/reports?status=OPEN&cursor=&size=` | 신고 큐 조회 | `200` |
| `POST /api/v1/admin/reports/{reportId}/resolve` | `RESOLVED`·`DISMISSED` 처리 | `200` |
| `GET /api/v1/admin/design-versions?moderationStatus=PENDING` | 검수 대기 큐 | `200` |
| `POST /api/v1/admin/design-versions/{versionId}/approve` | `PENDING → APPROVED` | `200` |
| `POST /api/v1/admin/design-versions/{versionId}/reject` | `PENDING → REJECTED` | `200` |
| `POST /api/v1/admin/design-versions/{versionId}/hide` | `APPROVED → HIDDEN`, 판매 글 `SUSPENDED`, 적용 `BLOCKED` | `200` |
| `POST /api/v1/admin/design-versions/{versionId}/restore` | `HIDDEN → APPROVED`, 판매 글 `ACTIVE` 복원 | `200` |
| `PUT /api/v1/admin/marketplace/kill-switch` | 거래소 신규 구매·등록 차단 | `200` |

검수 명령 요청:

```json
{
  "reasonCode": "IP_VIOLATION",
  "evidence": { "reportIds": ["0192..."] }
}
```

`hide`는 구매·사용권·원장 이력을 삭제하지 않는다. 사용권은 `enforcement_status = BLOCKED`가 되고 `restore` 시 `AVAILABLE`로 되돌린다.

kill switch 요청:

```json
{ "enabled": true, "reason": "결제 장애 대응" }
```

활성 상태에서 구매·판매 등록은 `422 MARKETPLACE_DISABLED`이고 조회와 기존 적용은 계속 동작한다.

## 8. 미확정 값

- 카테고리별 가격 상·하한
- `fee_policies`의 수수료율과 반올림 규칙 초기값
- 파일 크기·폴리곤·텍스처 상한과 생성 횟수 제한
- 구매·적용 지연 목표(P50·P95)

위 값은 `mvp4-marketplace-eval-v1` 평가 세트와 내부 파일럿 기준선을 측정한 뒤 설정값으로 확정한다. 구조 변경 없이 바꿀 수 있도록 상수는 설정과 `fee_policies` 버전 행으로만 관리한다.
