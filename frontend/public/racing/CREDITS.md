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

레이싱 리그 골드 GT4 · 플래티넘 GT3 차(1025 #5) — 외부 모델 없음. `src/racing/vehicle/catalog/ParametricCarVisual.ts` 가
코드로 만든 모양(클래스마다 앞 엔진 · 롱 보닛 GT · 미드십 · 리어 엔진 중 3가지)이고, 이름(스트라다 GT4 · 코르사 GT3 …)은
실제 차를 떠올리게 하는 가상 이름이다. 실제 브랜드 로고 · 차 이름은 쓰지 않는다.
CC0 / CC-BY GT 모델을 들여오면 여기에 F1 모델처럼 출처 · 작가 · 라이선스 · 변경 내용을 적는다.
