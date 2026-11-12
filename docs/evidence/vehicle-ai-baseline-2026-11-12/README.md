# AI 자동차 품질 기준선 — 1단계 측정 (2026-11-12)

> 한 줄: **실제 Hunyuan GPU 로 10장 측정, 10/10 서비스 성공 · Hunyuan 본체 9/10 (게임 4/5 · 실사 5/5) · GLB 바이트까지 11-08 과 10/10 동일.
> 그러나 입력 10장이 전부 합성 이미지라 목표 데이터셋(손그림 30 · 실사 30 · 다중 시점 10 · 실패 입력 10)은 0 개를 채웠고, 사람 평가는 0 명.
> 합격선 판정은 두 모드 모두 `INCOMPLETE`.** 모델 · 임계값 · fallback 정책은 건드리지 않았다.

숫자 표: [summary.md](summary.md) · [summary.csv](summary.csv) · [summary.json](summary.json) · 줄 원본: [raw-results.json](raw-results.json) · 환경: [environment.json](environment.json) · 실패/대체: [failures/](failures/README.md)

## 1. 측정 환경 ([environment.json](environment.json))

| 항목 | 값 |
|---|---|
| PC | Windows 11 Enterprise 10.0.26200 · Intel Core Ultra 7 155H (22 논리) · RAM 31.5 GiB |
| GPU | **NVIDIA GeForce RTX 4050 Laptop 6 GB** (6141 MiB) · 드라이버 591.74 · nvidia-smi CUDA 13.1 |
| PyTorch | 2.6.0+cu124 (CUDA 12.4) |
| Hunyuan | Hunyuan3D-2 commit `f8db63096c82` · `tencent/Hunyuan3D-2mv` / `hunyuan3d-dit-v2-mv-turbo` · `model.fp16.safetensors` 4,930,777,530 B, sha256 `172d7a98…74e45` |
| 설정 | LOW_VRAM=true (.env → LocalWorkerLauncher) · STEPS 5 · OCTREE 256 · GUIDANCE 5.0 · MAX_FACES 40000 · CHUNKS 8000 · SEED 1234 + SEED_PER_INPUT=true (입력 checksum 으로 seed) · PHOTO_SEGMENTER auto — STEPS/OCTREE/GUIDANCE 는 런처가 넘기지 않아 워커 기본값 |
| 워커 | 1 개 · provider **hunyuan** (local 프로필 사전 점검이 hunyuan 만 허용, fake 없음). 성공 10줄 전부 metadata `provider=hunyuan` · `model=tencent/Hunyuan3D-2mv` · `modelVersion=hunyuan3d-dit-v2-mv-turbo` · `lowVram=true` |
| 코드 | 백엔드 = 이 브랜치 기준 develop `35f83d1c4` · 워커 = `C:/S15P31B206/ai-worker` (venv 위치. 실행 직전 develop `35f83d1c4` 와 diff 없음 확인) |
| 백엔드 | local 프로필 · 8091 · 새 로컬 DB `seoulisland_baseline1112` · 로컬 s3mock · `GENERATION_COST_COINS=0` (운영 DB · 다른 세션 서버 안 건드림) |
| Ollama | 서버 켜짐. **다른 프로세스가 작업 사이마다 kanana-1.5-8b · bge-m3 를 다시 올렸고 워커 `gpu_share` 가 10작업 중 9번 내림** — 시간에 섞인 오염 요인 |
| 시각 (UTC) | 백엔드 시작 01:41:31 · 모델 적재 01:42:59 → 01:44:08 (**68.7 s**) · 측정 실행 01:43:28 ~ 01:52:39 |

이 단계는 원래 데스크톱 RTX 4060 8GB 기준이었지만 이 PC 는 **4050 노트북 6GB** 다 (11-08 측정과 같은 PC).

## 2. 실제 실행 여부

