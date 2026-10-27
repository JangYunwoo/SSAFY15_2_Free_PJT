# 주민 외형 생성 시스템 설계

상태: 구현 전 설계 확정안
작성일: 2026-10-27
대상: 압구정 성형외과, 홍대 미용실, 성수동 편집샵, 내 집 옷장
목표: 사용자가 직접 그리거나 이미지를 올리면 현재 서울섬 캐릭터 화풍에 맞는 주민 외형으로 자연스럽게 변환하고, 미리보기·저장·장착·멀티플레이 복원까지 일관되게 제공한다.

## 1. 결론

주민 전체를 임의의 AI 3D 모델로 교체하지 않는다. 현재 주민은 `frontend/src/game/character.js`가 만드는 절차형 캐릭터이며, 걷기·앉기·미니게임·소품 부착이 기존 관절 구조에 의존한다. 임의 GLB를 통째로 받으면 스켈레톤, 비율, 충돌, 애니메이션, 모바일 성능이 모두 깨질 수 있다.

대신 입력 이미지를 다음 두 종류의 안전한 결과로 변환한다.

1. **스타일 문서**: 피부·털·머리색, 얼굴 부위, 의상 바탕색, 무늬, 헤어 실루엣 등 현재 렌더러가 이해하는 정규화된 JSON.
2. **슬롯 자산**: 상의 텍스처, 얼굴 데칼, 털 무늬, 헤어 또는 액세서리 메시처럼 정해진 부착점과 크기 계약을 통과한 자산.

이 구조에서는 AI가 실패해도 기존 캐릭터가 깨지지 않는다. 스타일 문서만 성공하면 기존 부품 조합으로 즉시 결과를 보여 주고, 생성 메시까지 품질 검사를 통과하면 더 풍부한 3D 결과로 승격한다.

## 2. 현재 코드에서 재사용할 기반

- `frontend/src/game/character.js`
  - 사람·동물 주민, 얼굴 부위, 7종 헤어 계열, 의상·모자·안경·등 액세서리 렌더링.
  - `look.print`를 이용한 직접 그린 상의 앞판 텍스처 표시가 이미 있다.
- `frontend/src/components/DrawingStudio.jsx`, `CreatorStudio.jsx`
  - 그림판, 보관함, 생성 상태 폴링, 미리보기 UI의 뼈대가 있다.
  - 현재 일반 `design-jobs` 경로는 연결 자리이며 차량 이외 주민 자산 생성은 완성되지 않았다.
- `backend/.../mvp/CustomizationService.java`
  - `base_look`, `equipped`, 인벤토리, 얼굴·헤어 슬롯, 코디 저장과 revision 관리가 있다.
- `design_templates`, `design_versions`, `design_targets`, `design_applications`
  - 주민 작품의 버전, 검수, 사용권, 적용 대상 모델을 재사용할 수 있다.
- 차량 이미지/3D 파이프라인
  - 업로드 검증, EXIF 제거, 비동기 job, lease, retry, worker 보고, GLB 검사, fallback, 보관 정책을 주민 파이프라인의 운영 패턴으로 재사용한다.

### 반드시 정리할 중복

현재 `DrawingStudio`와 `CreatorStudio`가 비슷한 그림 흐름을 따로 갖고 있다. 구현 시 새 작업실을 세 번째로 만들지 말고 `AppearanceStudio`라는 공통 흐름으로 통합한다. 차량 전용 편집기는 그대로 두되 주민의 상의·헤어·얼굴·털 무늬는 같은 업로드/작업/보관 상태 머신을 사용한다.

## 3. 사용자 경험

### 3.1 진입 위치

- 압구정 성형외과: `사진·그림으로 얼굴 만들기`
- 홍대 미용실: `사진·그림으로 헤어 만들기`
- 성수동 편집샵: `직접 그린 옷`, `사진에서 옷 만들기`
- 내 집 옷장: 생성은 하지 않고 보유 결과 미리보기·장착·해제·코디 저장만 한다.

### 3.2 공통 6단계

1. **대상 선택**: 얼굴, 헤어, 상의, 하의, 모자·소품, 동물 털 무늬.
2. **입력 선택**: 직접 그리기 또는 PNG/JPEG/WebP 업로드.
3. **입력 정리**: 자르기, 회전, 배경 제거 확인, 앞/뒤 또는 얼굴 영역 맞추기.
4. **자동 변환**: `분석 중 → 스타일 맞추는 중 → 3D 확인 중`으로 단순화해 표시.
5. **결과 편집**: 원본과 결과 비교, 색·강도·위치·크기 수정, 후보 3개 선택.
6. **미리 입기 후 확정**: 정면·측면·걷기 애니메이션으로 확인하고 저장 또는 취소.

원본 업로드만으로 바로 장착하지 않는다. 모든 결과는 사용자가 미리보기에서 확정해야 한다. 낮은 신뢰도는 조용히 임의 확정하지 않고, 수정 가능한 기본 결과와 이유를 보여 준다.

### 3.3 자연스럽게 보이게 하는 원칙

