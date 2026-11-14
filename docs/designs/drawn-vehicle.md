# 그린 탈것 (옆모습 그림 → 3D 탈것 → 꾸미기 → 타기)

2026-10-21 · 상태: 1~5단계 구현

피카츄·공·변기 같은 **어떤 옆모습 그림이든** 두께 있는 3D 탈것으로 만들고, 꾸민 뒤, 섬에서 바로 타는 기능.
기존 AI 생성(Hunyuan3D, `docs/mvp3/DRAW_YOUR_CAR.md`)은 그대로 두고, **브라우저에서 바로 도는 실루엣 압출**을 기본 경로로 더한다.
GPU·서버·벨 없이 몇백 ms 안에 결과가 나오고, AI 생성이 실패하면 같은 그림으로 이 경로가 대신 탈것을 만든다.

| 단계 | 브랜치 | 내용 |
|---|---|---|
| 1 | `feature/drawing-to-3d` | 그림 입력·업로드, 배경 제거·실루엣, 압출 메시, 진행·폴백, 3D 미리보기, 섀시 인터페이스 |
| 2 | `feature/vehicle-customizer` | 생성 직후 꾸미기 (영역 색·팔레트·무늬·스티커·재질·되돌리기) |
| 3 | `feature/rideable-generated-vehicle` | 자동 바퀴·충돌체·무게중심·좌석, 섬 주행 연결, 소환·탑승 |
| 4 | `feature/vehicle-grades-and-store` | 차종·등급 성능 프리셋, 구매 API, 상점 |
| 5 | `feature/generated-vehicle-persistence` | 원본·메시·꾸미기·성능 저장, 목록·삭제, 소유권 |

## 1. 그림 → 3D (1단계)

코드: `frontend/src/vehicle/drawing3d/`

| 파일 | 하는 일 |
|---|---|
| `imageInput.js` | 업로드 검사. 매직 바이트로 PNG·JPEG·WebP 만(확장자·MIME 불신, SVG·GIF 거절), 12MB · 1,600만 픽셀 · 최소 64px (서버 `app.upload` 정책과 같은 값). `createImageBitmap` 으로 디코드 |
| `silhouette.js` | 배경 제거와 윤곽. 긴 변 192칸으로 줄임 → 가장자리 색(중앙값)과 비슷한 칸만 가장자리에서 flood fill = 배경 → 닫기(팽창·침식)로 끊긴 선 잇기 → 구멍 메우기 → 덩어리(최대 4개, 가장 큰 것의 6% 이상) → 모서리 따라가기 윤곽 → Chaikin + RDP (덩어리당 240점 이하) |
| `paintTexture.js` | 게임 스타일. 몸통 색을 median cut + k-means 로 최대 12개 **영역**으로 모으고(가까운 색 · 1% 미만 · 선 가장자리 흐린 띠는 합침) 각 색을 `soft()`(섬 파스텔)로. 텍스처는 원본에서 긴 변 최대 256px 로 다시 뽑고 배경 칸은 가까운 영역으로 번지게 채움 |
| `extrude.js` | `ExtrudeGeometry` + 둥근 모서리. 옆 두 면 = 그림 텍스처(반대쪽은 거울상), 두께 면 = 가장자리 영역 색 한 가지 |
| `generate.js` | 단계 `check → background → silhouette → mesh → style` 진행 알림, **절대 throw 하지 않음** (실패 = 기본 3D 실루엣) |
| `chassis.js` | 공통 섀시 인터페이스 `chassisFor(model, { physics })` → `Car.setTemplate`, `mountBody(model, tpl)` → `Car.setBody` |

### 1.1 왜 브라우저 실루엣 압출인가

- 요구가 "어떤 그림이든". AI(Hunyuan)는 차가 아닌 그림에서 품질 검사에 자주 걸리고 GPU·대기열·벨이 든다. 압출은 그림 윤곽을 **그대로** 쓰므로 실루엣이 정확히 남는다.
- 보이는 옆면은 원본 그림(색을 모은 것), **보이지 않는 면**(두께)은 그림 가장자리 색으로 채워 장난감처럼 보이게 한다. 반대쪽 옆면은 거울상.
- 두께 면을 텍스처로 칠하면 둥근 모서리 층마다 다른 칸을 찍어 줄무늬가 생겨서 한 색으로 칠한다. 아주 어두운 영역(검은 윤곽선)과 몸통의 8% 미만 영역(경계 번짐)은 두께 색 후보에서 뺀다.