- **실제 Hunyuan GPU E2E 실행함** (`tools/hunyuan-e2e.mjs` → 백엔드 → 워커 → Hunyuan). fake provider 결과 없음.
- `baseline-run-1`: **환경 실패** — 업로드 PUT 404 ×10 (로컬 오브젝트 스토리지 버킷 없음, 10-25 문서의 알려진 문제). 작업 접수 전이라 모델 측정이 아니다 → 집계기가 `NOT_SUBMITTED_ERROR` 로 따로 빼고 지우지 않고 남김. `docker start -a seoulisland-objectstorage-init` 후
- `baseline-run-2`: 측정 실행 10장 (첫 장 = 워커 막 띄운 뒤 cold start).

## 2-1. 기존 구현 · 증거 감사 (새로 만들기 전에 재사용)

| 대상 | 확인한 것 | 이번 처리 |
|---|---|---|
| `tools/hunyuan-e2e.mjs` | 업로드 → 생성 → 폴링 → GLB 받아 sha256 · extras · 품질 · 대칭 · 휠 · buildId/seed 기록. 배열 manifest 만 읽음, provider · 모델 · 단계별 시간 · 서버 시각 미기록, 첫 시도/재시도 판정 한 칸 어긋남 | **확장**: 기준선 manifest(`--mode` `--sample-ids`) · 입력 sha256 대조 · provider/모델/단계 시간/서버 시각/대기 시간 · `--cold-first` · `--save-thumb` · 판정 수정. 배열 manifest · `--images` 실행은 그대로 |
| `tools/vehicle-ai-eval/summarize.mjs` | 실행별 표 + 재현성. 모드 구분 · fake 분리 · 사람 평가 없음 | 그대로 둠. 모드별 집계는 새 `baseline.mjs` / `baseline-lib.mjs` |
| `render_view_pairs.py` · `similarity_probe.py` | 앞옆 쌍 렌더 · 유사도 실험 | 이번 범위 밖, 안 건드림 |
| 워커 `loop.py` · `providers/hunyuan.py` · `vehicle_quality.py` · `vehicle_views.py` · `glb_check.py` | metadata 에 provider · model · modelVersion · lowVram · faceCount · 단계 시간 · bodySource · fallbackReason · qualityGate · symmetryError · buildId · seed 를 실어 보냄 → 백엔드 `validationReport.generation` 으로 사용자 API 에 그대로 나옴 | 읽기만 (측정 값의 출처). 수정 없음 |
| `frontend/scripts/smoke-vehicle-ai-generation.mjs` | 브라우저 UI 스모크, **fake provider** + QA 백엔드(18080) 전용 | 실측과 섞지 않으려 이번 측정에 쓰지 않음 (실행도 안 함) |
| `docs/evidence/vehicle-ai-2026-11-08/` | 같은 PC · 같은 10장 회귀(A) + Commons 실사(B) + 앞옆 쌍(C). manifest 형식 `{sets, samples:{A,B,C}}` | 덮어쓰지 않음. 새 manifest v1 은 별도 폴더. 결과를 regression-run-4 와 대조 (7 절) |
| `docs/evidence/hunyuan-e2e-2026-10-25.md` | 데스크톱 4060 8GB 기준선 10/10 · 본체 9/10 · 평균 21 s | 이 PC 에 4060 없음 → 비교만 |

## 3. 데이터셋 ([dataset-manifest.json](dataset-manifest.json))

| 목표 | 목표 수 | 이번 측정 | 목표에 셈 | 부족 |
|---|---:|---:|---:|---:|
| 손그림 (매우 조악 / 보통 / 정교) | 10 / 10 / 10 | 합성 벡터 그림 5 (보통 3 · 정교 2) | **0** | 30 |
| 실사 단일 (단순 배경 / 일반 야외 / 어려운 조건) | 10 / 10 / 10 | 합성 일러스트 5 (야외 2 · 어려움 3) | **0** | 30 |
| 실사 다중 시점 세트 | 10 | 0 | 0 | 10 |
| 실패 입력 | 10 | 0 | 0 | 10 |