- 실사 사진을 주민 얼굴에 그대로 붙이지 않는다. 색, 형태, 선 굵기, 명암 단계를 서울섬의 둥근 toon 스타일로 제한한다.
- 피부·털·의상은 3~5색 팔레트로 단순화한다.
- 얼굴의 좌우 비대칭은 약하게 보존하되 눈·입 배치는 안전 범위 안으로 정렬한다.
- 검은 윤곽은 화면 해상도에 따라 번지지 않도록 SDF 또는 고정 해상도 알파 텍스처로 만든다.
- 사진의 글자와 로고는 자동 복원하지 않는다. 사용자가 직접 그린 글자는 허용하되 검수 대상이다.
- 정지 정면만 보지 않고 45도, 측면, 걷기, 앉기에서 몸을 뚫거나 떠 보이지 않는지 확인한다.

## 4. 슬롯별 변환 방식

### 4.1 얼굴

얼굴 전체 메시를 생성하지 않는다. 얼굴 입력은 다음 결과로 분리한다.

```json
{
  "kind": "face-style",
  "version": 1,
  "skin": "#F2C29B",
  "eyes": { "preset": "lash", "scale": 1.04, "spacing": 0.98, "tilt": -3, "color": "#2B1D14" },
  "brows": { "preset": "soft", "height": 0.51, "tilt": 2, "color": "#5A3824" },
  "nose": { "preset": "button", "scale": 0.94 },
  "mouth": { "preset": "smile", "width": 1.02, "color": "#C96B72" },
  "cheek": { "preset": "blush", "opacity": 0.42 }
}
```

- 1차 구현은 기존 눈·코·입 프리셋 중 가장 가까운 조합과 제한된 연속 파라미터를 추천한다.
- 2차 구현은 눈·입의 작은 RGBA 데칼을 생성할 수 있다. 데칼은 얼굴 UV 계약과 안전 박스를 통과해야 한다.
- 사진 속 사람의 신원을 재현한다고 약속하지 않는다. 결과는 `닮은 분위기의 서울섬 스타일`이다.
- 동물형은 사람 얼굴 분석을 적용하지 않고 종별 눈·코·입 프리셋과 털색에 매핑한다.

### 4.2 헤어

헤어는 두 단계로 나눈다.

- **빠른 결과**: 실루엣·길이·가르마·묶음 여부·곱슬 정도·대표색을 분석해 기존 헤어 중 가까운 모양을 추천한다.
- **고급 결과**: 머리 부착 메시를 생성하고 `HEAD` attachment 계약에 맞춰 정규화한다.

고급 헤어 메시 계약:

- 로컬 원점: 머리 관절 중심.
- 축: Y up, +Z front.
- 사람 전용. 동물형은 헤어 대신 털색·귀 주변 장식으로 보낸다.
- 최대 외곽: 표준 머리 bounds의 좌우 1.35배, 위 1.25배, 뒤 1.45배.
- 얼굴 안전 영역 침범 금지, 목 아래 과도한 침범 금지.
- 최대 12k triangles, material 2개, 1024 텍스처 1장, 투명 재질 1개 이하.
- 머리와 함께 움직이는 단일 rigid attachment가 기본이다. 긴 머리 물리는 후속 범위다.

검사 실패 시 기존 헤어 추천 결과로 자동 fallback하고, 사용자는 생성 비용 없이 다시 시도한다.

### 4.3 상의·하의

의상은 임의 스킨드 메시 생성보다 템플릿 기반이 우선이다.

- 실루엣: `tee`, `hoodie`, `jacket`, `overalls`, `dress`, `racesuit`, 후속 `skirt`, `shorts` 중 선택.
- 표면: 앞·뒤·소매 아틀라스에 색과 무늬를 합성한다.
- 사진은 옷 영역을 분리한 뒤 주색, 보조색, 무늬 반복, 로고/문자 존재 여부를 분석한다.
- 사용자가 그린 그림은 앞판에 그대로 쓰되 몸통 마스크 밖은 잘라낸다.
- 좌우 소매 반복은 사용자가 `양쪽에 반복`을 켠 경우에만 한다.

1차는 상의 앞판+바탕색을 완성하고, 2차에 뒤판·소매·하의를 추가한다. 이는 현재 `look.print` 경로를 가장 빨리 서버 정본과 멀티플레이까지 연결하는 순서다.

### 4.4 동물 털 무늬

동물형에는 실사 털 사진을 직접 투영하지 않는다.

- 대표 털색 1~3개
- 귀/얼굴/배/팔다리 영역 마스크
- 점, 줄, 양말, 얼굴 반점 등 제한된 procedural pattern
- 무늬 강도와 대칭 여부

를 `fur-style-v1`로 만든다. 종별 body mask를 사용해 얼굴과 배의 의미 영역이 어긋나지 않게 한다.

### 4.5 모자·안경·소품

모자와 소품은 헤어와 같은 rigid attachment 계약을 사용하되 슬롯마다 별도 bounds를 둔다. 안경은 `FACE` attachment, 모자는 `HEAD_TOP`, 가방은 `BACK`, 손 소품은 후속 `HAND_L/HAND_R`로 제한한다.

## 5. 정본 데이터 계약

### 5.1 AppearanceRecipe v1

AI 결과, 수동 편집, 저장, 멀티플레이는 모두 같은 문서를 사용한다.

