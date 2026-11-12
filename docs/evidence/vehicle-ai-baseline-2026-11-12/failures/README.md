# 실패 · 대체 · 잘못 통과 (2026-11-12 기준선)

원본 줄: [failures.json](failures.json) (`baseline.mjs summarize` 가 만듦 — 작업 실패 · 템플릿 fallback · 실패 입력이 통과한 경우).

| 무엇 | 어디서 | 원인 (관찰) | 처리 |
|---|---|---|---|
| **`P-cms-fail-diffcar` 잘못 통과** | baseline-run-3 | 정면 Nash 600 (`pair-s2-03`) + 옆 Rambler (`pair-s4-03`). `viewCheck.passed=true` → 두 차가 합쳐진 Hunyuan 몸통. 11-08 pairs-run-1..3 의 `C-real-bad-diffcar-1` 과 같은 입력 · 같은 GLB (알려진 판정 미스 재현) | 후속 이슈 후보. 고치지 않음 |
| `G-syn-outline` 템플릿 (`TOO_THIN`) | baseline-run-2 | 선만 있는 옆모습 (11-08 regression-run-4 와 GLB 바이트 동일) | 서비스 성공 · Hunyuan 본체에서 뺌 |
| `G-cms-c09` 템플릿 (`TOO_TALL` · `NO_WHEELS`) | baseline-run-3 | 비스듬한 앞모습 연필 스케치 | 〃 |
| `G-cms-c10` 템플릿 (`NO_WHEELS`) | baseline-run-3 | 정면 스케치 | 〃 |
| `G-cms-c11` 템플릿 (`TOO_TALL`) | baseline-run-3 | 뒷모습 스케치 (11-08 은 입력 바이트가 달라 `TOO_TALL+TOO_WIDE+NO_WHEELS`) | 〃 |
| `P-cms-c08` 템플릿 (`TOO_WIDE`) | baseline-run-3 | 1953 왜건 옆 사진 (11-08 과 같음) | 〃 |
| `P-cms-c07` 템플릿 (`OUT_OF_BOUNDS`) | baseline-run-3 | 짧고 높은 스마트 포투 → 4.3 m 로 늘리면 높이 한도 초과 (11-08 과 같음) | 〃 |
| 업로드 PUT 404 ×10 | baseline-run-1 | 로컬 오브젝트 스토리지 버킷 없음 (환경) | 작업 접수 전 → `NOT_SUBMITTED_ERROR` 로 제외. `docker start -a seoulisland-objectstorage-init` 후 run-2 |

작업 실패 · 재시도 · 시간 초과 · 입력 오류 코드: **0**.

템플릿 결과 5개(Commons)는 같은 상자형 차(24,128 face · 649,664 B)에 사진/종이 전체(배경 포함)가 디자인으로 칠해져 나온다 — README 11 절 2번.

## 재현

1. [../README.md](../README.md) 15 절 명령으로 8091 백엔드(local · GPU 워커)를 띄운다.
2. `node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json --root <data> --sample-ids P-cms-fail-diffcar --share none --out <tmp>.json`
   → 같은 입력(sha256 대조) · 같은 코드면 seed · buildId · GLB 가 baseline-run-3 과 같고 `status=SUCCEEDED` (기대 `INPUT_VIEW_MISMATCH`).
3. `--root . --sample-ids G-syn-outline` → seed `2083223207` · buildId `7c2b76a7bf7d88f5190bffed` · `qualityFailures: ["TOO_THIN"]`.
4. 한 작업의 전체 품질 보고: `docker exec seoulisland-postgres psql -U seoulisland -d seoulisland_baseline1112 -Atc "select validation_report_json from generation_artifacts where generation_job_id='<jobId>'"`
