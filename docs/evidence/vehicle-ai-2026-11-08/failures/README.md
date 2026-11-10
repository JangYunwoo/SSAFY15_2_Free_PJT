# 실패 · 대체 · 판정 미스 (2026-11-08)

원본 줄: [failures.json](failures.json) (실행 · sampleId · jobId · 오류 코드 · 문구 · 품질 실패 · viewCheck). 실패한 실행도 지우지 않았다.

| 무엇 | 어디서 | 원인 | 처리 |
|---|---|---|---|
| 공유 5건 409 VEHICLE_GRADE_LIMIT | regression-run-1 | 기본 등급 탈것 5대 제한 (제품 규칙) | 도구가 확인한 차를 지움 → run-2 부터 10/10 |
| 실사진 9장 템플릿 대체 (SILHOUETTE_MISMATCH) | realworld-run-1 | 흰 판 없는 사진의 그림 윤곽 = 화면 전체 (drawingFill 1.0) | 품질 검사 v2 (`9980f57c2`) → 모델 4/10 |
| B-real-c07 OUTPUT_BOUNDS_INVALID (heightM=2.828) | realworld-run-1/2 | 짧고 높은 차를 4.3 m 로 늘림 | OUT_OF_BOUNDS 대체 (`9816cb560`) → run-3 성공 |
| C-bad-cropped 통과 | pairs-run-1 | 경계 색 모델 보류 규칙이 꽉 찬 잘린 사진도 보류 | U2Net 분할 (`746a3e520`) → 거절 |
| C-real-bad-diffcar-1/2 통과 | pairs-run-1..3 | 비율 비슷한 고전 세단 · 평균 색 비교 약함 | 남은 위험 (README §4) |
| 공유 1건 섬 `welcome` 시간 초과 | realworld-run-2 | 미확인 (B 접속은 됨, 8 s 뒤 재시도 정상) | 남은 위험 |
| 템플릿 대체 (TOO_THIN · TOO_WIDE · NO_WHEELS · TOO_TALL) | 여러 실행 | 모델 몸통이 품질 검사 불통 — 설계대로 대체 | 성공으로 세되 모델 본체에서 뺌 |

## 재현

1. README 의 명령으로 8091 백엔드 (local 프로필 · GPU) 를 띄운다.
2. `dataset-manifest.json` 의 sha256 과 같은 이미지를 `<data>` 에 둔다 (A 는 `assets/test/hunyuan-10`, B · C 실사진은 manifest 의 Commons 주소, C 렌더는 `render_view_pairs.py`).
3. `node tools/hunyuan-e2e.mjs --manifest <data>/setB.json --root <data> --share all --run-id <새 id> ...`
4. 한 작업의 전체 품질 보고: `docker exec seoulisland-postgres psql -U seoulisland -d seoulisland_v1108 -Atc "select validation_report_json from generation_artifacts where generation_job_id='<jobId>'"`