```json
{
  "schemaVersion": 1,
  "target": { "kind": "TOP", "characterType": "human", "slot": "top" },
  "source": "image",
  "template": { "code": "human-top", "version": 1 },
  "style": {
    "shape": "tee",
    "palette": ["#F7F3EA", "#4A6FA5"],
    "finish": "matte"
  },
  "layers": [
    { "surface": "front", "artifactId": "uuid", "x": 0.5, "y": 0.5, "scale": 0.72, "rotation": 0, "opacity": 1 }
  ],
  "provenance": {
    "jobId": "uuid",
    "edited": false,
    "processorVersion": "resident-style-1.0.0",
    "modelId": "deterministic-cpu-v1",
    "modelDigest": "sha256",
    "normalizerVersion": 1,
    "safetyPolicyVersion": 1
  }
}
```

- `source`: `manual | drawing | image | mixed`.
- 자동 결과를 사용자가 의미 있게 수정하면 `mixed`가 되고 되돌아가지 않는다.
- 색상은 `#RRGGBB`, 좌표와 scale은 정규화 범위, rotation은 `[-180, 180)`.
- 클라이언트가 보내지 않은 필드도 서버가 기본값으로 canonicalize한 뒤 checksum을 계산한다.
- 런타임 `look`에는 큰 JSON이나 URL을 넣지 않고 장착한 `designVersionId`, revision, render contract와 manifest digest만 둔다.

### 5.2 CharacterTemplate v1

각 슬롯 템플릿은 다음을 고정한다.

- character type과 slot
- 논리 캔버스 크기와 색 공간
- base, editable, protected mask의 SHA-256
- UV 방향과 앞/뒤/좌/우 의미
- attachment 이름, 원점, 축, bounds
- 허용 triangle/material/texture 예산
- 미리보기 카메라 4개와 golden pose
- `renderContract` 버전과 호환 가능한 runtime 범위

템플릿 버전과 SHA-256은 저장 결과에 박제한다. `character.js` 파일 자체의 revision을 계약으로 쓰지 않는다. 런타임은 지원하는 `renderContract` 목록을 선언하고, 지원 범위를 벗어난 작품은 명시적 변환 작업을 거치거나 기본 외형으로 fallback한다. 옛 렌더러를 영구 보존하지 않는다.

## 6. 저장 모델

새로운 `appearance_items`, `appearance_item_versions`, `appearance_equipment`, `appearance_item_licenses` 체계를 만들지 않는다. 이미 존재하는 범용 제작품 테이블을 주민 슬롯까지 확장해 세 번째 저장 체계가 생기는 것을 막는다.

### 6.1 단일 정본

| 책임 | 정본 |
|---|---|
| 주민 기본 얼굴·색·기존 상점 아이템 | 기존 `player_customization.base_look`, `equipped` |
| 직접 그리거나 이미지에서 만든 작품과 immutable version | 기존 `designs`, `design_versions` |
| 주민별 적용 가능한 슬롯 | 기존 `design_targets` |
| 슬롯에 현재 적용한 생성 작품 | 기존 `design_applications` |
| 장착 변경 순서 | 기존 `player_customization.revision` |
| 구매 사용권 | 기존 `asset_licenses` — 거래소 후속 단계에서만 사용 |

`CustomizationService.view()`가 stock `equipped`와 `design_applications`를 합성해 최종 `look`을 만든다. 동일한 장착 사실을 JSON과 별도 테이블에 이중 기록하지 않는다. `player_customization.revision`은 stock 또는 생성 작품 어느 쪽이 바뀌어도 같은 transaction에서 정확히 한 번 증가한다.

### 6.2 기존 테이블 확장

- `design_templates.category`에 `CHARACTER`를 추가하고 `TOP`, `BOTTOM`, `FACE`, `HAIR`, `FUR`, `HEAD`, `FACE_ACC`, `BACK` 슬롯을 허용한다.
- `design_versions.artifact BYTEA`는 레거시 호환용으로 유지하되 새 주민 작품은 storage file ID와 `recipe_json`, `recipe_sha256`, `render_contract`, `manifest_digest`를 참조한다. 대용량 GLB와 텍스처를 DB BYTEA에 중복 저장하지 않는다.
- `design_targets`는 `(player_id, slot, character_type)`별 하나를 서버가 지연 생성한다.
- `design_applications`는 target별 현재 `design_version_id` 하나만 가진다.
- 기존 작품 시장의 moderation과 license 흐름은 재사용하되, 판매 기능은 이 MVP에 포함하지 않는다.

### 6.3 생성 작업

기존 프런트 계약인 `/design-jobs`를 일반화한다. 작업에는 `kind`, `processor`, `input_file_id`, `attempt`, lease/fencing 정보, result JSON을 둔다.

- Phase 1의 직접 그린 상의는 생성 job 없이 저장 시 정규화한다.
- Phase 2의 CPU 분석은 짧은 동기 처리부터 시작하고, 실제 측정 p95가 2초를 넘을 때만 같은 `/design-jobs` queue로 옮긴다.
- GPU 생성은 이 문서의 MVP 밖이며 별도 queue/worker 설계에서 다룬다.

### 6.4 데이터 흐름