- 입력은 저장소 `assets/test/hunyuan-10` 10장 (10-25 · 11-08 회귀 세트와 같은 파일, sha256 일치). 새 이미지는 커밋하지 않았다.
- 합성 그림은 사람 손그림이 아니고, 합성 '사진' 은 하늘 · 도로 배경의 **벡터 일러스트**라 실제 카메라 사진이 아니다 → manifest 에 `targetEligible: false` 와 이유를 적고 목표 수에 넣지 않았다. 모드 후보(GAME_DESIGN / REALISTIC_PHOTO)로 나눠 측정만 했다.
- 11-08 의 Wikimedia Commons 실사진 7 · 실제 손그림 3 · 실사 앞옆 쌍 4 세트(+ 불일치 3) 는 이 PC 에 원본이 없다. manifest 에 출처 · 라이선스 · sha256 이 있으니 다시 받을 수 있지만, 다운로드 승인을 받지 못해 이번엔 받지 않았다.

### 필요한 데이터 (2단계 전에 모아야 함)

1. 사람이 그린 자동차 손그림 30 (매우 조악 10 · 보통 10 · 정교 10 / 세단 · SUV · 스포츠카 · 소형차 / 옆모습 위주 + 정면 · 후면 몇 장 / 비율 어긋난 것 포함) — 사용자 제공이면 동의 확인, Git 밖 보관
2. 실제 자동차 사진 30 (단순 배경 10 · 일반 야외 10 · 그림자 · 반사 · 부분 가림 · 낮은 대비 10) — 얼굴 · 읽히는 번호판 없는 것, 공개 라이선스면 출처 기록
3. 같은 차 다중 시점 10 세트 (정면 + 옆)
4. 실패 입력 10 (빈 그림 · 차 아님 · 너무 작음 · 앞옆 다른 차 등, 기대 오류 코드 적기)
5. 평가자 3 명 이상

## 4. 게임 디자인 모드 후보 (합성 벡터 그림 5)

| 지표 | 값 |
|---|---|
| 첫 시도 / 최종 서비스 성공 | 5/5 · 5/5 |
| Hunyuan 본체 | **4/5** |
| 템플릿 fallback | 1/5 (`G-syn-outline` 선만 있는 그림 → `TOO_THIN`) |
| 실패 · 재시도 | 0 · 0 |
| 생성 시간 p50 / p95 / max | 49.7 / 98.3 / 98.3 s (cold 1 포함) · **warm p50 47.7 / p95 51.5 s** (n=4) |
| cold start | 98.3 s (그중 대기 43.1 s = 워커 모델 적재 끝날 때까지) |
| GLB 평균 · face 평균 | 931,070 B · 36,826 (템플릿 24,128 포함) |
| GLB 구조 · 대칭 | 5/5 · 5/5 (최대 대칭 오차 0.0201 ≤ 0.06) |
| 휠 마스크 ok (모델 본체 중) | 2/4 (나머지 `MASK_SHARE` 보류 → 게임이 녹은 생성 바퀴를 그대로 씀) |

## 5. 실사 모드 후보 (합성 일러스트 5)

| 지표 | 값 |
|---|---|
| 첫 시도 / 최종 서비스 성공 | 5/5 · 5/5 |
| Hunyuan 본체 · 템플릿 fallback | **5/5** · 0/5 |
| 실패 · 재시도 | 0 · 0 |
| 생성 시간 p50 / p95 / max | **51.5 / 59.9 / 59.9 s** (전부 warm, n=5) |
| GLB 평균 · face | 961,220 B · 40,000 |
| GLB 구조 · 대칭 | 5/5 · 5/5 |
| 휠 마스크 ok | **0/5** (전부 `MASK_SHARE`) |
| 색 · 재질 | `colorMode=photo-projection` 5/5 — **사진 색을 정점에 투영하고 팔레트로 줄인 것. PBR 재질 · 텍스처 없음** (숨기지 않음) |
| 크기 | 길이 4.3 m 로 맞춘 뒤 **높이 2.16 ~ 2.46 m** (그림 입력은 1.56 ~ 1.64 m) — 부풀어 오른 장난감 형태가 수치로도 보임 |