### 1.2 좌표·크기 규약 (`car.setBody` 와 같음)

- 앞 = +z = **그림 왼쪽** (DrawCanvas 안내 "앞이 왼쪽", AI 경로와 같음). 바닥 y=0, 좌우 가운데 x=0.
- 길이 2.6 (기본 차 몸통)에 맞추되, 높이가 1.12 를 넘으면 비율 그대로 줄인다.
  둥근 모서리(위아래 각 ≤0.06)와 섀시 띄움 0.12 를 더해도 **1.36 이하** = 고가·철도 아래 통과를 확인한 가장 큰 차(SUV 1.36, `vehicle-visual-style-spec.md`).
- 폭 1.16 (압출 0.72 + 둥근 모서리 0.22×2) < 충돌 폭 1.50. 바퀴(x ±0.72)가 몸통 옆으로 보인다.
- 자동 확대 (`fitBody`): 높이 상한에 막혀 짧아진 몸통(공·피카츄·동물)만 앞뒤로 늘린다. 보이는 길이 = 길이 × √(칠한 비율/0.75), 늘림 = (1.9 / 보이는 길이)^0.6, 범위 1 ~ 1.8 · 기본 차 길이 2.6 이내. 늘린 만큼의 60% 를 두께에도(두께 ≤ 0.96 → 폭 ≤ 1.40). 높이는 그대로(1.36 상한 유지). 자동차처럼 이미 긴 몸통은 바뀌지 않는다. crop 이 전경 상자라 그림 여백은 크기에 영향이 없다. 저장 문서 형식은 그대로이며 크기는 불러올 때 다시 계산된다.

### 1.3 실패 폴백 (오류 화면 대신 기본 3D 실루엣)

| reason | 상황 | 사용자 안내 |
|---|---|---|
| `empty` | 전경 0.4% 미만 (빈 판, 흰 선만) | 모양을 찾지 못해 기본 3D 실루엣으로 |
| `no-background` | 전경 97% 초과 (복잡한 사진) | 흰 바탕이면 더 잘 돼요 |
| `scribble` | 닫기 후에도 채움 비율 14% 미만 (열린 선) | 테두리를 이어 그리면 더 잘 돼요 |
| `degenerate` | 윤곽 다각형이 3점 미만·넓이 0 | 윤곽이 너무 가늘어서 |
| `mesh-error` | 삼각분할 예외·빈 지오메트리·NaN 크기 | 3D 몸통을 만들다 문제가 생겨서 |
| `ai-failed` | AI 생성 작업이 실패·업로드 실패 | 같은 그림으로 3D 실루엣 탈것을 만들었어요 |

- 폴백 몸통 = 동글동글한 차 옆모습(`FALLBACK_PARTS`), 색 = 그림에서 칠한 칸 평균색(없으면 기본 차 분홍).
- 흰 바탕의 흰 물건(윤곽선 없는 변기)은 허용 오차 46 으로 아무것도 안 남으면 12 로 한 번 더 본다.

### 1.4 화면 (차고 `그리기` 탭)

`📁 그림 올리기` · `AI로 정교하게 만들기`(기존 경로, 올린 그림도 사용) · **`3D 탈것 만들기`**(기본).
진행 단계 칩 → 3D 미리보기(`DrawnVehiclePreview`: OrbitControls 드래그 회전·휠/핀치 확대, 자동 회전, 땅 아래 금지) → `다시 그리기`(판의 그림은 유지).
CSS 는 `style.css` 의 `.drawn-*` (기존 `--chip`·`--green`·`--accent`·`--areaBg` 토큰, `.garage-*` 패턴 재사용).

### 1.5 검증

