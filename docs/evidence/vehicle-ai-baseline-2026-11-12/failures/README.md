# 실패 · 대체 (2026-11-12 기준선)

원본 줄: [failures.json](failures.json) (`baseline.mjs summarize` 가 만듦 — 작업 실패 · 템플릿 fallback · 실패 입력이 통과한 경우).

| 무엇 | 어디서 | 원인 | 처리 |
|---|---|---|---|
| `G-syn-outline` 템플릿 fallback (`TOO_THIN`) | baseline-run-2 (jobId `0b85f40c-…`) | 선만 있는 옆모습 → Hunyuan 몸통이 품질 검사 `TOO_THIN` 불통 (11-08 regression-run-4 와 같은 결과, GLB 바이트 동일) | 서비스 성공으로 세고 Hunyuan 본체에서 뺌. 고치지 않음 |
| 업로드 PUT 404 ×10 | baseline-run-1 | 로컬 오브젝트 스토리지 버킷 없음 (환경) | 작업 접수 전 → 집계기가 `NOT_SUBMITTED_ERROR` 로 제외. `docker start -a seoulisland-objectstorage-init` 후 run-2 |

작업 실패 · 재시도 · 시간 초과 · 입력 오류 코드: **0** (실패 입력을 넣지 않아 입력 거절 경로는 측정 안 됨).

## 재현

1. [../README.md](../README.md) 15 절 명령으로 8091 백엔드(local · GPU 워커)를 띄운다.
2. `node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json --root . --sample-ids G-syn-outline --share none --out <tmp>.json`
   → 같은 코드 · 설정이면 같은 seed `2083223207` · buildId `7c2b76a7bf7d88f5190bffed` · `qualityFailures: ["TOO_THIN"]`.
3. 한 작업의 전체 품질 보고: `docker exec seoulisland-postgres psql -U seoulisland -d seoulisland_baseline1112 -Atc "select validation_report_json from generation_artifacts where generation_job_id='<jobId>'"`