## 6. fallback 비율 · p50/p95 (모드 합)

- 템플릿 fallback **1/10** (게임 1/5 · 실사 0/5). fallback 은 서비스 성공에는 넣고 Hunyuan 본체 성공에는 넣지 않았다.
- warm p50 / p95: 게임 47.7 / 51.5 s · 실사 51.5 / 59.9 s → **warm p95 120 s 이하 기준은 만족** (표본 9).
- GPU (전체, 프로세스별 아님): 작업 중 최대 5,821 / 5,892 MiB (6,141 중) · 평균 사용률 71.5 % / 64.4 %. 모델 단계: shape 19.3 ~ 36.6 s · reduce(면 줄이기) 2.5 ~ 13.5 s · 색 투영 0.9 ~ 3.1 s · 다운로드 2.2 ~ 3.8 s.

## 7. 11-08 과 비교 (같은 PC · 같은 입력 10장 · `regression-run-4`)

| | 11-08 | 오늘 |
|---|---:|---:|
| buildId · seed · **GLB sha256** | – | **10/10 동일** (품질 결과가 바이트까지 재현됨) |
| 몸통 종류 (model/template) | 9/1 | 9/1 (같은 샘플) |
| 생성 p50 / p95 | 26.8 / 64.2 s | 49.7 / 98.3 s |

결과는 같고 시간만 약 1.9 배. 코드 · 입력 · seed 가 같아 모델 차이가 아니라 **환경 차이**(Ollama 모델이 작업마다 다시 올라와 `gpu_share` 가 내리는 시간, 다른 세션의 CPU 부하)로 본다 — 원인 분리는 측정 못 함.

## 8. 사람 평가 — **미측정**

- 평가 도구는 완성 · 동작 확인: `tools/vehicle-ai-eval/review-board.html` (`baseline.mjs review-board` 로 생성).
  원본 · 결과(3D 회전) 나란히, 평가자마다 무작위 순서, sampleId 유지, 본체 종류 · fallback · provider 숨김, 1~5 점 6 문항 + 치명적 결함 7 종 체크, JSON/CSV 내보내기, 이 PC 의 127.0.0.1 에서만 열림 (three.js 도 로컬 사본).
  브라우저에서 10 개 결과가 3D 로 뜨고, 점수 입력 → 저장 상태 → 내보내기 형식이 집계기 검증을 통과함을 확인했다 (확인용 입력은 지웠음).
- 평가자 0 명 → 만족도 · 치명적 결함 비율은 **미측정**. `human-review-results.json` 은 만들지 않았다.
- 서식: [human-review-template.json](human-review-template.json)

## 9. 합격선 판정 — 두 모드 모두 **INCOMPLETE**

| 항목 | 기준 | 게임 | 실사 |
|---|---|---|---|
| 평가 가능 샘플 (목표 대상) | ≥ 30 | 5 (0) ✗ 부족 | 5 (0) ✗ 부족 |
| 평가자 | ≥ 3 | 0 ✗ 부족 | 0 ✗ 부족 |
| 만족도 4 점 이상 비율 · 평균 · 치명적 결함 | ≥ 80 % · ≥ 4.0 · < 10 % | 미측정 | 미측정 |
| 최종 실패율 | < 5 % | 0 % (n=5) | 0 % (n=5) |
| warm p95 | ≤ 120 s | 51.5 s | 59.9 s |
| GLB 구조 | 100 % | 100 % | 100 % |
| fallback 비율 (공개만) | – | 20 % | 0 % |

측정한 항목은 기준 안이지만 표본 · 평가자가 모자라 PASS 로 볼 수 없다.

## 10. 실패 유형 ([failures/](failures/README.md))

- 작업 실패 0 · 재시도 0 · 입력 오류 코드 0 (실패 입력을 넣지 않아 입력 거절 경로는 **측정 안 됨**).
- 품질 fallback 1: `G-syn-outline` — `TOO_THIN` (선만 있는 그림).
- 환경 실패 1 실행: `baseline-run-1` 업로드 PUT 404 ×10 (집계 제외).