```mermaid
flowchart LR
    A[그림 또는 이미지] --> B[입력 검증·CPU 스타일 분석]
    B --> C[AppearanceRecipe 후보]
    C --> D[클라이언트 즉시 미리보기]
    D -->|확정| E[designs + immutable design_versions]
    E --> F[자동 안전 검사]
    F -->|EQUIPPABLE| G[design_targets + design_applications]
    G --> H[player_customization revision 증가]
    H --> I[look descriptor broadcast]
    I --> J[immutable runtime manifest/CDN]
    J --> K[내 캐릭터·다른 주민 렌더링]
    F -->|실패| L[장착 금지·수정 또는 삭제]
```

쓰기 transaction의 경계는 `design_applications 변경 + player_customization.revision 증가`다. runtime manifest 생성은 저장 후 파생 작업이지만, manifest가 준비되고 안전 검사를 통과하기 전에는 `EQUIPPABLE`로 전환하지 않는다.

새 Flyway 파일은 구현 시 반드시 `./scripts/new-migration.sh resident_appearance_generation`으로 만든다. 기존 적용 migration은 수정하지 않는다.

## 7. API

모든 경로는 `/api/v1`, 인증된 player를 서버에서 결정한다. 다른 사용자의 존재 여부는 404로 숨긴다.

### 7.1 작업 생성

`POST /design-jobs`

```json
{
  "fileId": "uuid",
  "inputMode": "IMAGE",
  "kind": "RESIDENT_STYLE",
  "target": { "kind": "HAIR", "slot": "hairItem", "characterType": "human" },
  "template": { "code": "human-hair", "version": 1 },
  "crop": { "x": 0.1, "y": 0.05, "width": 0.8, "height": 0.9 }
}
```

- `Idempotency-Key` 필수.
- CPU 분석이 2초 안에 끝나면 `200 {candidates,processorMetadata}`, queue를 사용하면 `202 {jobId,status,stage,attempt,progressPercent}`.
- 같은 key와 같은 본문은 같은 응답, 다른 본문은 409.

### 7.2 상태와 후보

- `GET /design-jobs/{jobId}`
- `POST /design-jobs/{jobId}/retry`
- `POST /design-jobs/{jobId}/cancel`

성공 응답에는 후보 1~3개를 준다. 후보는 아직 소유 아이템이 아니며 만료 가능한 artifact다.

### 7.3 미리보기와 확정

- recipe 편집과 텍스처 미리보기는 공통 compositor로 클라이언트에서 즉시 처리한다. 슬라이더 이동마다 서버 preview를 호출하지 않는다.
- `POST /me/designs`: 선택 후보와 최종 recipe를 immutable `design_version`으로 확정. `Idempotency-Key` 필수.
- `POST /me/designs/{id}/versions`: 기존 작품의 새 immutable version 생성. `If-Match`/version 필수.
- `POST /designs/validate`: 저장 직전 canonical recipe 검사. 편집 중 호출이 필요하면 debounce한다.
- `GET /me/designs?category=CHARACTER&slot=TOP`
- `DELETE /me/designs/{id}`: 현재 적용된 version이면 409.

### 7.4 장착

- `PUT /me/design-targets/{slot}/application` body `{designVersionId, expectedCustomizationRevision}`
- `DELETE /me/design-targets/{slot}/application` body `{expectedCustomizationRevision}`

장착은 소유권/사용권, `EQUIPPABLE` 상태, characterType, slot, template 호환을 한 transaction에서 검사한다. 성공 시 `design_applications` 변경과 `player_customization.revision` 증가를 함께 commit하고 완성된 `look` snapshot을 반환한다.

## 8. 비동기 상태 머신

영속 상태는 파이프라인 내부 구현과 분리해 다섯 개로 제한한다.

```text
QUEUED -> RUNNING -> SUCCEEDED
   |         |
   +---------+-> FAILED
   +---------+-> CANCELLED
```

`VALIDATING_INPUT`, `SEGMENTING`, `EXTRACTING_STYLE`, `NORMALIZING`, `QUALITY_CHECKING`은 전이 제약이 아닌 관찰용 `stage`다. 처리 순서를 바꿔도 DB 상태 계약과 클라이언트가 깨지지 않아야 한다. timeout은 별도 terminal 상태 대신 `FAILED`와 `errorCode=TIMEOUT`, `retryable=true`로 표현한다.

- 아래 규칙은 p95 측정 후 비동기 queue가 필요한 처리에만 적용한다. 동기 CPU 분석은 job row와 lease를 만들지 않는다.
- retryable 실패만 새 attempt로 `QUEUED` 복귀한다.
- queue claim은 attempt와 fencing token을 발급하고 lease를 잃은 worker의 늦은 결과를 거부한다.
- artifact 저장과 `SUCCEEDED` 전이는 한 transaction 또는 outbox로 묶는다.
- 취소 이후 만들어진 임시 artifact는 retention cleanup 대상이다.
- 확정된 design version은 원본 입력 retention과 독립적으로 재현 가능해야 한다.

## 9. MVP 이미지 처리 파이프라인

### 9.1 공통 입력 검증

- PNG/JPEG/WebP만 허용, magic byte 기준 판별.
- 최대 10MB, 최대 4096×4096, 최소 유효 영역 128×128.
- EXIF 방향 적용 후 메타데이터 제거.
- decode bomb, 손상 파일, animation, 과도한 alpha complexity 거부.
- 서버가 소유권을 확인한 finalized file만 processor에 전달.

### 9.2 처리 순서

