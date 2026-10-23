# 레이싱 리그 엔진 (`src/racing`)

설계: [`docs/designs/racing-league.md`](../../../docs/designs/racing-league.md)

- F1 레포(`github.com/jngbnss/f1`, 커밋 `293e417`, 같은 작성자)의 `src/` 에서 헤드리스 레이스에 필요한 모듈만 그대로 옮겼다(0a 단계). 폴더 구조도 원본과 같다 — 원본과 비교 · 동기화하기 쉽게.
  - `physics/` Rapier 래퍼 · `vehicle/` 차 물리 · 스펙 → 물리 · 외형 · `race/` AI · 레이스 진행 · `world/` 서킷 · 레이싱 라인 · `performance/` 그래픽 수준
- 아직 섬 게임에서 쓰지 않는다. 화면은 0b, 레이싱 센터 입구는 1 단계.
- 서킷 데이터: `world/tracks/data/Monza.csv`(TUMFTM racetrack-database, LGPL-3.0), `Monza_mintime.json`(F1 레포에서 계산).
- 스모크: `npm run racing:smoke` — 화면 없이 F1 차 + AI 3대 몬차 3랩 완주. `-- --f1 <F1 레포>` 로 원본과 같은 레이스를 돌려 결과를 비교한다.
