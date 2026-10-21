# 차량 꾸미기 + 실차 사진 분석 (기준 차량 seoul-car v1)

- 기준일: 2026-10-21
- 계약: `docs/api/vehicle-customization-api.md`, 정본 파일 `shared/vehicle-customization/`
- 설계: `docs/designs/vehicle-customization-photo-mvp.md`

## 사용자 흐름

차고(G) → **꾸미기** 탭 → 차 고르기(생성 GLB 차는 🔒, 없으면 **기본 차 받기**) →
색·보조색·마감·스티커 직접 편집 **또는** 실차 사진 올리기 → 대표색·줄무늬 후보 → 후보를 편집기 초안으로 열기 →
수정(source 가 `mixed` 로) → 저장 → 장착 → 재접속 → 같은 외형으로 주행.

## 구조

| 부분 | 위치 | 하는 일 |
|---|---|---|
| 공통 계약 | `shared/vehicle-customization/` | schema · template manifest · 마스크/stock PNG · 한도·상태 전이 · golden fixtures |
| 합성기 (단 하나) | `frontend/src/vehicle/compositor.js` | Customization v1 → 1024×512 raw RGBA. 편집기 preview 와 주행 texture 가 같은 버퍼를 쓴다 |
| 편집기 | `frontend/src/vehicle/editorState.js`, `frontend/src/components/vehicleCustomization/` | undo/redo · reset · 비교 · 초안 · 사진 결과 열기 |
| 주행 어댑터 | `frontend/src/vehicle/vehicleAppearance.js`, `proceduralVehicle.js`, `game/myVehicle.js` | 절차형 차체에 mesh tag, body 색, 좌우 decal surface(차체에 raycast 로 붙임) |
| 백엔드 | `backend/.../customization/`, `V28__vehicle_customization.sql` | preset 정본(JSON), 검증, 소유권, 낙관적 잠금, decal 정규화, cache, 분석 job·lease, 거래 이전 |
| worker | `ai-worker/seoulisland_worker/vehicle_image/` | 사진 검증 → 품질 → 전경 → 대표색·보조색·마감·줄무늬 → 후보(Customization v1) |

생성 GLB 차의 생성·저장·장착·주행·거래는 그대로다 (`appearanceKind: GLB`).

## 로컬 검증

### 1. 단위·통합 테스트

```bash
cd frontend && npm test && npm run build
cd backend && ./gradlew test postgresTest     # Docker 필요 (Testcontainers)
cd ai-worker && python -m unittest discover -s tests
node shared/vehicle-customization/tools/build-template-assets.mjs --check
```

### 2. 실서버 스모크 (프런트 코드로 실제 백엔드·worker 호출)

개발 DB 를 건드리지 않게 별도 DB·버킷을 쓴다. local 프로필은 GPU worker 자동 실행을 강제하므로
스모크에서만 `--app.worker.autostart=false` 로 끄고, 분석 worker 는 fake provider 로 따로 띄운다.

```bash
docker compose up -d
docker compose exec -T postgres psql -U seoulisland -d seoulisland -c "CREATE DATABASE seoulisland_smoke"
curl -X PUT http://localhost:9000/seoulisland-smoke          # 로컬 S3 mock 버킷

# 백엔드 (18080)
cd backend
DB_URL=jdbc:postgresql://localhost:5432/seoulisland_smoke STORAGE_BUCKET=seoulisland-smoke \
WORKER_CREDENTIALS=smoke-worker:smoke-secret-0123456789 \
./gradlew bootRun --args='--app.worker.autostart=false --server.port=18080'

# 사진 분석 worker (GPU 불필요)
cd ai-worker
WORKER_ID=smoke-worker WORKER_SECRET=smoke-secret-0123456789 BACKEND_URL=http://localhost:18080 \
GENERATION_PROVIDER=fake python -m seoulisland_worker

# 스모크
cd frontend
SMOKE_API=http://localhost:18080 SMOKE_PHOTO=1 node scripts/smoke-vehicle-customization.mjs
```

스모크가 확인하는 것: 기준 차 받기(멱등) → 기본 preset → 사용자 decal 정규화(임시 원본 직접 참조 거부) →
색·decal 저장과 `VERSION_CONFLICT` → cache PNG(서버가 raw RGBA 해시 확인) → clone · active 전환 · active 삭제 거부 →
장착 → 새 세션 재접속 → `equipMyVehicle` 주행 texture 의 raw RGBA SHA-256 = 편집기 합성 해시 →
다른 회원의 preset·차량·템플릿·파일 404 → 사진 분석 QUEUED→COMPLETED, 대표색 ΔE → `image` 저장 → 수정 `mixed` →
`mixed → image` 거부 → 끝난 작업 재시도 거부.

### 3. 브라우저 확인 (자동화되지 않음)

`npm run dev` → 로그인 → G → 꾸미기. 좌우 미리보기에서 스티커를 끌어 옮기고, 저장·장착 뒤 V/E 로 타서
`shared/vehicle-customization/fixtures/three-poses.v1.json` 의 네 방향(좌·우 옆, 좌·우 45°)에서 본다.
스티커 면·위치·크기·회전, 창·바퀴·등 무변경, 반대편 비침·떨림(z-fighting)·뜸이 없어야 한다.

## 알려진 제한

- 꾸밀 수 있는 차는 기준 절차형 차 한 종(`seoul-car` v1)뿐. 생성 GLB 차는 잠김 (GLB 차의 단색 차체 도색은 별도 기능 `PUT /me/vehicles/{id}/appearance`).
- 기준 차도 차량 보유 한도(기본 1대 + 부동산 차고)를 차지한다. 이미 생성 차가 있으면 차고가 있어야 받을 수 있다.
- 바깥에서 보면 왼쪽 면 템플릿은 거울상이다 (계약: 두 면 모두 전방이 이미지 오른쪽). 글자는 `flipX` 로 맞춘다.
- 주행 renderer 는 toon 재질이라 matte/glossy/metallic 차이는 2D 반사광 밴드로만 표현한다 (물리 기반 광택 아님).
- 다른 주민 화면(`remoteCars.js`)에서는 꾸민 차가 기본 차로 보인다.
- 거래소는 지금 생성 GLB 차만 판다. 절차형 차 거래 시 preset 정리는 구현·테스트돼 있지만 화면에서 닿는 경로는 없다.
- 진행 중 사진 분석은 같은 탭 세션 안에서만 다시 이어 본다 (새로고침하면 결과 화면을 잃는다. 작업 자체는 서버에서 끝난다).
- 사진 분석은 차 전체가 화면 안에 있고 배경과 색이 구분될 때만 성공한다. 애매하면 오답 대신 사용자 오류로 실패한다.
  정확도는 합성 fixture 로만 측정했다.
- 스토리지 쓰기 뒤 DB transaction 이 rollback 되면 그 object 가 고아로 남을 수 있다.