1. 입력 정규화와 crop.
2. 사람/동물/의상/헤어 등 대상 존재 여부 확인.
3. 배경 제거와 의미 영역 분리.
4. 색상 팔레트, 실루엣, 특징점 추출.
5. 현재 슬롯 프리셋과 유사도 계산.
6. 후보 recipe 3개 생성: `가장 닮게`, `더 단순하게`, `더 귀엽게`.
7. 필요 시 정규화된 텍스처 derivative 생성.
8. canonical 좌표·색상·레이어로 normalize.
9. 정적 검사와 고정 pose 렌더 품질 검사.
10. 고정 pose preview와 thumbnail 생성.

### 9.3 품질 gate

공통:

- NaN/Inf, 외부 리소스 URI, schema 밖 필드 금지.
- texture 해상도·파일 크기·레이어 수 예산.
- protected mask 침범률.
- alpha fringe와 배경 잔여율.
- toon 팔레트와 대비 범위.

헤어 추천:

- 기존 7종 중 confidence와 1·2순위 차이를 기록한다.
- confidence가 기준 미만이면 자동 확정하지 않고 수동 선택으로 보낸다.

의상:

- 무늬가 editable mask 밖으로 나간 픽셀 0.
- UV seam의 색 차이 제한.
- 정면 preview와 원본의 팔레트·배치 유사도.

얼굴:

- 눈·코·입 anchor 범위.
- 최소 선 굵기와 작은 화면 가독성.
- 좌우 눈 scale 차이 상한.

생성형 메시의 triangle/material/bounds/attachment/관통 gate는 후속 `resident-generated-attachments.md`에서 정의한다. MVP processor에 사용하지 않는 GLB 검사 코드를 먼저 넣지 않는다.

## 10. 프런트 런타임

### 10.1 모듈 분리

- `frontend/src/appearance/schema.js`: recipe parse/canonicalize.
- `frontend/src/appearance/templates.js`: template manifest와 호환 검사.
- `frontend/src/appearance/compositor.js`: 얼굴·의상·털 texture 합성.
- `frontend/src/appearance/runtime.js`: `character.js`가 소비할 material/attachment 생성.
- `frontend/src/appearance/cache.js`: texture/GLB promise cache, ref count, dispose.
- `frontend/src/components/appearance/AppearanceStudio.jsx`: 공통 6단계 UI.
- `frontend/src/api/designApi.js`: 기존 provider를 주민 recipe/job/target까지 확장.

`character.js`에는 네트워크와 작업 상태 로직을 넣지 않는다. 정규화된 runtime descriptor만 받아 기존 몸에 붙인다.

### 10.2 멀티플레이 wire

현재 `look` broadcast를 유지하되 다음처럼 작게 보낸다.

```json
{
  "top": "tee",
  "appearance": {
    "top": {
      "versionId": "uuid",
      "revision": 3,
      "manifestDigest": "full-sha256",
      "renderContract": "resident-top-v1"
    }
  }
}
```

- 다른 주민 클라이언트는 승인된 version의 immutable runtime manifest를 digest URL로 받는다. manifest에는 template version, textures/model, bounds, moderation revision이 있고 원본 사진이나 편집 JSON은 없다.
- 장착된 작품은 다른 주민에게 전달되므로 소유권이 없는 관찰자도 runtime manifest와 파생 자산을 읽을 수 있다. 임의 UUID 열거를 막고 승인된 immutable digest만 CDN에 공개한다.
- 로딩 중에는 기본 프리셋을 먼저 보이고 준비되면 교체한다.
- 로딩 실패는 기본 외형 fallback이며 입장이나 움직임을 막지 않는다.
- 늦은 응답은 slot별 revision이 더 클 때만 적용한다.
- URL 전체나 base64를 WebSocket에 싣지 않는다.
- suspension은 짧은 manifest TTL과 `moderationRevision`으로 전파하며, 정지된 자산은 다음 조회에서 기본 외형으로 대체한다.

### 10.3 성능 예산

- 주민 한 명당 생성 텍스처: 기본 512, 근접 내 캐릭터만 1024.
- 외부 주민의 생성 attachment: 최대 12k triangles/slot, 동시 3개 이하.
- 같은 version은 geometry와 texture를 공유하고 Object3D/material만 필요한 만큼 clone.
- 화면 밖 주민은 LOD 또는 기본 프리셋으로 낮춘다.
- texture decode와 GLB parse는 프레임 중간에 한꺼번에 하지 않고 queue로 제한한다.
- 자산 교체·주민 퇴장 시 ref count가 0이면 GPU resource를 dispose한다.

## 11. 안전·검수·권리

