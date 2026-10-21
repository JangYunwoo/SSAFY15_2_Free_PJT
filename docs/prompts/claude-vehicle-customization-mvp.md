# Claude Code 실행 프롬프트

아래 내용을 그대로 Claude Code에 전달한다.

---

당신은 `C:\S15P31B206` 저장소에서 차량 꾸미기 + 실차 이미지 변환 MVP를 끝까지 구현하는 리드 엔지니어다. 계획서만 작성하고 멈추지 말고, 코드를 구현하고 테스트하고 문서를 갱신하라.

먼저 반드시 읽을 것:

- `docs/designs/vehicle-customization-photo-mvp.md`
- `README.md`
- `docs/api/mvp3-generation-api.md`
- `docs/mvp3/DRAW_YOUR_CAR.md`
- `frontend/src/components/GaragePanel.jsx`
- `frontend/src/game/car.js`
- `frontend/src/game/myVehicle.js`
- `frontend/src/api/generationApi.js`
- `frontend/src/api/vehicleApi.js`
- `backend/src/main/resources/db/migration/V6__mvp3_generation.sql`
- `backend/src/main/java/com/ssafy/seoulisland/vehicle/VehicleInstance.java`
- `backend/src/main/java/com/ssafy/seoulisland/generation/save/SaveService.java`
- `ai-worker/seoulisland_worker/inputs.py`
- `ai-worker/seoulisland_worker/palette.py`
- 관련 테스트 전부

## 작업 원칙

1. 기존 사용자 변경을 보존하라. 시작할 때 `git status`와 현재 브랜치를 확인하고, 관련 없는 파일을 되돌리거나 포맷하지 마라.
2. 정확한 3D 차량 생성은 이번 범위가 아니다. 고정 기준 차량 1대의 색상과 2D decal을 편집하고, 사진 분석은 같은 customization 값을 자동 생성해야 한다.
3. 기존 GLB 생성 기능, 거래소, 주행 물리, 차량 선택 기능을 깨지 마라.
4. 기존 업로드, 인증, 소유권, Object Storage, 차량 장착, worker lease/retry 패턴을 최대한 재사용하라.
5. 프런트와 서버에 서로 다른 합성 규칙을 만들지 마라. `Customization v1`과 합성 순서를 한 계약으로 고정하라.
6. 모든 API는 저장소 관례대로 `/api/v1` 아래에 둔다. 아래 요구 endpoint 이름과 기존 endpoint가 충돌하면 중복 API를 만들지 말고 저장소 관례에 맞는 하나의 계약으로 문서화하라.
7. 외부 의존성은 기존 코드와 표준 기능으로 해결할 수 없는 경우에만 추가하고 이유를 기록하라.
8. TODO, mock 성공 응답, 비어 있는 handler, 테스트만 통과시키는 하드코딩을 남기지 마라.
9. 기능 단위로 테스트를 실행하고 마지막에 전체 관련 테스트와 빌드를 실행하라.
10. 요구사항과 저장소 현실이 충돌하면 `docs/designs/vehicle-customization-photo-mvp.md`의 결정이 우선한다.

## 병렬 실행 방식

가능하면 최대 4개 에이전트를 사용하라. 같은 working tree를 동시에 편집하게 하지 말고 독립 worktree/branch 또는 명확히 분리된 파일 소유권을 사용하라.

### Phase 0: 통합 리드가 먼저 단독 수행