- 단위: `frontend/tests/drawingTo3d.test.js` — 공·윤곽선만 그린 그림·끊긴 선·빈/잡음/낙서·투명 PNG·따로 그린 바퀴·흰 바탕 흰 물건·윤곽 추적·색 모으기·두께 색·앞 방향·바닥·폭·높이 상한·취소·섀시·매직 바이트.
- 브라우저 E2E: `node scripts/e2e-drawn-vehicle.mjs --url http://localhost:5173/ --headless --shots <폴더>` (손님으로 입장, 실제 마우스로 그림, `DOM.setFileInputFiles` 로 업로드).

| 판에 그린 차 | 피카츄 업로드 | 변기 업로드 | 빈 그림 폴백 |
|---|---|---|---|
| ![](drawn-vehicle/s1-drawn.jpg) | ![](drawn-vehicle/s1-pikachu.jpg) | ![](drawn-vehicle/s1-toilet.jpg) | ![](drawn-vehicle/s1-fallback.jpg) |

### 1.6 남은 제한

- 앞뒤가 비대칭인 그림도 반대쪽 옆면은 거울상이다. → 2판: 앞모습 그림 · 부풀린 몸은 [`drawn-vehicle-front-view.md`](drawn-vehicle-front-view.md).
- 1단계 미리보기의 바퀴는 기본 차 자리 그대로라 짧은 몸통(공·변기)에서는 몸통 밖으로 나온다 → 3단계 자동 바퀴 배치.
- 이 단계에서는 저장·주행이 없다(2~5단계).

## 2. 꾸미기 (2단계)

생성이 끝나면 **미리보기에서 멈추지 않고 바로 꾸미기 화면**으로 간다(생성 결과를 바로 확정하지 않음). 기존 AI 경로도
`저장하고 꾸미기` → 저장되자마자 그 차의 색 바꾸기(`VehiclePaintEditor`) 화면이 열린다.

### 2.1 꾸미기 문서 look v1 (`vehicle/drawing3d/look.js`)

```json
{ "version": 1,
  "regions": { "0": "#ffd84a", "1": "#2b2b33" },
  "edge": null,
  "pattern": { "kind": "dots", "color": "#ffffff", "region": 0, "scale": 1 },
  "stickers": [{ "stockId": "star-01", "u": 0.5, "v": 0.45, "size": 0.28, "rotation": 0, "color": null, "flip": false }],
  "finish": "matte" }
```

| 필드 | 뜻 | 한도 (서버 검증도 같은 값) |
|---|---|---|
| `regions` | 영역(1단계에서 모은 색) 번호 → 색 | 키는 0 ~ 영역 수−1, 값 `#rrggbb` |
| `edge` | 두께 면 색. `null` = 가장자리 영역 색을 따라감 | `#rrggbb` 또는 null |
| `pattern` | `stripes`·`diagonal`·`dots`·`checker`·`zigzag`, 고른 영역(−1 = 전체)에만 | scale 0.5 ~ 2 |
| `stickers` | 차 꾸미기 stock decal 9종(해시 검증 PNG) 재사용. u·v = 옆면 텍스처 좌표(v 아래로) | 12장, size 0.05 ~ 0.6, rotation −180 ~ 180 |
| `finish` | `matte`·`glossy`·`metallic` (차 꾸미기 `FINISHES` 와 같은 값·이름) | |

- 합성 순서: 영역 색 → 무늬 → 스티커(몸통 밖은 잘림). 텍스처만 다시 그리고 메시·셰이더는 그대로 → 실시간.
- 재질(`finish.js`): 섬 툰 재질 위에 명암 단계(gradientMap)와 가장자리 빛(uniform)만 바꾼다. 크롬·환경 반사 없음(스타일 스펙의 금속 재질 금지).

### 2.2 화면 (`DrawnVehicleCustomizer.jsx`)

