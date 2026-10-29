# 레이싱 리그 에셋 출처

F1 레포(`github.com/jngbnss/f1`, 커밋 `293e417`)의 `public/` 에서 옮긴 것.

- `models/f1-2026.glb` — "F1 2026 concept (polygon model)" by **Qvist_designs**
  (https://sketchfab.com/3d-models/f1-2026-concept-polygon-model-ea3bde709b1e4dc9b0ec8557d106ed42),
  **CC-BY-4.0** (http://creativecommons.org/licenses/by/4.0/).
  변경: 단순화(LOD 2개), 차체 · 바퀴 분리, 도색 영역 재지정(F1 레포 `scripts/build-f1-model.ts`). 팀 · 스폰서 로고 없음.
- `audio/engine_loop.wav` — "Racing car engine sound loops" (loop_0) by **domasx2**,
  https://opengameart.org/node/5633 — **CC0**.
- `hdri/kloofendal_38d_partly_cloudy_puresky_2k.exr` — [Poly Haven](https://polyhaven.com) — **CC0**.

서킷 데이터(`src/racing/world/tracks/data/`, F1 서킷 24곳): 중심선 · 폭 TUMFTM racetrack-database(**LGPL-3.0**),
일부(제다 · 모나코 등)는 OpenStreetMap 에서 만든 중심선, 주변 건물 · 숲 © OpenStreetMap contributors(**ODbL**).
자세한 출처: `src/racing/world/tracks/data/README.md`.

서울 실제 코스(`shared/racing-tracks/seoul-*.json`, 3b): 코스 중심선 · 주변 건물 · 숲 · 길은
© OpenStreetMap contributors, **ODbL 1.0** (https://www.openstreetmap.org/copyright) 의 실제 도로에서 만든 파생 데이터 —
같은 ODbL 조건으로 배포한다. 만드는 법: `npm run racing:seoul` (Overpass API).

F1 레포 `public/audio/b206/*`(재배포 불가 음성 팩)은 옮기지 않는다.

## 레이싱 리그 골드 GT4 · 플래티넘 GT3 차체 (1025 #5)

`models/gt/*.glb` — Sketchfab 의 아래 모델, 모두 **CC-BY-4.0** (http://creativecommons.org/licenses/by/4.0/).
게임 안 이름(스트라다 GT4 · 코르사 GT3 …)은 가상 이름이고 실제 차 이름 · 브랜드 로고는 쓰지 않는다
(레이스 화면 출처 줄 · 휴대폰 설정 '레이싱 차 모델'에는 작가 · 라이선스만, 원래 제목은 여기에).
투어링(골드) · GT3(플래티넘) · F1(다이아)은 레이스 중에도 이 모델로 달린다 (Z 카트만 섬 카트 차체 · 섬 그림체 맵).

| 파일 (게임 이름) | 원본 제목 · 작가 · 주소 |
|---|---|
| `gt4-strada.glb` (스트라다 GT4) | "2018 BMW M4 F82 GT4" by **ddiaz-design** — https://sketchfab.com/3d-models/2018-bmw-m4-f82-gt4-950f5b87902643a3b6127b639c4ef937 |
| `gt4-media.glb` (메디아 GT4) | "2022 Lotus Emira GT4" by **kaleemullah550** — https://sketchfab.com/3d-models/2022-lotus-emira-gt4-440775785e97483ebe7f34ceb9d63794 |
| `gt4-gran.glb` (그란투어 GT4) | "2017 Mercedes-AMG GT4 (C190)" by **supercarmodels** — https://sketchfab.com/3d-models/2017-mercedes-amg-gt4-c190-9ba52d25081548faa649c2769e507eb5 |
| `gt3-corsa.glb` (코르사 GT3) | "2018 Ferrari 488 GT3" by **ddiaz-design** — https://sketchfab.com/3d-models/2018-ferrari-488-gt3-bb14ee3833564f349a317d704a506cd3 |
| `gt3-centro.glb` (첸트로 GT3) | "2015 McLaren 650S GT3" by **ddiaz-design** — https://sketchfab.com/3d-models/2015-mclaren-650s-gt3-c6d6a85596404133ab8eb2201d1b9bb4 |
| `gt3-boxer.glb` (복서 GT3 R) | "2015 Lamborghini Huracan GT3 Racecar" by **ddiaz-design** — https://sketchfab.com/3d-models/2015-lamborghini-huracan-gt3-racecar-3e229d0e0f1a43bfa33748c485e56939 |

변경(`assets/vehicles/sources/racing-gt/prep-racing-gt.mjs` → `frontend/scripts/build-racing-gt.mjs`):
실내 · 핸들 · 휠 · 타이어 · 브레이크 · 서스펜션을 빼고, 엠블럼 · 배지 · 데칼 메시와 모든 텍스처(로고 · 번호 · 스폰서)를 버림
(그란투어 GT4 는 그릴 가운데 엠블럼도 잘라 냄). 칠할 자리(차체 · 보조색 · 몰딩 · 유리 · 앞등 · 뒷등)로 다시 나눠 단색으로,
삼각형을 줄여(가까이 약 13.5k · 멀리 약 3.6k) LOD 2개, 레이싱 GT 바퀴 자리(휠베이스 · 트레드 · 타이어 반지름)에 맞춰 축마다 크기 조절.
바퀴는 게임의 레이싱 바퀴를 쓴다. 모델을 받기 전 · 못 받았을 때는 `src/racing/vehicle/catalog/ParametricCarVisual.ts` 가 코드로 만든 모양.