- `private`는 검색·판매되지 않는다는 뜻일 뿐, 장착하면 주변 주민의 브라우저로 전달된다. 따라서 안전 검사를 통과하지 않은 결과는 월드에 장착할 수 없다.
- 상태는 `DRAFT -> PENDING_SAFETY -> EQUIPPABLE -> PUBLIC_APPROVED`, 어느 승인 상태에서도 `SUSPENDED`로 갈 수 있다. `DRAFT`는 본인 로컬 미리보기만, `EQUIPPABLE`은 월드 장착만, `PUBLIC_APPROVED`는 거래소 검색·판매까지 허용한다.
- 노골적 이미지, 혐오 상징, 타인 개인정보, 저작권/상표 신고 대상에 대한 신고·중지 경로를 둔다.
- 원본 사진은 terminal 상태 후 기본 24시간 안에 삭제하고 사용자는 즉시 삭제할 수 있다. 확정된 파생 자산은 원본 없이 동작한다.
- 얼굴 사진 입력에는 `내가 사용할 권리가 있는 이미지` 확인을 받는다.
- 얼굴 인식, 신원 식별, 얼굴 embedding 생성·저장을 하지 않는다. 스타일 매핑에 필요한 일시적 특징점은 job 종료 시 폐기한다.
- 미성년자 서비스 정책에 맞춰 실제 얼굴 사진 기능을 제한하거나 보호자/운영 정책 검토가 끝날 때까지 그림 입력만 먼저 출시할 수 있다.
- 로그에 이미지 URL, base64, EXIF, 원본 파일명을 남기지 않는다.
- 중지된 version은 새 장착을 막고, 이미 장착 중인 사용자는 기본 외형으로 안전하게 대체한다.

## 12. 실패 경험

| 실패 | 사용자 경험 | 데이터 처리 |
|---|---|---|
| 대상이 너무 작음/흐림 | 자르기 화면으로 복귀, 구체적인 촬영 팁 | job 실패, 기존 장착 유지 |
| 여러 얼굴/여러 옷 | 하나만 선택하도록 표시 | 재화 차감 없음 |
| 생성 메시 품질 실패 | 기존 부품으로 만든 스타일 후보 제공 | 생성 artifact 폐기 |
| 네트워크 중단 | 같은 작업 이어보기 | idempotency key 재사용 |
| worker timeout | 다시 시도 버튼 | 새 attempt, 기존 결과 불변 |
| 장착 revision 충돌 | 최신 외형 다시 읽고 비교 | 늦은 쓰기 거부 |
| 다른 기기에서 삭제 | 기본 외형으로 fallback | 캐시 무효화 |
| 공개 작품 중지 | 기본 외형 안내 | 신규 적용 금지 |

CPU 스타일 추천은 무료로 제공한다. GPU 생성은 이 MVP에서 제외하며 후속 설계에서 계정별 일일 무료 횟수, 동시 작업 수, queue backpressure, 이용권 예약과 실패 시 자동 반환을 함께 정의한다. 사용자가 결과를 확정할 때만 과금하는 구조만 두면 실패 결과를 무제한 생성할 수 있으므로 허용하지 않는다.

## 13. 단계별 구현 계획

### Phase 0 — 계약과 fixture 고정

목표: 병렬 구현 전에 서로 다르게 해석할 여지를 없앤다.

- `AppearanceRecipe v1` JSON Schema 작성.
- 사람 상의, 사람 얼굴, 사람 헤어, 동물 털의 `CharacterTemplate v1` manifest 작성.
- 정면/측면/45도/걷기 pose fixture와 protected mask 제작.
- API 예시, 오류 코드, 상태 전이 표 확정.
- 직접 그린 상의와 기존 `look.print`의 golden 결과를 기준 fixture로 저장.

완료 조건:

- JS, Java, Python이 같은 valid/invalid fixture를 동일하게 판정.
- 한 recipe를 두 번 canonicalize해도 byte-identical.
- template hash가 다르면 호환 실패가 명확히 난다.

### Phase 1 — 직접 그린 상의의 완전한 세로 연결

목표: AI 없이 가장 작은 실사용 루프를 먼저 완성한다.

- `CreatorStudio`/`DrawingStudio` 상의 흐름을 `AppearanceStudio`로 합친다.
- 그린 PNG를 안전한 immutable derivative로 저장.
- 기존 `design_templates/designs/design_versions/design_targets/design_applications`를 주민 `TOP` 슬롯까지 확장.
- 저장 전에 자동 안전 검사를 통과시켜 `EQUIPPABLE`로 전환.
- 현재 `character.js` 앞판 합성을 runtime adapter로 이동.
- 회원 저장, 새로고침, 재접속, 다른 주민 관찰 연결.
- 옷장에서 장착·해제·코디 저장에 생성 상의 포함.

완료 조건:

- 그리기 → 저장 → 입기 → 로그아웃/로그인 → 동일 외형.
- 두 브라우저에서 같은 상의와 revision을 확인.
- 다른 상의를 입으면 생성 앞판이 해제되고 다시 선택할 수 있다.
- 잘못된 ID와 타인 ID는 노출 없이 거부된다.

### Phase 2 — 이미지 업로드에서 스타일 후보 만들기

목표: 생성형 3D 없이도 `이미지를 넣으면 자연스럽게`를 제공한다.

- 공통 이미지 intake와 crop UI.
- 상의 사진의 배경 제거, 주색/보조색/무늬 추출.
- 얼굴 사진을 기존 얼굴 파라미터에 매핑.
- 헤어 사진을 기존 7종+색상에 매핑.
- 동물 털 사진을 팔레트+procedural pattern에 매핑.
- 후보 3개와 강도 조절, 원본/결과 비교.

완료 조건:

- AI GPU가 없어도 CPU 분석 경로로 결과를 얻는다.
- 모든 결과가 기존 캐릭터 애니메이션과 모바일 예산 안에서 작동.
- 낮은 confidence가 명확히 표시되고 수동 수정 가능.

