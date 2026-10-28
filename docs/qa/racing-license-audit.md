# 레이싱 · F1 외부 코드 · 에셋 라이선스 점검 (레이싱 경험 4단계, 2026-10-26)

레이싱 센터 · F1 GP 페이지(`frontend/src/racing/**`, `frontend/public/racing/**`, `frontend/public/f1/**`, `shared/racing-tracks/**`)에
들어간 외부 코드 · 모델 · 텍스처 · 소리 · 트랙 데이터를 다시 확인했다. 원본 표는 `docs/designs/racing-league.md` 10장,
제품 안 표기는 레이스 HUD 크레딧 줄(`core/RacingSession.ts` · `f1gp/core/Game.ts`)과 `public/racing/CREDITS.md` · `public/f1/*/CREDITS.md`.

## 이번에 고친 것

| 문제 | 조치 |
|---|---|
| F1 차 표시 이름이 실제 팀 (Ferrari · Mercedes · Red Bull …) | 자체 팀 이름으로 (한강 레이싱 · 남산 모터스 · 관악 레이싱 · 노을 레이싱 · 숲 그랑프리 · 파도 레이싱 · 청계 레이싱 · 서울숲 주니어 · 광화문 레이싱 · 잠실 레이싱). 내부 id(`f1-ferrari` …)는 기록 · 분배 키라 그대로 |
| F1 리버리에 실제 팀 이름을 칠함 (FERRARI …) · 실제 선수 번호 | 자체 이름(HANGANG …) · 번호 2~21 (`vehicle/cars/F1Livery.ts`, `f1gp/vehicle/cars/F1Livery.ts`) |
| F1 GP 선수 = 실제 2026 선수 이름 · 번호 · 약칭 | 서울섬 주민 이름 · 자체 약칭 · 번호 (`f1gp/race/Drivers.ts`) |
| F1 GP 메뉴 차 사진(`public/f1/menu/cars/*.webp`)에 실제 팀 이름 | 게임 안 촬영(`f1gp/ui/CarShot.ts`)으로 자체 리버리 사진을 다시 찍음 |
| 연습용 차 이름 '연습용 AMG GT' | '연습용 GT' |

## 그대로 써도 되는 것 (라이선스 확인)

| 대상 | 출처 · 저작자 | 라이선스 | 상업 · 수정 · 재배포 | 표기 |
|---|---|---|---|---|
| F1 차 GLB (`public/racing/models/f1-2026.glb` 외 2) | Sketchfab "F1 2026 concept", Qvist_designs | CC-BY-4.0 | 가능 · 가능 · 가능 | HUD 크레딧 · CREDITS.md |
| GT4 · GT3 차체 GLB 6개 (`public/racing/models/gt/`) | Sketchfab ddiaz-design · kaleemullah550 · supercarmodels | CC-BY-4.0 | 가능 · 가능 · 가능 | HUD 크레딧 (원 제목은 상표가 들어 있어 뺌) |
| 엔진 소리 | opengameart.org/node/5633, domasx2 | CC0 | 가능 | 의무 없음 |
| HDRI · PBR 텍스처 | Poly Haven | CC0 | 가능 | 의무 없음 |
| 팀 라디오 음성 | Kokoro-82M(Apache-2.0) · MeloTTS(MIT)로 생성 | 생성물 | 가능 | CREDITS |
| 서울 코스 · OSM 서킷 · 건물 | © OpenStreetMap contributors | ODbL 1.0 | 가능 (파생 DB 동일 조건) | HUD · 파일마다 `attribution` |
| 고도 · 위성 | Copernicus GLO-30 · EOxCloudless 2016 | Copernicus · CC-BY-4.0 | 가능 | F1 GP 메뉴 메모 |
| 레이싱 속 사람 · 차고 · 패독 · 카트 차체 | 이 저장소(서울섬 주민 · `game/vehicleChassis.js` 기본 카트 · 자체 저폴리 모양) | 자체 | — | — |

## 사람이 정해야 하는 것 (UNKNOWN · 조치 필요)

1. ~~**F1 레포 이식 코드**~~ → **해결 (2026-10-26)**: 원본 `github.com/jngbnss/f1` @293e417 주인(jngbnss, 팀원)이 MIT 로 쓰는 데 동의. `frontend/src/racing/LICENSE-f1-origin.md` 에 출처 · MIT 전문. 원본 레포에도 LICENSE 를 넣어 두면 좋다.
2. ~~TUMFTM LGPL 전문~~ · ~~`sky_2k.exr`~~ → **해결 (7단계)**: `public/licenses/LGPL-3.0.txt` · `GPL-3.0.txt`, 하늘은 Poly Haven CC0 kloofendal_38d (`public/f1/hdri/CREDITS.md`). 아래 2 · 3 은 기록으로 남김.
2. **TUMFTM 서킷 중심선** (LGPL-3.0): 출처 표기는 있지만 LGPL-3.0 · GPL-3.0 전문이 저장소에 없다. 다듬은 파일(Silverstone · Budapest · Austin · Zandvoort · Spielberg)과 그로부터 계산한 `*_mintime.json` · `*_teamlines.json` 은 "수정본" 표시가 필요하다. 전문 파일 추가는 원문을 그대로 받아야 해서 이번 MR 에 넣지 않았다.
3. **`public/f1/hdri/sky_2k.exr`**: 출처 · 라이선스 기록 없음 (`f1gp/world/themes.ts` 에서 씀). 출처를 찾거나 Poly Haven CC0 HDRI 로 바꿔야 한다.
4. **GT GLB 6개**: 라이선스는 CC-BY 지만 실제 차(BMW M4 · Lotus Emira · AMG GT4 · Ferrari 488 · McLaren 650S · Huracán)를 본뜬 모양이라 상표 · 디자인(트레이드 드레스) 위험이 남는다. 배지 · 이름은 이미 뺐다. 출시 판단 필요.
5. F1 서킷 실제 이름(Monza · Spa …) 사용: 지명 · 시설 이름이라 일반적으로 허용되지만, "공식 · 제휴 아님" 문구가 제품 안에는 없다 (README 에만).

## 확인 방법

- `grep -rn -E "'(Ferrari|Mercedes|Red Bull|McLaren|Aston Martin|Alpine|Williams|Racing Bulls|Haas|Audi)'" frontend/src/racing` → 표시 이름 없음 (코드 주석 · 관중 응원색 내부 id 만)
- F1 GP 메뉴 사진은 `public/f1/menu/cars/*.webp` 를 열어 자체 이름 · 번호인지 본다.