## 11. 가장 큰 품질 문제 5 개 (자동 지표 + 개발자 관찰, 사람 평가 아님)

결과 썸네일 대조: [output-compare.png](output-compare.png) (원본 ↔ 워커 썸네일)

1. **실사 모드가 실사가 아니다** — 5/5 가 둥글게 부푼 장난감 형태 (길이 4.3 m 에 높이 2.16 ~ 2.46 m), 재질은 정점 색뿐 (PBR · 텍스처 없음). 지금 그대로면 '실사인데 장난감 같음' 결함 후보.
2. **바퀴가 몸통에 녹아 붙고 교체도 안 된다** — 휠 마스크 ok 가 모델 본체 9 대 중 2 대 (실사 0/5). 나머지는 기본 바퀴로 바꿀 수 없다.
3. **그림 외곽선이 차체 위 검은 줄 · 찢김처럼 투영** — 단색 그림 2 장(`G-syn-solid-red*`)에서 선 색이 차체에 번짐.
4. **색이 바뀐다** — 파란 차 → 보라 결과 (`P-syn-blue-highlight-shadow`), 노란 차 검은 띠 → 갈색 얼룩 (`P-syn-yellow-stripe`). 사진 반사광 · 팔레트 축소 영향 추정.
5. **같은 차 좌우 반전만 해도 폭이 크게 달라진다** — `G-syn-solid-red` 1.16 m vs `-right` 2.21 m, `G-syn-colourful` 1.75 vs 2.09 m. 결과 형태가 입력 방향에 불안정. 그 밖에 선만 있는 그림은 `TOO_THIN` 템플릿 대체, 아주 작은 차 사진은 지붕이 뭉개짐.

## 12. 다음 단계에서 해결할 문제 (후속 이슈 후보 — 이번엔 고치지 않음)

- (2단계 모드 분리) 실사 모드 결과 형태 · 재질 기준을 따로 세우기 — 지금 정점 색 투영으로는 실사 기준 불가
- 휠 마스크 `MASK_SHARE` 보류가 대부분 → 바퀴 분리/교체 개선
- 손그림 외곽선 제거 전처리 (4단계 후보) · 색 보존
- 좌우 반전 입력의 폭 불안정 원인 조사
- 측정 환경: Ollama 가 작업마다 다시 올라오는 상황 — 기준선 시간은 Ollama 를 끈 상태에서도 한 번 재야 분리됨
- 로컬 오브젝트 스토리지 버킷이 사라지는 문제 (환경, 10-25 에도 있었음)

## 13. 측정 못 한 항목

- 목표 데이터셋 전부 (위 3 절) · 실사 다중 시점 · 실패 입력 / 입력 오류 코드별 개수
- 사람 평가 (평가자 0) → 만족도 · 치명적 결함
- 프로세스별 VRAM (nvidia-smi 가 이 PC 에서 프로세스 메모리를 N/A 로 줌 → GPU 전체 값만)
- 데스크톱 RTX 4060 8GB 기준 시간 (이 PC 는 4050 노트북)
- Ollama 없는 깨끗한 GPU 에서의 시간
- 저장 → 선택 → 다른 계정 표시 → 주행 (`--share none`, 1단계 범위 밖. 11-08 에서 30/30 측정됨)

## 14. 이번에 고친 측정 도구 결함

- `tools/hunyuan-e2e.mjs` 의 첫 시도 / 재시도 판정이 한 칸 어긋나 있었다: 백엔드 `attemptCount` 는 시스템 재시도 횟수(첫 시도 = 0, `GenerationJob.requeue` 가 올림)인데
  도구는 `attempts <= 1` 을 첫 시도, `> 1` 을 재시도로 셌다 → 재시도 1 회 뒤 성공도 첫 시도 성공으로 세었을 것. 11-08 증거는 132 줄 전부 `attempts=0` 이라 숫자 영향 없음.
  도구를 `=== 0` / `> 0` 으로 고치고 집계기에 같은 정의 + 회귀 테스트.