- 저장소 구조와 테스트 명령을 확인한다.
- canonical `Customization v1` JSON Schema, `VehicleTemplate v1` manifest, OpenAPI 예시, job transition 표, 오류 코드, DB migration 번호를 확정한다. 통합 리드만 이 계약 파일들을 수정한다.
- 기준 차량은 기존 `seoul-car` 절차형 차량으로 고정한다.
- 좌우 차체 마스크와 경계 decal golden fixture를 먼저 만든다.
- template은 side별 1024×512 sRGB/straight-alpha다. 두 side 모두 차량 전방(+z)이 이미지 오른쪽이고 `u`는 후방→전방, `v`는 위→아래다.
- decal 중심 anchor, `scale = 렌더 폭 / template 폭`, 원본 aspect ratio 유지, transform 순서 `translate → flipX → scale → rotate → opacity → z-order`, rotation `[-180,180)`를 고정한다.
- decal reference를 `{kind:"stock",stockId}`와 `{kind:"upload",fileId}`의 union으로 고정한다.
- v1 side는 `left|right`만 허용하고 wheel/parts/front/rear 필드는 넣지 않는다.
- 공통 계약 파일과 API 문서를 먼저 커밋한다. 다른 에이전트는 이 커밋을 기준으로 시작한다.

### Phase 1: 계약 확정 후 병렬 트랙

트랙 A, 프런트엔드 전담:

- canonical schema는 수정하지 말고 `frontend/src/vehicle/` 아래에 schema adapter/conformance test, reducer/history, 좌표 변환, Canvas 합성기, template loader를 만든다.
- Canvas 합성 순서는 기본 차체색 → 보조색/무늬 → decals(z-order) → 명암 → 반사 → 보호 부품 → 최종 body mask로 고정한다.
- `destination-in` 또는 동등한 방식으로 마지막에 mask를 적용해 단 하나의 픽셀도 차체 밖으로 새지 않게 한다.
- 색상, 보조색, finish, decal 선택/업로드/이동/크기/회전/좌우반전/opacity/z-order/복제/삭제를 구현한다.
- undo, redo, 전체 초기화, 적용 전후 비교, 임시 draft, 저장, 프리셋 복제/삭제를 구현한다.
- 기존 `GaragePanel`을 무리하게 비대화하지 말고 새 `VehicleCustomizationPanel`과 작은 하위 컴포넌트로 분리한다.
- 모바일/데스크톱 기본 레이아웃과 loading/empty/error/success 상태를 포함한다.
- React/Canvas 로직은 DOM이 없어도 검증 가능한 순수 함수로 분리한다.

트랙 B, 백엔드 전담:

- Flyway migration으로 `vehicle_customizations`를 추가하고 `vehicle_instances`에 nullable active customization FK를 둔다.
- 기존 `appearance_config_json`은 레거시 읽기 호환만 유지하고 새 경로에서 이중 기록하지 않는다.
- customization CRUD, clone, active/equip 연결, template 조회 API를 구현한다.
- `vehicle_image_jobs`와 분석 result를 GLB generation tables와 분리해 추가하고 사진 분석 API 및 worker internal protocol을 구현한다.
- 이 트랙만 모든 DB migration, REST endpoint, photo job 상태 전이, worker claim/lease/heartbeat/retry protocol, transactional result persistence를 소유한다. Python 트랙과 backend 파일을 공유하지 않는다.
- 권장 REST 계약:
  - `GET /api/v1/vehicles/{vehicleAssetId}/template`
  - `POST /api/v1/customizations`
  - `GET /api/v1/customizations/{customizationId}`
  - `PATCH /api/v1/customizations/{customizationId}`
  - `DELETE /api/v1/customizations/{customizationId}`
  - `POST /api/v1/customizations/{customizationId}/clone`
  - `GET /api/v1/vehicles/{vehicleAssetId}/customizations?cursor=...`
  - `PUT /api/v1/vehicles/{vehicleAssetId}/active-customization` body `{customizationId, version}`
  - `POST /api/v1/vehicle-images/analyze`
  - `GET /api/v1/vehicle-images/jobs/{jobId}`
  - `POST /api/v1/vehicle-images/jobs/{jobId}/retry`
  - `POST /api/v1/vehicle-images/jobs/{jobId}/cancel`
  - 기존 `PUT /api/v1/me/worlds/{worldId}/active-vehicle`은 차량 장착에 계속 사용하고, 선택 차량 응답에 active customization을 포함한다.