- 탭 `색칠 · 무늬 · 스티커 · 재질`. 색칠 = 영역 칩 + `두께 면` 칩 + 게임 팔레트(`paintDraft.SWATCHES` 12색) + 직접 고르기 + 한 벌로 칠하기(`ColorPanel.PALETTE` 8조합, 넓은 영역부터).
- 3D 미리보기를 **누르면**: 색칠 탭은 그 영역(두께 면이면 두께 면)을 고르고, 스티커 탭은 그 자리에 붙인다(고른 스티커면 옮김). 끌면 회전, 휠·핀치 확대.
- `↶ 되돌리기`(Ctrl+Z) · `↷ 다시`(Ctrl+Y) · `처음 모양으로`(생성 직후 모습, 되돌릴 수 있음). 슬라이더 끌기는 되돌리기 한 번(`lookEditor.js`, 기록 50개 = 차 꾸미기 `HISTORY_MAX`).
- 모양은 차 꾸미기 `.vc-*` 그대로: 넓으면 미리보기 | 도구 두 칸, 720px 미만은 한 칸 + 미리보기 240px.
- 차고 창 크기를 `#hud` 1.5배 확대 기준(`--hud-width`·`--hud-height`)으로 고쳤다. 전에는 화면 폭 1,350px 미만에서 창이 화면 밖으로 넘쳤다. 휴대폰 폭에서는 여백·글자를 줄이고, 차고를 여는 동안 휴대폰 버튼을 숨긴다.

### 2.3 검증

- 단위: `frontend/tests/drawnLook.test.js` — 기본 look 재현·영역 색·두께 색 따라가기·무늬 영역 제한·스티커 해시 검증·틴트·몸통 밖 잘림·검증 거절(없는 영역·색·재질·무늬·스티커 주소·개수·크기)·되돌리기/다시/초기화·끌기 묶음·팔레트·기록 상한·applyLook 이 메시를 다시 만들지 않음.
- 브라우저 E2E(같은 스크립트): 생성 직후 꾸미기 자동 이동, 3D 몸통을 눌러 영역 고르기, 영역 색·무늬가 3D 미리보기 픽셀을 바꿈, 스티커 추가, 재질, 되돌리기·다시·처음 모양으로, 완료 화면, 390px 모바일 한 칸·넘침 없음.

| 꾸미기 (데스크톱) | 완료 | 모바일 390px |
|---|---|---|
| ![](drawn-vehicle/s2-customized.jpg) | ![](drawn-vehicle/s2-done.jpg) | ![](drawn-vehicle/s2-mobile.jpg) |

### 2.4 남은 제한

- 스티커는 양 옆면에 같은 자리로 붙는다(반대쪽은 거울상). 붓으로 자유롭게 칠하기는 없다(영역 단위 색칠).
- 꾸민 모습은 이 화면에서만 산다: 타기는 3단계, 저장은 5단계.

## 3. 타기 (3단계)

### 3.1 공통 섀시 (`vehicle/drawing3d/chassis.js`)

그린 몸통은 **겉모습만**이다. 바퀴·조향·충돌·좌석은 섬의 `Car`(car.js)가 템플릿으로 하고, 그 템플릿을 실루엣에서 계산한다.

| 항목 | 계산 | 범위 (벗어나면 잘라 냄) |
|---|---|---|
| 무게중심 | 윤곽 다각형 넓이 중심(덩어리 여럿이면 넓이로 섞음) | — |
| 바퀴 반지름 | 몸통 높이 × 0.25 | 0.22 ~ 0.34 |
| 축간 거리 | 무게중심에서 앞·뒤 끝까지 짧은 쪽 − 반지름 0.6배, ×2 | 1.2 ~ 1.9 |
| 바퀴 자리 | 좌우 ±0.72 (기본 차와 같음), 앞뒤 ±축간/2 | 충돌 상자 안 |
| 몸통 위치 | 무게중심이 두 바퀴 가운데(z=0)에 오게 앞뒤로 옮김 | — |
| 띄움 | 반지름 × 0.55, 몸통 + 띄움 ≤ 1.36 (고가 아래 확인값) | 0 ~ 0.2 |
| 충돌 상자 | 폭 **1.50 고정**, 길이 = max(몸통 길이, 축간 + 바퀴 지름) | 2.22 ~ 2.60 (KEI ~ 기본 차) |
| 좌석 | 무게중심 ±30% 길이 안 윗면 높이들의 40% 값(귀·굴뚝 꼭대기 피함) − 0.28(파묻혀 앉음) | y 0.3 ~ 1.36, z −0.6 ~ 0.4 |
| 기울기 `lean` | 0.6 + 무게중심 높이 → `car.js sync` 의 돌 때 기울기 배율 (겉모습만) | 0.8 ~ 1.8, 기존 차는 없음 = 1 |