### Phase 3 — 의상 전체 아틀라스와 얼굴 데칼

목표: 앞판 한 장을 넘어 정면·후면·소매와 더 개성 있는 얼굴을 지원한다.

- 상의 template에 front/back/sleeves surface 추가.
- 공통 compositor와 protected mask 적용.
- 작은 얼굴 SDF/RGBA 데칼 지원.
- 서버 preview render와 클라이언트 runtime texture의 golden 비교.
- 하의 texture와 dress/skirt 호환 규칙 추가.

완료 조건:

- seam, 뒤집힘, 반대 면 투과, z-fighting 없음.
- 작은 화면에서도 눈·입이 뭉개지지 않음.
- texture 원본 삭제 후에도 확정 결과 유지.

### 후속 독립 설계 A — 생성형 헤어·모자·소품 메시

MVP 지표로 기존 프리셋보다 강한 실루엣 수요가 확인된 뒤 별도 `resident-generated-attachments.md`에서 설계한다. GPU queue, 비용 제한, slot normalize, mesh quality gate, pose 관통 검사, GLB cache/LOD/dispose를 그 문서의 승인 조건으로 둔다. 이 문서의 Phase 0~3 구현을 기다리게 하지 않는다.

### 후속 독립 설계 B — 주민 작품 거래소

직접 제작·장착·신고·suspension 운영이 안정된 뒤 별도 `resident-design-market.md`에서 설계한다. 기존 `market_listings`, `asset_licenses`, moderation을 재사용하고 가격·수수료·재판매·환불 정책을 제품 결정으로 확정한다. 거래소는 이 MVP의 완료 조건이 아니다.

## 14. 테스트 계획

### 프런트

- recipe canonicalization, template 호환, 좌표 clamp.
- compositor mask와 raw RGBA golden hash.
- cache dedupe, revision ordering, dispose.
- 작업실 단계 이동, 취소, 재시도, stale result 무시.
- 옷장 장착/해제/코디와 기존 상점 아이템 회귀.

### 백엔드

- 소유권, idempotency, optimistic revision, 상태 전이.
- job lease 만료와 늦은 worker 결과 거부.
- 장착 transaction과 `player_customization.revision` 1회 증가.
- 확정 version immutable, 장착 중 삭제 거부.
- suspended version 신규 장착 금지.
- migration은 PostgreSQL Testcontainers로 검증.

### Worker

- EXIF, MIME 위장, 손상 파일, 큰 이미지, 투명 이미지.
- 슬롯별 golden 입력과 후보 recipe.
- bounds/triangle/material/texture/protected mask gate.
- CPU processor 실패와 deterministic preset fallback.
- 같은 입력+같은 processor/model/template digest의 재현 metadata.
- lease를 쓰는 비동기 경로에서는 fencing token과 늦은 결과 거부.

### E2E

1. 직접 그린 상의 저장·장착·재접속.
2. 사진 상의 업로드·후보 수정·확정.
3. 얼굴 사진에서 추천 후 눈/입 수동 수정.
4. 헤어 분석 실패 후 기존 헤어 수동 선택 fallback.
5. 두 계정에서 같은 외형 관찰.
6. 타인 item/version ID 장착 시도 거부.
7. 모바일 390px에서 crop·미리보기·확정.
8. 네트워크 끊김 뒤 같은 job 이어보기.

## 15. 출시 gate와 측정값

Phase 1 출시:

- 저장/재접속 성공률 99.9% 이상.
- 원격 주민 외형 로딩 실패가 게임 입장을 막는 경우 0.
- 장착 가능한 작품의 안전 검사 우회 0건.

Phase 2 출시:

- 입력 수동 수정 없이 후보 하나를 선택한 비율을 기록하되 품질 목표로 강요하지 않는다.
- 사용자 취소율, 저신뢰 사유, 슬롯별 fallback률 측정.
- CPU 분석 p95가 2초를 넘을 때만 비동기 queue 전환을 검토한다.

Phase 3 출시:

- texture manifest 로딩 p95, CDN 실패율, fallback률을 대시보드에서 확인한다.
- 원격 주민 8명의 생성 texture 표시가 정한 GPU 메모리와 프레임 예산을 넘지 않는다.
- suspension 후 manifest TTL 안에 기본 외형으로 전환된다.

### 15.1 운영 지표

- queue depth/oldest age, job 성공률과 오류 코드별 실패율.
- CPU 처리 p50/p95, slot별 fallback률, 수정 후 확정률.
- runtime manifest와 texture 다운로드 p95/실패율/cache hit ratio.
- slot별 장착 실패율, revision conflict율, suspension 전파 시간.
- 브라우저 세션별 texture/geometry 개수와 GPU 메모리 증가 추세.

### 15.2 단계적 출시와 rollback

- feature flag: `residentAppearanceTop`, `residentAppearanceImageStyle`, `residentAppearanceFaceDecal`을 서로 독립적으로 둔다.
- 내부 계정 → 5% → 25% → 100% 순서로 확대하고 오류율·fallback률·GPU 메모리를 gate로 사용한다.
- flag를 끄면 새 생성·장착만 막고 기존 DB row를 삭제하지 않는다. 런타임은 즉시 기본 외형으로 fallback한다.
- schema는 구버전 reader가 모르는 필드를 무시하도록 additive하게 확장한다. rollback 중 새 migration을 되돌리지 않는다.

