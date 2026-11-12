# 모드별 기준선 요약 (자동 생성 — baseline.mjs summarize)

분모 = 결과가 있는 expected=pass 줄. template fallback 은 서비스 성공이지만 Hunyuan 본체 성공에 넣지 않음.

| 지표 | 게임 디자인 (GAME_DESIGN) | 실사 사진 (REALISTIC_PHOTO) |
|---|---|---|
| manifest 샘플 (목표 대상) | 5 (0) | 5 (0) |
| 측정됨 / 결과 없음 | 5 / 0 | 5 / 0 |
| 첫 시도 성공 | 5/5 (100.0%) | 5/5 (100.0%) |
| 최종 서비스 성공 | 5/5 (100.0%) | 5/5 (100.0%) |
| Hunyuan 본체 사용 | 4/5 (80.0%) | 5/5 (100.0%) |
| 템플릿 fallback | 1/5 (20.0%) | 0/5 (0.0%) |
| 실패 | 0/5 (0.0%) | 0/5 (0.0%) |
| 재시도 | 0/5 (0.0%) | 0/5 (0.0%) |
| 생성 p50 / p95 / max (s) | 49.7 / 98.3 / 98.3 (n=5) | 51.5 / 59.9 / 59.9 (n=5) |
| warm p50 / p95 (s) | 47.7 / 51.5 (n=4) | 51.5 / 59.9 (n=5) |
| cold (s) | 98.3 (n=1) | - |
| GLB 평균 크기 / 평균 face | 931070 B / 36826 | 961220 B / 40000 |
| GLB 구조 검증 | 5/5 (100.0%) | 5/5 (100.0%) |
| 대칭 통과 | 5/5 (100.0%) | 5/5 (100.0%) |
| 휠 마스크 ok (모델 본체 중) | 2/4 (50.0%) | 0/5 (0.0%) |
| 품질 실패 사유 (fallback) | TOO_THIN×1 | - |
| 오류 코드 (실패) | - | - |
| 실패 입력 거절 | 0/0 - | 0/0 - |
| GPU 최대 메모리 / 평균 사용률 (GPU 전체) | 5821 MiB / 71.5% | 5892 MiB / 64.4% |
| 사람 평가 | 미측정 | 미측정 |
| **합격선 판정** | **INCOMPLETE** | **INCOMPLETE** |

## 합격선 항목별

| 모드 | 항목 | 상태 | 값 | 기준 |
|---|---|---|---|---|
| GAME_DESIGN | samples | INSUFFICIENT | {"measured":5,"targetEligible":0} | >= 30 |
| GAME_DESIGN | raters | INSUFFICIENT | {"ratedSamples":0,"minRatersPerSample":0} | >= 3 |
| GAME_DESIGN | satisfiedShare | NOT_MEASURED | null | >= 0.8 |
| GAME_DESIGN | meanOverall | NOT_MEASURED | null | >= 4 |
| GAME_DESIGN | criticalShare | NOT_MEASURED | null | < 0.1 |
| GAME_DESIGN | failureRate | PASS | 0 | < 0.05 |
| GAME_DESIGN | warmP95Sec | PASS | 51.5 | <= 120 |
| GAME_DESIGN | glbStructure | PASS | 1 | = 1.0 |
| GAME_DESIGN | templateFallback | REPORTED | 0.2 | 공개만 (합격 조건 아님) |
| REALISTIC_PHOTO | samples | INSUFFICIENT | {"measured":5,"targetEligible":0} | >= 30 |
| REALISTIC_PHOTO | raters | INSUFFICIENT | {"ratedSamples":0,"minRatersPerSample":0} | >= 3 |
| REALISTIC_PHOTO | satisfiedShare | NOT_MEASURED | null | >= 0.8 |
| REALISTIC_PHOTO | meanOverall | NOT_MEASURED | null | >= 4 |
| REALISTIC_PHOTO | criticalShare | NOT_MEASURED | null | < 0.1 |
| REALISTIC_PHOTO | failureRate | PASS | 0 | < 0.05 |
| REALISTIC_PHOTO | warmP95Sec | PASS | 59.9 | <= 120 |
| REALISTIC_PHOTO | glbStructure | PASS | 1 | = 1.0 |
| REALISTIC_PHOTO | templateFallback | REPORTED | 0 | 공개만 (합격 조건 아님) |

제외한 줄 10개 (작업 미접수 · fake · provider 불명 · manifest 밖): NOT_SUBMITTED_ERROR×10