## 15. 재현 명령

```bash
# 0) 로컬 인프라 (postgres · s3mock) 가 켜져 있고 버킷이 있어야 함
docker start -a seoulisland-objectstorage-init
docker exec seoulisland-postgres psql -U seoulisland -d postgres -c "create database seoulisland_baseline1112"
# 1) GPU 샘플러 (Ctrl+C 로 끝)
node tools/vehicle-ai-eval/baseline.mjs gpu-sample --out <tmp>/gpu.jsonl
# 2) 백엔드 + GPU 워커 (8091, 새 로컬 DB). 워커 venv 가 다른 checkout 에 있으면 APP_WORKER_AUTOSTART_DIR 로 지정
cd backend && SPRING_PROFILES_ACTIVE=local SERVER_PORT=8091 DB_URL=jdbc:postgresql://localhost:5432/seoulisland_baseline1112 GENERATION_COST_COINS=0 APP_WORKER_AUTOSTART_DIR=<ai-worker 폴더> ./gradlew bootRun
# 3) 실측 (워커 막 띄운 직후 → 첫 작업 cold)
node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json --root . \
  --timeout-min 8 --share none --cold-first --worker-provider hunyuan --run-id baseline-run-2 --save-glb <tmp>/glb --save-thumb <tmp>/thumbs \
  --out docs/evidence/vehicle-ai-baseline-2026-11-12/baseline-run-2.json
# 4) 환경 · 집계
node tools/vehicle-ai-eval/baseline.mjs env --out docs/evidence/vehicle-ai-baseline-2026-11-12/environment.json --python <ai-worker>/.venv/Scripts/python \
  --hunyuan-repo C:/hunyuan/Hunyuan3D-2 --models-dir C:/hunyuan/models --dotenv .env --worker-log <backend log> --checkpoint-sha
node tools/vehicle-ai-eval/baseline.mjs summarize --manifest docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json \
  --runs docs/evidence/vehicle-ai-baseline-2026-11-12/baseline-run-1.json,docs/evidence/vehicle-ai-baseline-2026-11-12/baseline-run-2.json \
  --gpu <tmp>/gpu.jsonl --out-dir docs/evidence/vehicle-ai-baseline-2026-11-12 [--reviews r1.json,r2.csv]
# 5) 사람 평가판 (Git 밖 폴더, 127.0.0.1 만)
node tools/vehicle-ai-eval/baseline.mjs review-board --manifest docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json \
  --raw docs/evidence/vehicle-ai-baseline-2026-11-12/raw-results.json --images . --glb <tmp>/glb --thumbs <tmp>/thumbs --out <tmp>/board --serve 8765
# 6) 테스트
cd frontend && node --test tests/vehicleAiBaseline.test.js
```

## 파일

| 파일 | 내용 |
|---|---|
| `dataset-manifest.json` | 기준선 manifest v1 (sampleId · mode · difficulty · views · sha256 · source · license · expected · targetEligible) |
| `environment.json` | 하드웨어 · 드라이버 · PyTorch · Hunyuan commit · 체크포인트 sha256 · 실효 설정과 출처 · Ollama · 시각 |
| `baseline-run-1.json` | 환경 실패 실행 원본 (업로드 404, 집계 제외) |
| `baseline-run-2.json` | 측정 실행 원본 (hunyuan-e2e 출력) |
| `raw-results.json` | 집계에 쓴 줄 (+ 제외한 줄과 이유, 작업별 GPU 구간 값) |
| `summary.json` · `summary.csv` · `summary.md` | 모드별 지표 · 합격선 항목별 판정 (자동 생성) |
| `human-review-template.json` | 사람 평가 질문 · 결함 종류 · CSV 열 · 합격선 |
| `failures/` | fallback · 실패 줄과 재현 방법 |
| `output-compare.png` | 원본 ↔ 결과 썸네일 10 쌍 (저장소 테스트 자산 + 생성물, 개인정보 없음) |