- **도로 호환**: 충돌 폭은 모든 차와 같고 길이는 기본 차 이하라, 기본 차가 지나가는 길은 그린 탈것도 지나간다. 도로 파일·`fits`·substep 은 그대로.
- **안전한 기본값**: 윤곽이 비었거나 넓이 0·NaN 이면 `safe=false` 로 기본 차 배치(바퀴·좌석·크기)를 쓴다. 폴백 몸통(기본 실루엣)은 정상 계산된다.
- 성능은 `chassisFor(model, { physics })` 로만 바뀐다(4단계 차종 프리셋). 같은 몸통에 다른 성능을 줘도 바퀴·좌석은 같다.

### 3.2 섬 연결 (`engine.js`)

- 꾸미기 완료 → **`🚗 섬에서 타기`** → 차고가 닫히고 내 옆에 소환(기존 `callCar`) → `E` 타기 · `WASD` · `Shift` 터보 · `E` 내리기 · `V` 다시 부르기. 모두 기존 차 조작 그대로.
- `rideDrawnVehicle(model, physics)`: 지금 차의 몸통·템플릿·바퀴 표시를 기억해 두고 그린 몸통으로 바꾼다. 고른 동안은 서버 차를 다시 끼워도(`equipMyCar`) 마지막에 다시 얹는다.
  서버 차를 고르면(`chooseMyCar`), 계정이 바뀌거나 로그아웃하면 내려놓고 원래 차로 돌아간다.
- 몸통 자원(지오메트리·텍스처·재질)은 섬에서 타는 동안 차고 화면이 닫혀도 놓지 않고(`model.kept`), 다른 그린 탈것으로 바꿀 때 놓는다.

### 3.3 검증

- 단위 `frontend/tests/drawnChassis.test.js`: 차·공·변기·앞이 무거운 그림의 바퀴·충돌·좌석·높이 범위, 무게중심 이동, 뾰족한 굴뚝을 피하는 좌석, 무게중심이 높을수록 큰 lean, 깨진 윤곽 → 기본값, **실제 `Car` 로 전진·조향·좌석**, 프리셋 성능이 몸통과 무관하게 주행만 바꿈, 충돌 상자 ⊆ 기본 차.
- 브라우저 E2E: 꾸미기 완료 → 섬에서 타기 → 차고 닫힘·옆에 소환(몸통 `drawn-vehicle-body`, 섀시 `drawn-silhouette`, 바퀴 4) → `E` 탑승 → `W` 1.5초 5.9m 이동 → `W+D` 조향 → `E` 하차·주차 → 걸어서 떨어진 뒤 `V` 재소환.

| 소환 | 주행 |
|---|---|
| ![](drawn-vehicle/s3-summoned.jpg) | ![](drawn-vehicle/s3-driving.jpg) |

### 3.4 남은 제한

- 다른 주민 화면: 저장한 탈것을 소환하면 그 몸통으로 보인다 (서버가 소환 선택을 보고 `drawn { id, dv: { id, r } }` 을 알리고, 보는 쪽이 `GET /api/v1/drawn-vehicles/{id}/shared` 로 메시 · 꾸미기를 받아 같은 섀시에 얹음). 저장 안 한 탈것은 기본 차로 보인다.
- 이 단계의 그린 탈것은 이번 판(새로고침 전)까지만 내 차다. 저장·목록에서 다시 부르기는 5단계.

## 4. 차종 · 등급 성능과 상점 (4단계)

`docs/designs/vehicle-class-and-performance-spec.md`(2판, 확정)의 §1·§3·§5.3·§7·§9 를 구현했다. **차종은 겉모습 제한이 아니라 성능 프리셋**이다:
산 모델은 그린 탈것 · 저장한 AI 차 · 기본 차 어디에나 입히고, 겉모습은 바뀌지 않는다.

### 4.1 데이터 (`V41__vehicle_models.sql`)

