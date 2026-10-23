# 실제 차 모델 점검 (1단계: 지금 상태)

- 날짜: 2026-10-23 · 기준: main `e044c67` (V72 슈퍼카 3종 · 일상 차 실제 모델 포함)
- 환경: QA 전용 백엔드 18080 · 일회용 Postgres 컨테이너 · QA 전용 S3 mock 버킷 (개발 DB · 버킷은 안 건드림, 띄우는 법은 `vehicle-release-report.md` 7절)
- 실행: `node scripts/real-car-browser.mjs --db-container <QA Postgres 컨테이너>` (Chrome 두 개 = 계정 두 개)

## 결과

| 점검 | 결과 | 비고 |
|---|---|---|
| 실제 차 모델 8대를 다 받아 둠 | 통과 | 차종 기본 5 + 슈퍼카 3 |
| 상점: 차종 칸마다 모델 카드 · 슈퍼카 칸 | 통과 | 오픈카 ~ 스포츠카 4등급씩 · 슈퍼카 3대 |
| 사서 입히기 (A 실버 GT · B 로쏘 V12) | 통과 | 내 차 차체 `realModel` = 산 모델 |
| 운전 (V 부르기 → E 타기 → W) | 통과 | 2.5초에 약 6.8 m |
| 두 브라우저: 서로 상대 차가 같은 모델 | 통과 | A 화면 B = rosso-v12 · B 화면 A = silver-gt |
| 래핑: 꾸미기 저장 · 편집기 · 섬 | 통과 | 저장 · 장착 · 섬 반영은 됨 |
| **래핑: 옆면 마스크가 실제 차와 맞음 (IoU ≥ 0.9)** | **실패** | 아래 |

## 발견한 문제

1. **꾸미기 옆면 템플릿이 예전 박스 차체 모양이다.**
   편집기 2D 화면 · 스티커 맞춤 검사(`decalFit`) · 서버 검사(`ChassisFit`) · 3D 스티커 면이 남길 칸(body 마스크)이
   모두 `chassisSideRegions`(박스 조각)에서 나온다. 섬에서 보이는 차는 실제 차 모델이라 모양이 다르다.
   옆에서 8 px 간격으로 실제 차 칠하는 면(body · secondary)에 레이를 쏴 body 마스크와 비교한 값:

   | 모델 | 차종 | IoU | 마스크 중 차에 없는 곳 | 차 중 마스크 밖 |
   |---|---|---|---|---|
   | city-roadster | OPEN | 0.524 | 17.5% | 41.1% |
   | sports-coupe | SPORTS | 0.489 | 24.3% | 42.0% |
   | rosso-v12 | SPORTS | 0.402 | 30.9% | 50.9% |
   | silver-gt | SPORTS | 0.395 | 34.6% | 50.0% |
   | volt-wedge | SPORTS | 0.322 | 57.3% | 43.2% |
   | city-hatch | KEI | 0.255 | 63.5% | 54.3% |
   | city-sedan | SEDAN | 0.228 | 65.5% | 59.9% |

   - 편집기에서 보이는 곳에 붙인 스티커가 3D 에서 잘리거나(레이가 빗나간 칸은 조용히 버림) 창 · 등 위에 그려진다.
   - 실제 차에서 칠할 수 있는 면의 절반 가까이는 스티커를 붙일 수 없다.
   - 슈퍼카 3종은 차체가 서로 다른데 모두 같은 SPORTS 박스 영역으로 검사된다.
   - 스크린샷: `screenshots/real-car-04-wrap-editor.png` (편집기: 박스 윤곽 · 큰 바퀴) · `screenshots/real-car-05-wrap-island.png` (섬: 실버 GT)

그 밖에 기능 문제는 찾지 못했다. → 2단계에서 실제 차 차체로 옆면 영역을 다시 만든다.

## 테스트

- `cd frontend && npm test` → 854 통과 · 0 실패
- `cd frontend && npx vite build` → 성공
- 백엔드: 이번 변경 없음 (스크립트 · 문서만)

# 2단계: 래핑(스티커 면)을 실제 차 모양에 맞춤

- 옆면 영역을 차체 GLB 에서 뽑는다 (`frontend/src/vehicle/chassisSides.js` `realSideRegions`): 옆에서 본 정사영 깊이 버퍼로
  픽셀마다 가장 바깥에 보이는 조각(차체색 · 보조색 · 몰딩 · 창 · 등)을 고르고, 왼쪽 · 오른쪽 면을 합친다 (어느 면에서도 안 가리게).
  영역 모양은 `runs`(행마다 [x0, x1) 픽셀 구간). 바퀴 아치 · 범퍼 띠는 예전과 같은 식으로 GLB 바퀴 자리에서.
- 편집기 2D · 스티커 맞춤(`decalFit`) · 3D 스티커 면 · cache PNG 합성이 모두 그 모델 템플릿을 쓴다
  (모델을 못 받았으면 예전 박스 템플릿 → 노드 테스트는 예전 그대로).
- 계약: `chassis-sides.v2.json`(v1 박스 + `models` + `classDefault`) · `chassis-fit-cases.v2.json`. v1 파일은 그대로 둔다.
  서버 `ChassisFit` · worker `design.py` 는 v2 를 읽는다. 판정 모델 = 성능 모델 `appearance.realModel`, 없으면 차종 기본 모델.
- cache PNG 에 `real_model` 을 남겨 다른 주민에게는 지금 모델로 합성한 것만 보낸다 (없는 예전 행은 같은 차종이면 그대로).
- 기존 꾸미기: 문서(seoul-car v1 캔버스 좌표)는 그대로 열린다. 이미 장착된 것은 그대로 타고, 새로 저장 · 장착 · 모델 적용할 때만 서버가 검사한다.

## 결과

| 점검 | 1단계 | 2단계 |
|---|---|---|
| 브라우저 점검 (`real-car-browser.mjs`) | 6 / 7 | **7 / 7** |
| 마스크 중 실제 차 칠하는 면이 아닌 곳 (최악) | 65.5% (city-sedan) | **1.0%** (city-hatch) |

| 모델 | 마스크 중 차에 없는 곳 | 차 중 마스크 밖 (바퀴 아치 · 범퍼 · 등 보호 구역) |
|---|---|---|
| sports-coupe | 0.2% | 7.2% |
| silver-gt | 0.4% | 21.0% |
| rosso-v12 | 0.6% | 22.9% |
| volt-wedge | 0.6% | 17.9% |
| city-roadster | 0.3% | 5.8% |
| city-hatch | 1.0% | 19.5% |
| city-sedan | 0.8% | 19.7% |
| city-suv | 0.3% | 18.6% |

- 스크린샷(2단계로 다시 찍음): `screenshots/real-car-04-wrap-editor.png` (편집기: 실버 GT 윤곽 · 창 · 등) · `screenshots/real-car-05-wrap-island.png` (섬: 실버 GT 옆면 별 스티커)