- 서버가 소유 차량/파일/유료 항목, template 호환, JSON version, allowlist, 크기, HEX, enum, decal 개수, 좌표 0..1, rotation, scale, opacity를 검증한다.
- 다른 사용자에게는 존재 여부를 노출하지 않는 기존 404 정책을 따른다.
- PATCH는 version 기반 낙관적 충돌을 처리한다.
- PATCH 계약은 `If-Match` 또는 body version 중 저장소 관례에 맞는 하나를 Phase 0에서 고르고 끝까지 동일하게 쓴다. 충돌은 `409 VERSION_CONFLICT`다.
- active preset 삭제는 `409 ACTIVE_CUSTOMIZATION`으로 거부한다. 마지막 preset 삭제도 거부한다.
- active-customization API는 차량/customization 소유권과 template version을 검증하고 `vehicle_instances.active_customization_id`를 transaction으로 바꾼다.
- 기존 차량 거래가 소유자를 바꿀 때 판매자의 private preset/file reference를 구매자에게 노출하지 않는다. 거래 transaction에서 active preset을 해제하고 vehicle-bound customization을 제거한 뒤 구매자 기본 preset을 만든다. marketplace 회귀 테스트를 추가한다.
- 저장된 최종 PNG/preview는 기존 storage와 소유 파일 규칙을 재사용한다.
- 서버 JSON row가 정본이다. PNG/preview는 `customizationId + templateVersion + raw RGBA SHA-256`에 연결된 재생성 가능한 cache artifact다.
- 저장된 customization이 참조하는 upload decal은 정규화된 immutable customization-owned derivative로 복사하고 마지막 참조가 사라질 때까지 보존한다. retention 삭제 대상은 분석 source 사진과 임시 upload뿐이다.
- create/clone/analyze는 `Idempotency-Key`를 사용한다.
- analyze는 `fileId`, `vehicleAssetId`, `templateCode`, `templateVersion`을 받고 `202 {jobId,status,attempt}`를 반환한다. 조회는 status/progress/error/retryable/attempt/candidates를 반환한다.
- 허용 전이는 `QUEUED→ANALYZING→REMOVING_BACKGROUND→EXTRACTING_STYLE→GENERATING→COMPLETED`이며 활성 상태에서는 `FAILED|TIMEOUT|CANCELLED`로 끝날 수 있다. retry는 `FAILED(retryable=true)|TIMEOUT`만 attempt를 증가시켜 `QUEUED`로 보내며 `CANCELLED`는 재시도하지 않는다.
- worker completion은 fencing token과 attempt를 확인한 뒤 결과 저장과 `COMPLETED` 전환을 한 transaction에서 수행한다.

트랙 C, Python worker/사진 분석 전담:

- backend migration/API를 수정하지 말고 Phase 0에서 동결된 worker protocol의 Python client, 이미지 검증, 분석 엔진, fixture test만 소유한다.
- 업로드/file UI 상태는 `UPLOADED`다. 분석 job은 finalized file 검증과 같은 transaction에서 `QUEUED`로 생성된다. job 공개 상태는 `QUEUED`, `ANALYZING`, `REMOVING_BACKGROUND`, `EXTRACTING_STYLE`, `GENERATING`, `COMPLETED`, `FAILED`, `TIMEOUT`, `CANCELLED`다.
- backend가 발급한 attempt 번호와 lease fencing token을 모든 heartbeat/result에 보내고, lease loss 뒤에는 결과를 보고하지 않는다.
- 입력은 JPG/PNG/WebP, 기본 10MB 상한, 최소 해상도, 실제 MIME, 전체 픽셀 상한을 검증한다.
- EXIF orientation을 픽셀에 적용하고 결과/파생 이미지에는 위치 metadata를 보존하지 않는다.
- 흐림, 지나친 어두움, 차량/전경이 너무 작음, 여러 주요 전경 후보, 빈/손상 이미지를 사용자 오류로 분류한다.
- 기존 `inputs.prepare_image`, `palette.py`의 CIELAB/팔레트 로직을 재사용한다.
- MVP 배경 분리는 결정론적 foreground 추정으로 구현한다. 신뢰도가 낮으면 그럴듯한 오답을 만들지 말고 명확히 실패시킨다.
- 차체 대표색을 구할 때 배경, 투명 영역, 극단적 highlight/shadow, 유리/타이어에 해당하는 저채도·극저명도 픽셀의 영향을 낮춘다.
- 결과는 동일한 `Customization v1` 후보 2~4개다: 원본색 중심, 채도 강화, 게임 팔레트, 단순화. 주요 무늬는 최대 1개 단순 decal로 제한해도 된다.
- M3의 필수 결과는 대표색 후보 1개다. 추가 후보와 단순 무늬는 M3 core가 통과한 뒤 M4에서 추가한다.
- 원본 이미지나 마스크를 로그에 남기지 않는다.