| 테이블 | 내용 |
|---|---|
| `vehicle_body_classes` | 5차종 기본 physics(§3.1 + `plaza` + **`durability`**) · 보너스 순서 · 잠금 능력치 |
| `vehicle_grades` | 일반 800 · 고급 1,600 · 희귀 3,200 · 최상급 6,400, 예산 `[]`·`[4,2]`·`[6,4,2]`·`[9,6,3]`, 등급색 |
| `vehicle_models` | 20개(§3.3 튜닝 · §5.4 외형). (차종, 등급) 유일 제약 없음, `starter`(open-common) 부분 유일 |
| `player_vehicle_models` | 계정 단위 소유 PK(player, model), `business_operation_id` 유일. open-common 은 행 없이 항상 보유 |
| `vehicle_instances.model_code` | 저장한 차의 성능 모델(NULL = open-common, 기존 차량 보존) |
| `coin_transactions` | `VEHICLE_MODEL_PURCHASE` 사유 추가 |

스펙과 다른 점 (이유)
- 차종 기본 성능을 `vehicle_templates` 새 행이 아니라 `vehicle_body_classes.base_physics` 에 둔다. 템플릿은 아이템 정의·GLB 검사 한도에 묶여 있어 성능만 담기에 무겁다. OPEN 값은 `seoul-car` v1 과 같다(테스트로 고정).
- **내구도**(요구사항): 차종 고정 값(OPEN 100 · KEI 85 · SEDAN 110 · SUV 130 · SPORTS 90, 등급 보너스 없음). 벽에 대고 미끄러질 때 남는 속도 `1 − 0.1 × 100/내구도`(`car.js wallSlideKeep`). 100 이면 기존과 같은 0.9.
- ~~광장 배율 `plaza`(SPORTS 0.8)는 데이터에만 있다.~~ → 로드맵 5단계에서 실제 주행에 적용(`roadPlan.surfaceKind` · `seoulMap.surfaceAt` · `carSpeedLimit({ surface })`, [`vehicle-ecosystem-progress.md` §5](vehicle-ecosystem-progress.md)).
- 거래로 산 차의 성능 규칙(§7.2 "구매자가 가진 같은 차종 최고 등급")은 단순화: 차에 적힌 모델을 **지금 주인이 가졌을 때만** 그 성능, 아니면 템플릿 기본. 성능을 거래로 살 수 없다는 §8-6 은 지킨다.

### 4.2 API (가격 · physics · 소유는 서버가 정함, 클라이언트는 모델 코드만)

| 메서드 · 경로 | 동작 | 오류 |
|---|---|---|
| `GET /api/v1/vehicle-models` | 손님도 조회. `{ dailyRoutineCoins, member, coinBalance?, models[{ modelCode, bodyClass, grade, name, price, physics, stats, appearance, owned, … }] }` | — |
| `POST /api/v1/me/vehicle-models/{code}/purchase` | 플레이어 행 잠금 → `business_operations`(`VEHICLE_MODEL_PURCHASE`) → 잔액 차감 · 원장 · 소유 한 트랜잭션. 같은 키 = 같은 응답(차감 1번) | 401 · 400 키 없음 · 404 없는/HIDDEN/RETIRED · 409 `VEHICLE_MODEL_OWNED`·`VEHICLE_MODEL_STARTER` · 422 `INSUFFICIENT_COIN` · 409 `IDEMPOTENCY_KEY_REUSED` |
| `PUT /api/v1/me/vehicles/{id}/model` | 내 저장 차에 모델 적용(겉모습 그대로) | 404 남의/없는 차 · 403 `VEHICLE_MODEL_NOT_OWNED` |
| `GET …/active-vehicle` (기존) | `vehicleTemplate.physics` 를 적용된 모델 값으로 덮고 `vehicleTemplate.model` 추가(필드 추가만) | — |

### 4.3 화면 · 주행