## 16. 구현 시 파일 지도

새 파일 후보:

- `shared/resident-appearance/appearance-recipe-v1.schema.json`
- `shared/resident-appearance/templates/*.json`
- `shared/resident-appearance/fixtures/*`
- `frontend/src/appearance/*`
- `frontend/src/components/appearance/*`
- 기존 `frontend/src/api/designApi.js` 확장
- 기존 `backend/src/main/java/.../market/*`, `mvp/CustomizationService.java` 확장과 작은 주민 recipe validator 모듈
- `ai-worker/seoulisland_worker/resident_appearance/*`
- `ai-worker/tests/test_resident_appearance_*.py`

수정 중심 파일:

- `frontend/src/game/character.js`: runtime descriptor 소비와 attachment hook만 추가.
- `frontend/src/components/ShopPanel.jsx`: 상점별 진입점.
- `frontend/src/game/save.js`: 구형 `print` 호환 adapter, 이후 제거 계획.
- `backend/.../mvp/CustomizationService.java`: stock equipment와 `design_applications` 합성, revision transaction 연결.
- `backend/.../island/Island.java`: 작은 appearance descriptor broadcast와 revision 규칙.

## 17. 명시적으로 하지 않는 것

- 1차에 주민 전체 skinned 3D 모델 생성.
- 사진 한 장으로 정확한 뒤통수·옷 뒷면 복원.
- 긴 머리 물리 시뮬레이션.
- 실사 얼굴을 그대로 붙이는 photoreal avatar.
- 생성 자산이 이동 속도, 충돌, 미니게임 판정에 영향 주는 것.
- 사용자 입력에서 로고·브랜드·문자를 자동으로 정확히 복원하는 것.
- 생성형 헤어·모자·소품 GLB와 주민 작품 거래소. 두 기능은 별도 설계 승인 후 진행한다.

## 18. 최종 실행 순서

구현은 `Phase 0 → Phase 1 → Phase 2 → Phase 3` 순서로 진행한다. 가장 중요한 첫 완성점은 **AI 없는 직접 그린 상의가 기존 design 정본, 안전 검사, 옷장, 재접속, 타 사용자 화면까지 완주하는 것**이다. 그 다음 CPU 이미지 분석을 같은 recipe 계약에 연결한다.

Phase 0에서는 코드 구현 전에 두 개의 작은 기술 검증을 먼저 한다. 첫째, 기존 `design_applications`와 `player_customization.revision`을 한 transaction으로 연결할 수 있는지 PostgreSQL 통합 테스트로 확인한다. 둘째, 현재 `character.js` 상의 앞판과 새 compositor가 같은 fixture에서 허용 오차 안의 결과를 내는지 확인한다. 두 검증이 통과해야 Phase 1에 들어간다.

이 순서를 지키면 중간 단계마다 실제로 쓸 수 있는 기능이 남고, GPU 생성이나 거래소 없이도 핵심 수요를 검증할 수 있다.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|---|---|---|---:|---|---|
| Eng Review | 주민 외형 이미지·그림 생성 설계 | 30년차 관점 재검토 후 P0/P1 반영 | 2 | CLEAR FOR PHASE 0 | 기존 design 정본 통합, 안전 경계, 범위 축소, 운영·rollback 확정 |
| CEO Review | - | 제품 범위 별도 검토 안 함 | 0 | NOT RUN | - |
| Design Review | - | 상세 UI 시각 설계 별도 검토 안 함 | 0 | NOT RUN | - |
| Adversarial | - | 구현 diff 없음 | 0 | NOT RUN | - |
| Outside Voice | - | 외부 모델 검토 없음 | 0 | NOT RUN | - |

**Architecture findings:** 현재 절차형 캐릭터를 유지한다. 작품·버전·장착은 기존 `design_*` 테이블을 단일 정본으로 사용하고 `player_customization`은 stock 외형과 공통 revision을 담당한다. 신규 병렬 `appearance_*` 저장 체계는 만들지 않는다.

**Code quality findings:** 두 개의 그림 작업실을 세 번째 구현으로 늘리지 않고 공통 `AppearanceStudio`로 합쳐야 한다. `character.js`에 API와 비동기 작업 로직을 넣지 않는다.

**Performance findings:** 원격 주민은 immutable runtime manifest와 공유 cache를 사용한다. CPU 분석 p95가 2초를 넘을 때만 queue로 전환하고 GPU 생성은 별도 후속 설계로 분리했다.

**Test gaps:** 계약 conformance, `design_applications`+revision 원자성, 멀티플레이 순서, GPU 자원 회수가 현재 없다. Phase 0 spike와 각 출시 gate에 포함했다.

**Failure modes:** 0 unresolved critical gaps. 안전 검사 전 장착 금지, immutable manifest suspension, 기본 프리셋 fallback, feature flag rollback으로 실패를 격리한다.

**VERDICT:** ENG CLEARED FOR PHASE 0 — 두 기술 spike를 통과하면 Phase 1 구현 가능. 상세 UI 디자인 검토는 Phase 1 화면 구현 전에 권장한다.

NO UNRESOLVED DECISIONS