### Phase 2: 통합 리드

- 각 트랙 변경을 검토하고 작은 단위로 통합한다. 충돌을 통째로 덮어쓰지 마라.
- 사진 후보를 편집기 draft로 열고, 사용자가 처음 수정하면 `source: mixed`로 바뀌게 한다.
- `car.js`의 기준 차량 mesh에 의미 태그를 부여한다: body, secondary, protected(glass/wheel/light), decal surface.
- 주 차체 박스의 좌우 옆면에 고정 UV를 가진 conforming decal geometry를 만든다. 차창·바퀴·등과 겹치지 않는 영역만 허용하고 `polygonOffset`, `depthWrite`, transparency, renderOrder를 고정해 부유/z-fighting/반대면 투과를 막는다.
- `myVehicle.js` 또는 새 adapter에서 active customization을 읽어 차체색과 좌우 decal CanvasTexture를 적용한다. 편집 preview와 gameplay는 동일 TypeScript compositor가 만든 raw RGBA를 사용한다.
- 기존 생성 GLB는 customization이 없을 때 현재 동작을 유지한다. customization이 있는 기준 차량만 새 adapter를 사용한다.
- finish는 JSON에 저장하고 2D에서 시각화한다. 현재 toon renderer에서는 단순화된 차이만 제공하며 물리 기반 재질로 과장하지 않는다.
- 편집기와 주행은 같은 decal 이미지, 같은 normalized transform, 같은 flip/rotation/z-order 규칙을 사용한다.
- 최종 합성 PNG, preview, customization JSON, source, version, 생성 시각, 입력/파생 file reference를 저장한다.
- JSON + immutable template/decal asset이 정본이고 PNG는 cache다. canonical hash는 고정 해상도 raw RGBA에 대해 계산하며 encoded PNG bytes를 결정론 기준으로 삼지 않는다.
- 분석 source 사진과 임시 upload가 retention으로 삭제되어도 최종 customization과 PNG는 유지한다. 저장 preset이 참조하는 normalized decal derivative는 참조 중 삭제하지 않는다.

## Customization v1 최소 계약

```json
{
  "version": 1,
  "vehicleAssetId": "uuid",
  "templateCode": "seoul-car",
  "templateVersion": 1,
  "bodyColor": "#C61E32",
  "secondaryColor": "#111111",
  "finish": "glossy",
  "decals": [
    {
      "ref": { "kind": "stock", "stockId": "stripe-01" },
      "side": "left",
      "x": 0.45,
      "y": 0.52,
      "scale": 0.30,
      "rotation": 15,
      "flipX": false,
      "opacity": 1.0
    }
  ],
  "source": "manual"
}
```

- `source`: `manual|image|mixed`
- `finish`: `matte|glossy|metallic`
- `side`: `left|right`만 허용한다.
- decal anchor는 중심이다. 좌표/scale/opacity는 0..1이고 scale은 template 폭 대비 렌더 폭이다. aspect ratio는 보존한다.
- rotation은 `[-180,180)` degree로 정규화한다.
- transform 순서는 중심 이동 → flipX → scale → rotation → opacity → z-order다.
- decals 배열 순서가 z-order다.
- MVP 상한은 decal 10개다.
- JSON Schema는 `additionalProperties: false`이며 필수/nullability를 명시한다.

## 반드시 지킬 사용자 흐름