- 차고 **`성능 상점`** 탭(`VehicleModelShop.jsx`): 차종 탭 → 등급순 카드, 등급 배지(등급색 + 진한 남색 글자), 능력치 막대 6개(속도·가속·제동·조향·비포장·내구도, 60~170) + 지금 탈것 대비 `+n`(초록)/`−n`(주황)/`±0`, 특기 한 줄, 다음 목표 카드(§5.3 규칙 · 남은 벨 · 일과 일수), `N벨 부족` · `✓ 보유` · `사용 중`.
- 구매는 키를 모델별로 들고 있다가 결과를 모르는 실패(네트워크·5xx)면 같은 키로 재시도 → 두 번 빠지지 않음. 4xx 는 키를 버림.
- `지금 탈것에 입히기`: 그린 탈것이면 섀시에 새 physics 로 다시 얹고, 저장한 서버 차면 `PUT …/model` 후 다시 받고, 둘 다 없으면 이번 판 기본 차에만.
- 그린 탈것 완료 화면의 `성능` 선택(보유 모델만) → `🚗 섬에서 타기`.
- 서버에 못 닿으면 같은 계산식의 폴백 표(`game/vehicleModels.js`)로 둘러보기만(구매·적용 막음). 폴백 표와 V41 시드가 같은지 테스트가 SQL 을 직접 읽어 비교한다.

### 4.4 검증

- 백엔드 `VehicleModelRulesTest`(스펙 §3.3 physics · §5.3 능력치 · 튜닝 규칙) · `VehicleModelApiTest`(손님 목록 · 시드 20개 규칙 · OPEN=seoul-car · 구매 차감/원장 1건/멱등/키 재사용 거절 · 이미 보유/기본/잔액 부족/없음/숨김/401/키 없음 · 차에 적용 403/404 · 활성 차 physics 반영 · 주인 바뀌면 무효 · 마이그레이션 제약).
- 프론트 `vehicleModels.test.js`: OPEN=DEFAULT_TEMPLATE, 스펙 표, **폴백 표 = V41 시드**, 다음 목표 규칙, 능력치 차이, 내구도 0.9 유지 · 실제 `Car` 벽 긁기 비교.
- 브라우저 E2E `--member`(E2E 전용 DB, 벨만 직접 넣음): 상점 목록·다음 목표 → 못 사는 모델 `부족`·잠김 → 구매 → 서버 원장 1건 −800 → 같은 키 재전송 같은 응답·1번 차감 → 산 SPORTS 성능을 그린 탈것에 입힘(maxSpeed 12.5 · 내구도 90, 몸통 그대로) → 남의 차 적용 404.

![성능 상점](drawn-vehicle/s4-store.jpg)

## 5. 저장 (5단계)

### 5.1 데이터 (`V42__drawn_vehicles.sql`, 추가만 · 기존 데이터 이전 없음: 3단계까지 그린 탈것은 브라우저 메모리에만 있었음)

| 테이블 · 열 | 내용 |
|---|---|
| `drawn_vehicles` | 주인 · 이름(1~30자) · **원본 그림** `source_file_id`(uploaded_files, 탈것당 하나) · **생성 메시** `mesh_json` · **꾸미기** `look_json` · **성능** `model_code`(보유 모델만) · `revision` · `business_operation_id`(유일) · `deleted_at`(표시 삭제) |
| `player_drawn_vehicle_selections` | 소환해 타는 그린 탈것(플레이어당 하나). 다음 입장 때 되살림 |

- 생성 메시 문서(mesh v1, `vehicle/drawing3d/meshDoc.js`): 윤곽 다각형(덩어리 ≤4 · 점 ≤240 · 0~1) · 비율 · 영역 색(≤12, 2026-11 전 저장본은 ≤6) · 두께 영역 · 영역 번호 지도 RLE `[값, 개수, …]` · 몸통 마스크 RLE. 서버 한도 256KB, 실제 그림 수 KB.
- 원본 그림은 기존 업로드 파이프라인(presign → PUT → finalize: 매직 바이트 · 크기 · 해상도 서버 재검사, CLEAN 만)으로 올리고, 저장되면 `expires_at` 을 풀어 보관. 지우면 기한을 다시 걸어 기존 정리 작업(`RetentionCleanup`)이 지운다.

### 5.2 API (`drawnvehicle/*`, 모두 로그인 · 남의 것 404)

