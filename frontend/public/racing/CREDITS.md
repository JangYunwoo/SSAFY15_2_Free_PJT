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
