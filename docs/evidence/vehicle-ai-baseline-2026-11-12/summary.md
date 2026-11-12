# 모드별 기준선 요약 (자동 생성 — baseline.mjs summarize)

분모 = 결과가 있는 expected=pass 줄. template fallback 은 서비스 성공이지만 Hunyuan 본체 성공에 넣지 않음.

| 지표 | 게임 디자인 (GAME_DESIGN) | 실사 사진 (REALISTIC_PHOTO) |
|---|---|---|
| manifest 샘플 (목표 대상) | 8 (3) | 14 (9) |
| 측정됨 / 결과 없음 | 8 / 0 | 14 / 0 |
| 첫 시도 성공 | 8/8 (100.0%) | 13/13 (100.0%) |
| 최종 서비스 성공 | 8/8 (100.0%) | 13/13 (100.0%) |
| Hunyuan 본체 사용 | 4/8 (50.0%) | 11/13 (84.6%) |
| 템플릿 fallback | 4/8 (50.0%) | 2/13 (15.4%) |
| 실패 | 0/8 (0.0%) | 0/13 (0.0%) |
| 재시도 | 0/8 (0.0%) | 0/13 (0.0%) |
| 생성 p50 / p95 / max (s) | 49.3 / 98.3 / 98.3 (n=8) | 51.3 / 91 / 91 (n=13) |
| warm p50 / p95 (s) | 49.3 / 59.6 (n=7) | 47.7 / 59.9 (n=12) |
| cold (s) | 98.3 (n=1) | 91 (n=1) |
| GLB 평균 크기 / 평균 face | 825543 B / 32064 | 925074 B / 37558 |
| GLB 구조 검증 | 8/8 (100.0%) | 13/13 (100.0%) |
| 대칭 통과 | 8/8 (100.0%) | 13/13 (100.0%) |
| 휠 마스크 ok (모델 본체 중) | 2/4 (50.0%) | 2/11 (18.2%) |
| 품질 실패 사유 (fallback) | TOO_THIN×1 TOO_TALL×2 NO_WHEELS×2 | TOO_WIDE×1 OUT_OF_BOUNDS×1 |
| 오류 코드 (실패) | - | - |
| 실패 입력 거절 | 0/0 - | 0/1 - · **잘못 통과: P-cms-fail-diffcar** |
| GPU 최대 메모리 / 평균 사용률 (GPU 전체) | 5865 MiB / 62.3% | 5892 MiB / 53.6% |
| 사람 평가 | 미측정 | 미측정 |
| **합격선 판정** | **INCOMPLETE** | **INCOMPLETE** |

## 모드 × 출처

| 모드 | 출처 | 샘플 | 서비스 성공 | Hunyuan 본체 | 템플릿 fallback | warm p50 / p95 (s) | 품질 실패 사유 | 실패 입력 |
|---|---|---:|---|---|---|---|---|---|
| GAME_DESIGN | synthetic | 5 | 5/5 (100.0%) | 4/5 (80.0%) | 1/5 (20.0%) | 47.7 / 51.5 | TOO_THIN×1 | - |
| GAME_DESIGN | licensed-public | 3 | 3/3 (100.0%) | 0/3 (0.0%) | 3/3 (100.0%) | 49.3 / 59.6 | TOO_TALL×2 NO_WHEELS×2 | - |
| REALISTIC_PHOTO | synthetic | 5 | 5/5 (100.0%) | 5/5 (100.0%) | 0/5 (0.0%) | 51.5 / 59.9 | - | - |
| REALISTIC_PHOTO | licensed-public | 9 | 8/8 (100.0%) | 6/8 (75.0%) | 2/8 (25.0%) | 47.4 / 53.4 | TOO_WIDE×1 OUT_OF_BOUNDS×1 | 0/1 거절 |

## 합격선 항목별

| 모드 | 항목 | 상태 | 값 | 기준 |
|---|---|---|---|---|
| GAME_DESIGN | samples | INSUFFICIENT | {"measured":8,"targetEligible":3} | >= 30 |
| GAME_DESIGN | raters | INSUFFICIENT | {"ratedSamples":0,"minRatersPerSample":0} | >= 3 |
| GAME_DESIGN | satisfiedShare | NOT_MEASURED | null | >= 0.8 |
| GAME_DESIGN | meanOverall | NOT_MEASURED | null | >= 4 |
| GAME_DESIGN | criticalShare | NOT_MEASURED | null | < 0.1 |
| GAME_DESIGN | failureRate | PASS | 0 | < 0.05 |
| GAME_DESIGN | warmP95Sec | PASS | 59.6 | <= 120 |
| GAME_DESIGN | glbStructure | PASS | 1 | = 1.0 |
| GAME_DESIGN | templateFallback | REPORTED | 0.5 | 공개만 (합격 조건 아님) |
| REALISTIC_PHOTO | samples | INSUFFICIENT | {"measured":13,"targetEligible":9} | >= 30 |
| REALISTIC_PHOTO | raters | INSUFFICIENT | {"ratedSamples":0,"minRatersPerSample":0} | >= 3 |
| REALISTIC_PHOTO | satisfiedShare | NOT_MEASURED | null | >= 0.8 |
| REALISTIC_PHOTO | meanOverall | NOT_MEASURED | null | >= 4 |
| REALISTIC_PHOTO | criticalShare | NOT_MEASURED | null | < 0.1 |
| REALISTIC_PHOTO | failureRate | PASS | 0 | < 0.05 |
| REALISTIC_PHOTO | warmP95Sec | PASS | 59.9 | <= 120 |
| REALISTIC_PHOTO | glbStructure | PASS | 1 | = 1.0 |
| REALISTIC_PHOTO | templateFallback | REPORTED | 0.1538 | 공개만 (합격 조건 아님) |

제외한 줄 10개 (작업 미접수 · fake · provider 불명 · manifest 밖): NOT_SUBMITTED_ERROR×10