| 메서드 · 경로 | 동작 · 오류 |
|---|---|
| `POST /api/v1/me/drawn-vehicles` | Idempotency-Key 필수, 플레이어 행 잠금 → `business_operations`. 같은 키 = 같은 탈것 · 다른 본문 409. 검증: mesh · look(서버 `DrawnVehicleRules`, 스티커는 차 꾸미기 stock 허용 목록), 모델 보유 403, 원본 그림(내 CLEAN 업로드) 404, 같은 그림 재사용 409, 20대 한도 409 |
| `GET …` · `GET …/{id}` | 목록(요약) · 하나(메시 · 꾸미기 · 성능 physics · 원본 그림 서명 URL 5분) |
| `PUT …/{id}` | 이름 · 꾸미기 · 성능 고치기, `revision` 이 낡으면 409 `DRAWN_VEHICLE_CONFLICT`(details.revision) |
| `PUT …/{id}/active` · `GET …/active` · `DELETE …/active` | 소환 선택 · 조회(없으면 204) · 해제(서버 차를 고를 때) |
| `DELETE …/{id}` | 표시 삭제 · 선택 해제 · 원본 그림 정리 예약, 204 |

### 5.3 화면 · 복구

- 꾸미기 완료 화면: `성능` 선택 · `탈것 이름` · **`💾 저장`**(회원, 손님은 안내) · `🚗 섬에서 타기`. 저장한 탈것을 타면 서버 소환 선택에도 남는다.
- 저장 실패 복구: 올린 원본 그림 id 와 저장 키를 기억 → 결과를 모르는 실패(네트워크 · 5xx · 느린 서버)는 다시 누르면 같은 키로 이어서 저장(두 대가 생기지 않음). 본문이 바뀌면 새 키, 원본 그림을 못 찾으면 그림부터 다시.
- 불러오기 실패 복구: 저장 문서 → (깨졌으면) 원본 그림으로 다시 만들기 → (그것도 안 되면) 기본 3D 실루엣 + 안내. 저장된 꾸미기가 몸통에 안 맞으면 생성 직후 모습.
- `내 차` 탭 `내 그린 탈것`: 타기 · 꾸미기(revision 충돌이면 최신을 다시 불러와 안내) · 지우기. 입장할 때 소환 선택이 있으면 자동으로 되살림. 상점에서 성능을 바꾸면 저장된 탈것에도 반영(`PUT`).

### 5.4 검증

- 백엔드 `DrawnVehicleRulesTest`(mesh 범위 · RLE 합/값 · 크기 · 모르는 키 · look 허용 목록 · 한도) · `DrawnVehicleApiTest`(저장 · 불러오기 · 원본 보관, 같은 키 1대 · 키 재사용 409 · 같은 그림 409, 깨진 메시 · 위험 스티커 400 · 미보유 403 · 남의 원본 404 · 키 없음 400 · 401, 남의 것 읽기/고치기/고르기/지우기 404, revision 충돌 409, 선택 · 해제 · 삭제 · 정리 예약, 20대 한도).
- 프론트 `drawnMeshDoc.test.js`: RLE 왕복, 저장 → 불러오기 같은 몸통(서버 한도 안), 꾸미기 재적용 · 안 맞으면 기본, 복구 사다리(문서 → 원본 → 기본 실루엣).
- 브라우저 E2E `--member`(전체 흐름 36/36): 그리기 → 3D → 꾸미기 → 타기 → 상점 구매 · 성능 입히기 → 다시 그려 저장(느린 서버에서 재시도해도 1대) → 타기(서버 선택) → **새로고침 후 자동 복원 · V 소환** → 목록 `타는 중` → 지우기(선택 해제 · 원본 정리 예약 · 원래 차로).

| 저장 | 새로고침 후 복원 | 목록 |
|---|---|---|
| ![](drawn-vehicle/s5-saved.jpg) | ![](drawn-vehicle/s5-restored.jpg) | ![](drawn-vehicle/s5-list.jpg) |

### 5.5 남은 제한

- 다른 주민 화면: 저장 · 소환한 그린 탈것은 그 몸통으로 보인다 (꾸미기를 고치면 revision 이 올라 다시 받음). 저장 안 한 탈것 · 카트 레이스는 아직 기본 차.
- 그린 탈것은 개인 거래 대상이 아니다.