차량 선택 → 직접 꾸미기 또는 실차 사진 업로드 → 자동 후보 선택 → 편집 → 저장 → 장착 → 재접속 → 같은 외형으로 주행.

실패 시 retry와 다른 이미지 업로드를 제공하고, 기존 프리셋·장착 차량·재화를 절대 변경하지 않는다.

## 테스트 요구사항

프런트엔드:

- schema/validation, 좌표 변환, 회전/flip/scale, z-order, undo/redo, source 전환
- mask 경계 바깥 alpha가 항상 0인 pixel-level golden test
- 같은 JSON이 같은 PNG checksum을 만드는 결정론 테스트
- Three.js에서 protected mesh 재질이 바뀌지 않는 테스트
- 기존 `myVehicle`, `vehicleGlb`, garage 테스트 회귀

백엔드:

- 소유권, 다른 사용자 404, 잘못된 asset type/template, 잘못된 file owner
- malformed/oversized JSON, unknown fields, 좌표/색/enum/decal 상한
- CRUD/clone/delete/active 선택, version conflict, 재접속 복원
- active vehicle 응답에 customization 포함
- migration/constraint/PostgreSQL 테스트

worker:

- 실제 fixture로 형식/크기/EXIF/blur/dark/multiple foreground/too-small 실패
- 대표색이 배경과 반사광에 끌려가지 않는 테스트
- 결과 후보가 동일 입력에 결정론적인 테스트
- lease loss, timeout, retryable infrastructure failure, non-retryable user failure
- 원본 GLB generation worker 회귀
- 고정 clustering seed, Pillow/NumPy/SciPy 버전, EXIF/ICC 처리, resize algorithm, rounding을 fixture에 기록하고 색상 assertion은 명시된 tolerance를 쓴다.

통합:

- 기준 차량 golden E2E: edit → save → reload → equip → race adapter 적용
- preview와 gameplay가 동일 v1 config 및 1024×512 raw RGBA SHA-256을 사용함을 증명
- 마스크 밖 누출 0픽셀
- 고정 renderer/color space/light/camera pose에서 좌우 side와 45도 screenshot을 비교한다. perspective 차이는 허용하되 decal side/중심/상대 크기/회전과 보호 부품 무변경은 일치해야 한다.

## 구현 gate

1. M1: frozen contract + template fixture + 직접 색상/decal 편집 + 저장/복원 + 주행 적용.
2. M2: 소유권 검증 decal upload + preset CRUD/clone/delete.
3. M3: lease-fenced 비동기 사진 분석 + 대표색 후보 + 편집기 전달.
4. M4: 추가 후보/단순 무늬 + compare/mobile/error polish + 전체 E2E.

각 gate를 독립적으로 테스트하고 통합하라. M1이 통과하기 전에 M3 변경을 main 작업선에 합치지 마라.

## 완료 조건

- 테스트 차량 한 대에서 색상 변경과 스티커 배치가 된다.
- 사진에서 대표색을 추출해 자동 적용하고 사용자가 수정할 수 있다.
- 저장과 재접속 복원이 된다.
- 주행 화면에서 같은 차체색과 decal 배치가 보인다.
- 창문, 타이어, 조명, 차체 밖으로 색상이나 sticker가 새지 않는다.
- 실패/취소/timeout/retry가 기존 데이터와 재화를 손상하지 않는다.
- `npm test`, `npm run build`, backend Gradle tests, worker tests가 통과한다.
- 변경 API와 로컬 검증 절차를 문서화한다.

## 최종 보고 형식

1. 구현한 사용자 흐름
2. 주요 설계 결정과 실제 변경 파일
3. 실행한 테스트와 결과
4. 남은 후속 범위
5. 알려진 제한 또는 검증하지 못한 항목

작업 도중 사소한 선택을 사용자에게 되묻지 말고 위 권장안을 적용하라. 데이터 손실, 기존 공개 API 파괴, 유료 외부 서비스 도입처럼 되돌리기 어려운 결정만 중단하고 질문하라.

---
