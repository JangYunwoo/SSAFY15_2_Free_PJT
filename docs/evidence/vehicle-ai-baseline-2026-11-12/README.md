# AI 자동차 품질 기준선 — 1단계 측정 (2026-11-12)

> 한 줄: **실제 Hunyuan GPU 로 22 샘플 측정 (합성 10 + Wikimedia Commons 공개 이미지 12). 작업 실패 0 · 재시도 0.
> Hunyuan 본체: 합성 9/10 (GLB 바이트까지 11-08 과 같음) · 실제 사진 6/8 · 실제 손그림 0/3. 실패 입력 1개(앞옆 다른 차)는 거절되지 않고 통과.
> 목표 데이터셋 대비 손그림 3/30 · 실사 7/30 · 다중 시점 1/10 · 실패 입력 1/10, 사람 평가 0 명 → 두 모드 모두 `INCOMPLETE`.**
> 모델 · 임계값 · fallback 정책 · API · DB 는 건드리지 않았다.

숫자 표: [summary.md](summary.md) · [summary.csv](summary.csv) · [summary.json](summary.json) · 줄 원본: [raw-results.json](raw-results.json) · 환경: [environment.json](environment.json) · 실패/대체: [failures/](failures/README.md)

## 1. 측정 환경 ([environment.json](environment.json))

| 항목 | 값 |
|---|---|
| PC | Windows 11 Enterprise 10.0.26200 · Intel Core Ultra 7 155H (22 논리) · RAM 31.5 GiB |
| GPU | **NVIDIA GeForce RTX 4050 Laptop 6 GB** (6141 MiB) · 드라이버 591.74 · nvidia-smi CUDA 13.1 |
| PyTorch | 2.6.0+cu124 (CUDA 12.4) |
| Hunyuan | Hunyuan3D-2 commit `f8db63096c82` · `tencent/Hunyuan3D-2mv` / `hunyuan3d-dit-v2-mv-turbo` · `model.fp16.safetensors` 4,930,777,530 B, sha256 `172d7a98…74e45` |
| 설정 | LOW_VRAM=true (.env → LocalWorkerLauncher) · STEPS 5 · OCTREE 256 · GUIDANCE 5.0 · MAX_FACES 40000 · CHUNKS 8000 · SEED 1234 + SEED_PER_INPUT=true (입력 checksum 으로 seed) · PHOTO_SEGMENTER auto — STEPS/OCTREE/GUIDANCE 는 런처가 넘기지 않아 워커 기본값 |
| 워커 | 1 개 · provider **hunyuan** (local 프로필 사전 점검이 hunyuan 만 허용, fake 없음). 성공 21 줄 전부 metadata `provider=hunyuan` · `modelVersion=hunyuan3d-dit-v2-mv-turbo` · `lowVram=true` |
| 코드 | 백엔드 = develop `35f83d1c4` (이 브랜치 기준) · 워커 = `C:/S15P31B206/ai-worker` (venv 위치. 실행 직전 develop `35f83d1c4` 와 diff · untracked 없음 확인) |
| 백엔드 | local 프로필 · 8091 · 새 로컬 DB `seoulisland_baseline1112` · 로컬 s3mock · `GENERATION_COST_COINS=0` (운영 DB · 다른 세션 서버 안 건드림) |
| Ollama | 서버 켜짐. **다른 프로세스가 작업 사이마다 kanana-1.5-8b · bge-m3 를 다시 올렸고 워커 `gpu_share` 가 생성마다 내림 (run-2 10 중 9 · run-3 12 중 9)** — 시간에 섞인 오염 요인 |
| 시각 (UTC) | run-2: 백엔드 01:41:31 · 모델 적재 01:42:59 → 01:44:08 (**68.7 s**) · 측정 01:43:28 ~ 01:52:39 / run-3: 워커 재기동 · 모델 적재 02:20:41 → 02:21:36 (**55.0 s**) · 측정 02:20:41 ~ 02:31:01 |

이 PC 는 **RTX 4050 Laptop 6GB** 다 (11-08 측정과 같은 PC). 4060 데스크톱 · RunPod A40 수치와 직접 비교하지 않는다.

## 2. 실제 실행 여부

- **실제 Hunyuan GPU E2E 실행함** (`tools/hunyuan-e2e.mjs` → 백엔드 → 워커 → Hunyuan). fake provider 결과 없음.
- `baseline-run-1`: **환경 실패** — 업로드 PUT 404 ×10 (로컬 오브젝트 스토리지 버킷 없음, 10-25 문서의 알려진 문제). 작업 접수 전이라 모델 측정이 아니다 → 집계기가 `NOT_SUBMITTED_ERROR` 로 따로 빼고 파일은 남김. `docker start -a seoulisland-objectstorage-init` 후 다시 돌림.
- `baseline-run-2`: 합성 10 샘플 (첫 장 cold start).
- `baseline-run-3`: Commons 12 샘플 (워커 재기동 뒤 첫 장 cold start).

## 2-1. 기존 구현 · 증거 감사 (새로 만들기 전에 재사용)

| 대상 | 확인한 것 | 이번 처리 |
|---|---|---|
| `tools/hunyuan-e2e.mjs` | 업로드 → 생성 → 폴링 → GLB 받아 sha256 · extras · 품질 · 대칭 · 휠 · buildId/seed 기록. 배열 manifest 만 읽음, provider · 모델 · 단계별 시간 · 서버 시각 미기록, 첫 시도/재시도 판정 한 칸 어긋남 | **확장**: 기준선 manifest(`--mode` `--sample-ids`) · 입력 sha256 대조 · provider/모델/단계 시간/서버 시각/대기 시간 · `--cold-first` · `--save-thumb` · 판정 수정. 배열 manifest · `--images` 실행은 그대로 |
| `tools/vehicle-ai-eval/summarize.mjs` | 실행별 표 + 재현성. 모드 구분 · fake 분리 · 사람 평가 없음 | 그대로 둠. 모드별 집계는 새 `baseline.mjs` / `baseline-lib.mjs` |
| `render_view_pairs.py` · `similarity_probe.py` | 앞옆 쌍 렌더 · 유사도 실험 | 이번 범위 밖, 안 건드림 |
| 워커 `loop.py` · `providers/hunyuan.py` · `vehicle_quality.py` · `vehicle_views.py` · `glb_check.py` | metadata 에 provider · model · modelVersion · lowVram · faceCount · 단계 시간 · bodySource · fallbackReason · qualityGate · symmetryError · buildId · seed 를 실어 보냄 → 백엔드 `validationReport.generation` 으로 사용자 API 에 그대로 나옴 | 읽기만 (측정 값의 출처). 수정 없음 |
| `frontend/scripts/smoke-vehicle-ai-generation.mjs` | 브라우저 UI 스모크, **fake provider** + QA 백엔드(18080) 전용 | 실측과 섞지 않으려 이번 측정에 쓰지 않음 (실행도 안 함) |
| `docs/evidence/vehicle-ai-2026-11-08/` | 같은 PC · 같은 합성 10장(A) + Commons 실사(B) + 앞옆 쌍(C). manifest 형식 `{sets, samples:{A,B,C}}` | 덮어쓰지 않음. 새 manifest v1 은 별도 폴더. 결과를 regression-run-4 · realworld-run-3 · pairs-run-3 과 대조 (7 절) |
| `docs/evidence/hunyuan-e2e-2026-10-25.md` | 데스크톱 4060 8GB 기준선 | 다른 GPU 라 숫자 비교 안 함 |

## 3. 데이터셋 ([dataset-manifest.json](dataset-manifest.json))

| 목표 | 목표 수 | 이번 측정 | 목표에 셈 | 부족 |
|---|---:|---:|---:|---:|
| 손그림 (매우 조악 / 보통 / 정교) | 10 / 10 / 10 | 실제 연필 스케치 3 (조악 2 · 정교 1, **정면 · 뒷모습 · 비스듬한 앞**) + 합성 벡터 5 | **3** | 27 |
| 실사 단일 (단순 배경 / 일반 야외 / 어려운 조건) | 10 / 10 / 10 | 실제 사진 7 (야외 5 · 어려움 2) + 합성 일러스트 5 | **7** | 23 (단순 배경 0) |
| 실사 다중 시점 세트 | 10 | 1 (같은 차 정면 + 옆) | **1** | 9 |
| 실패 입력 | 10 | 1 (정면 · 옆이 다른 차) | **1** | 9 |

- 합성 10장 = 저장소 `assets/test/hunyuan-10` (10-25 · 11-08 회귀 세트와 같은 파일). 사람 손그림 · 실제 카메라 사진이 아니라 `targetEligible: false`.
- Commons 12 샘플 = **11-08 manifest 에 기록된 출처 17장만** 같은 제목 · 같은 폭(단일 1024px · 쌍 360px 썸네일)으로 다시 받음 (사용자 승인). Git 밖 로컬 폴더에만 두고 manifest 에 sha256 · 출처 · 라이선스(CC0 / CC BY-SA 4.0)만.
  - 13장은 sha256 이 11-08 과 같음. 4장(`real-c05` · `real-c11` · `pair-s6-04` · `pair-s4-02`)은 지금 Commons 가 다른 바이트를 줌 (썸네일 재생성 추정) → 새 sha256 으로 기록, `sameBytesAs1108: false`.
  - **번호판이 읽히는 3장 제외** (`pair-s3-14` · `pair-s4-02` · `pair-s6-02`) → 11-08 의 앞옆 쌍 중 3 정상 쌍 · 2 불일치 쌍을 못 씀. 같은 차 거의 같은 각도 사진 3장은 중복이라 단일 샘플로 안 넣음.
  - 다중 시점 정면 사진 오른쪽 끝에 사람 몸통 일부가 있다 (얼굴 없음).

### 필요한 데이터 (2단계 전에 모아야 함)

1. 사람이 그린 자동차 손그림 27 더 (매우 조악 8 · 보통 10 · 정교 9 / 세단 · SUV · 스포츠카 · 소형차 / **옆모습 위주** — 지금 실제 손그림 3장은 모두 옆모습이 아님)
2. 실제 자동차 사진 23 더 (**단순 배경 10** · 일반 야외 5 · 그림자 · 반사 · 부분 가림 · 낮은 대비 8) — 얼굴 · 읽히는 번호판 없는 것
3. 같은 차 정면 + 옆 9 세트 (번호판 안 보이는 각도)
4. 실패 입력 9 (빈 그림 · 차 아님 · 너무 작음 · 앞옆 다른 차 · 정면 두 장 등, 기대 오류 코드 적기)
5. 평가자 3 명 이상

## 4. 게임 디자인 모드 후보 (8 샘플: 실제 스케치 3 + 합성 5)

| 지표 | 실제 스케치 3 | 합성 벡터 5 | 합 8 |
|---|---|---|---|
| 첫 시도 / 최종 서비스 성공 | 3/3 · 3/3 | 5/5 · 5/5 | 8/8 |
| **Hunyuan 본체** | **0/3** | 4/5 | 4/8 |
| 템플릿 fallback | 3/3 (TOO_TALL ×2 · NO_WHEELS ×2) | 1/5 (TOO_THIN) | 4/8 |
| 실패 · 재시도 | 0 · 0 | 0 · 0 | 0 · 0 |
| warm p50 / p95 | 49.3 / 59.6 s | 47.7 / 51.5 s | 49.3 / 59.6 s (n=7) |
| cold start | – | 98.3 s (대기 43.1 s = 모델 적재) | |
| GLB 구조 · 대칭 | 3/3 · 3/3 | 5/5 · 5/5 | 8/8 · 8/8 |
| 휠 마스크 ok (모델 본체 중) | – | 2/4 | 2/4 |

실제 스케치 3장은 정면 · 뒷모습 · 비스듬한 앞모습이라 바퀴 두 개가 옆으로 안 보인다 → Hunyuan 몸통이 품질 검사(NO_WHEELS · TOO_TALL)에 떨어져 전부 템플릿 상자차. 11-08 realworld-run-3 과 같은 결과.

## 5. 실사 모드 후보 (14 샘플: 실제 사진 7 + 다중 시점 1 + 실패 입력 1 + 합성 5)

| 지표 | 실제 사진 8 (단일 7 + 다중 1) | 합성 일러스트 5 | 합 13 (실패 입력 제외) |
|---|---|---|---|
| 첫 시도 / 최종 서비스 성공 | 8/8 · 8/8 | 5/5 · 5/5 | 13/13 |
| **Hunyuan 본체** | **6/8** | 5/5 | 11/13 |
| 템플릿 fallback | 2/8 (`c08` 왜건 TOO_WIDE · `c07` 스마트 OUT_OF_BOUNDS) | 0/5 | 2/13 |
| warm p50 / p95 | 47.4 / 53.4 s | 51.5 / 59.9 s | 47.7 / 59.9 s (n=12) |
| cold start | 91.0 s (대기 54.1 s) | – | |
| GLB 구조 · 대칭 | 8/8 · 8/8 | 5/5 · 5/5 | 13/13 |
| 휠 마스크 ok (모델 본체 중) | 2/6 | 0/5 | 2/11 |
| 실패 입력 거절 | **0/1 — `P-cms-fail-diffcar` 통과** (뷰 검사 passed, 앞은 Nash · 옆은 Rambler 가 합쳐진 차가 나옴) | – | |
| 색 · 재질 | `photo-projection` (사진 색을 정점에 투영 후 팔레트로 줄임). **PBR 재질 · 텍스처 없음** | 같음 | |
| 크기 (길이 4.3 m 맞춤 뒤) | 높이 1.19 ~ 1.48 m (자연스러움) · 폭 1.62 ~ **2.58 m** (`c05`) | 높이 **2.16 ~ 2.46 m** (부푼 장난감 형태) | |

## 6. fallback 비율 · p50/p95

- 템플릿 fallback: 게임 4/8 (실제 스케치 3/3) · 실사 2/13 (실제 사진 2/8). fallback 은 서비스 성공에 넣고 Hunyuan 본체 성공에는 넣지 않았다.
- warm p50 / p95: 게임 49.3 / 59.6 s · 실사 47.7 / 59.9 s → warm p95 120 s 이하 기준은 만족. cold 91 ~ 98 s (모델 적재 55 ~ 69 s 대기 포함).
- GPU (전체, 프로세스별 아님): 작업 중 최대 5,865 / 5,892 MiB (6,141 중) · 평균 사용률 62.3 % / 53.6 %.
  단계별(성공 줄): shape 19 ~ 37 s · reduce(면 줄이기) 2.5 ~ 13.5 s · 색 투영 0.9 ~ 3.1 s · 입력 다운로드 2.2 ~ 3.8 s.

## 7. 11-08 과 비교 (같은 PC · 같은 출처 입력)

| | 11-08 | 오늘 |
|---|---|---|
| 합성 10장 buildId · seed · GLB sha256 | regression-run-4 | **10/10 동일** · 몸통 종류 9/1 동일 |
| Commons 입력 바이트가 같은 9 샘플 | realworld-run-3 · pairs-run-3 | buildId · seed · GLB sha256 **9/9 동일** · 몸통 종류 9/9 동일 |
| 입력 바이트가 달라진 `c05` · `c11` | 본체 · 템플릿 | 본체 · 템플릿 (종류 같음, seed · GLB 다름) |
| 입력 바이트가 달라진 `pair-s6-04` | 템플릿 (TOO_WIDE) | **Hunyuan 본체** — 같은 사진의 썸네일 재인코딩만으로 품질 판정이 뒤집힘 |
| 실패 입력 `pair-s2-03 + pair-s4-03` | 통과 (알려진 판정 미스) | 통과 (재현) |
| 합성 10장 생성 p50 / p95 | 26.8 / 64.2 s | 49.7 / 98.3 s |

코드 · 입력 · seed 가 같으면 결과가 바이트까지 같다. 시간만 약 1.9 배 — 모델 차이가 아니라 환경(Ollama 재적재와 `gpu_share` 내림 시간, 다른 세션 CPU 부하)으로 본다. 원인 분리는 측정 못 함.

## 8. 사람 평가 — **미측정**

- 평가 도구 완성 · 동작 확인: `tools/vehicle-ai-eval/review-board.html` (`baseline.mjs review-board` 로 생성, `--images` 는 저장소 루트와 Git 밖 데이터 폴더를 쉼표로).
  원본 · 결과(3D 회전) 나란히, 평가자마다 무작위 순서, sampleId 유지, 본체 종류 · fallback · provider 숨김, 1~5 점 6 문항 + 치명적 결함 7 종 체크, JSON/CSV 내보내기, 127.0.0.1 에서만 열림 (three.js 도 로컬 사본).
  합성 10 결과로 3D 표시 · 점수 입력 · 저장 · 내보내기 형식이 집계기 검증을 통과함을 브라우저에서 확인 (확인용 입력은 지움).
- 평가자 0 명 → 만족도 · 치명적 결함 비율 **미측정**. `human-review-results.json` 은 만들지 않았다. 서식: [human-review-template.json](human-review-template.json)

## 9. 합격선 판정 — 두 모드 모두 **INCOMPLETE**

| 항목 | 기준 | 게임 | 실사 |
|---|---|---|---|
| 평가 가능 샘플 (목표 대상) | ≥ 30 | 8 (3) ✗ 부족 | 13 (8) ✗ 부족 |
| 평가자 | ≥ 3 | 0 ✗ 부족 | 0 ✗ 부족 |
| 만족도 4 점 이상 비율 · 평균 · 치명적 결함 | ≥ 80 % · ≥ 4.0 · < 10 % | 미측정 | 미측정 |
| 최종 실패율 | < 5 % | 0 % (n=8) | 0 % (n=13) |
| warm p95 | ≤ 120 s | 59.6 s | 59.9 s |
| GLB 구조 | 100 % | 100 % | 100 % |
| fallback 비율 (공개만) | – | 50 % | 15.4 % |

측정한 항목은 기준 안이지만 표본 · 평가자가 모자라 PASS 로 볼 수 없다. 실패 입력이 통과한 것은 합격선 항목은 아니지만 결함으로 따로 적는다.

## 10. 실패 유형 ([failures/](failures/README.md))

- 작업 실패 0 · 재시도 0 · 입력 오류 코드 0.
- 품질 fallback 6: TOO_THIN 1 (선 그림) · TOO_TALL 2 · NO_WHEELS 2 (실제 스케치 3장, 사유 겹침) · TOO_WIDE 1 (왜건 사진) · OUT_OF_BOUNDS 1 (스마트 포투).
- **실패 입력 잘못 통과 1**: `P-cms-fail-diffcar` (정면 Nash 600 + 옆 Rambler) → 기대 `INPUT_VIEW_MISMATCH`, 실제 성공.
- 환경 실패 1 실행: `baseline-run-1` 업로드 PUT 404 ×10 (집계 제외).

## 11. 가장 큰 품질 문제 5 개 (자동 지표 + 개발자 관찰, 사람 평가 아님)

합성 10장 대조 이미지: [output-compare.png](output-compare.png) (Commons 대조 이미지는 사진 재배포라 Git 에 안 넣고 로컬에만)

1. **실제 사진의 색이 대부분 사라진다** — 실제 사진 Hunyuan 본체 6대 중 4대(`c02` 회색 · `c04` 금색/흰색 · `c05` 파랑 · `s6-04` 검정)가 거의 짙은 갈색 차로 나옴. 배경 · 그림자 색이 정점 투영에 섞인 것으로 보임. 재질은 정점 색뿐 (PBR 없음).
2. **템플릿 대체가 사진 · 종이 전체를 상자차에 칠한다** — 실제 사진 2 · 실제 스케치 3 의 템플릿 결과가 같은 상자형 차(24,128 face)에 나무 · 하늘 · 종이 질감까지 그대로 붙음. 원본과 전혀 다른 차 수준.
3. **실제 손그림은 Hunyuan 본체 0/3** — 정면 · 뒷모습 · 비스듬한 그림은 품질 검사(NO_WHEELS · TOO_TALL)에 전부 떨어짐. 게임 모드 입력 대부분이 옆모습이 아니면 지금 경로는 템플릿만 나온다.
4. **앞옆 다른 차가 거절되지 않는다** — 정면 Nash + 옆 Rambler 가 통과해 두 차가 합쳐진 결과 (11-08 의 알려진 판정 미스 재현).
5. **바퀴 · 형태 안정성** — 휠 마스크 ok 가 Hunyuan 본체 15대 중 4대 (나머지 `MASK_SHARE` 로 기본 바퀴 교체 불가). 합성 사진은 높이 2.2 ~ 2.5 m 부푼 장난감 형태, 좌우만 뒤집은 같은 그림의 폭이 1.16 ↔ 2.21 m, 입력 썸네일 재인코딩만으로 본체/템플릿 판정이 뒤집힘(`pair-s6-04`). 그림 외곽선이 차체에 검은 줄로 번지는 것도 있음(`G-syn-solid-red*`).

## 12. 다음 단계에서 해결할 문제 (후속 이슈 후보 — 이번엔 고치지 않음)

- 실사 모드: 배경 · 그림자 색 분리 후 색 투영, 또는 재질 생성 (정점 색만으로는 실사 기준 불가)
- 템플릿 대체 시 사진 전체를 디자인으로 칠하지 않기 (배경 제거 후 주색만)
- 옆모습이 아닌 손그림 처리 (안내 · 전처리 · 다른 시점 지원)
- 앞옆 일치 검사 강화 (색 분포 · 형태 비교, 11-08 §4 와 같은 후보)
- 휠 마스크 `MASK_SHARE` 보류 개선 · 입력 재인코딩 · 좌우 반전에 대한 형태 안정성 조사
- 측정 환경: Ollama 가 작업마다 다시 올라오는 상황 — 깨끗한 GPU 에서 한 번 더 재야 시간 기준이 분리됨 · 로컬 버킷이 사라지는 문제

## 13. 측정 못 한 항목

- 목표 데이터셋 부족분 (3 절: 손그림 27 · 실사 23 · 다중 시점 9 · 실패 입력 9) · 단순 배경 실사 0
- 사람 평가 (평가자 0) → 만족도 · 치명적 결함
- 입력 오류 코드별 개수 (실패 입력 1개가 통과해 오류 코드 0)
- 프로세스별 VRAM (nvidia-smi 가 이 PC 에서 프로세스 메모리를 N/A 로 줌 → GPU 전체 값만)
- Ollama 없는 깨끗한 GPU 에서의 시간
- 저장 → 선택 → 다른 계정 표시 → 주행 (`--share none`, 1단계 범위 밖. 11-08 에서 30/30)

## 14. 이번에 고친 측정 도구 결함

- `tools/hunyuan-e2e.mjs` 의 첫 시도 / 재시도 판정이 한 칸 어긋나 있었다: 백엔드 `attemptCount` 는 시스템 재시도 횟수(첫 시도 = 0, `GenerationJob.requeue` 가 올림)인데
  도구는 `attempts <= 1` 을 첫 시도, `> 1` 을 재시도로 셌다 → 재시도 1 회 뒤 성공도 첫 시도 성공으로 세었을 것. 11-08 증거는 132 줄 전부 `attempts=0` 이라 숫자 영향 없음. 오늘 22 줄도 전부 0.
  도구를 `=== 0` / `> 0` 으로 고치고 집계기에 같은 정의 + 회귀 테스트.

## 15. 재현 명령

```bash
# 0) 로컬 인프라 (postgres · s3mock) 가 켜져 있고 버킷이 있어야 함
docker start -a seoulisland-objectstorage-init
docker exec seoulisland-postgres psql -U seoulisland -d postgres -c "create database seoulisland_baseline1112"
# 0-1) Commons 이미지: dataset-manifest.json 의 origin(제목 · 페이지)으로 단일 1024px · 쌍 360px 썸네일을 <data>/commons/ 에 받고 sha256 대조
# 1) GPU 샘플러 (Ctrl+C 로 끝)
node tools/vehicle-ai-eval/baseline.mjs gpu-sample --out <tmp>/gpu.jsonl
# 2) 백엔드 + GPU 워커 (8091, 새 로컬 DB). 워커 venv 가 다른 checkout 에 있으면 APP_WORKER_AUTOSTART_DIR 로 지정
cd backend && SPRING_PROFILES_ACTIVE=local SERVER_PORT=8091 DB_URL=jdbc:postgresql://localhost:5432/seoulisland_baseline1112 GENERATION_COST_COINS=0 APP_WORKER_AUTOSTART_DIR=<ai-worker 폴더> ./gradlew bootRun
# 3) 실측 (워커 막 띄운 직후 → 첫 작업 cold). 합성은 저장소 루트, Commons 는 <data> 를 --root 로
M=docs/evidence/vehicle-ai-baseline-2026-11-12/dataset-manifest.json
node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest $M --root . --sample-ids G-syn-colourful,G-syn-colourful-right,G-syn-outline,G-syn-solid-red,G-syn-solid-red-right,P-syn-red-car,P-syn-yellow-stripe,P-syn-blue-highlight-shadow,P-syn-green-on-orange,P-syn-small-car \
  --timeout-min 8 --share none --cold-first --worker-provider hunyuan --run-id baseline-run-2 --save-glb <tmp>/glb --save-thumb <tmp>/thumbs --out docs/evidence/vehicle-ai-baseline-2026-11-12/baseline-run-2.json
node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest $M --root <data> --sample-ids P-cms-c02,P-cms-c04,P-cms-c05,P-cms-c06,P-cms-c08,P-cms-c07,P-cms-s6-04,G-cms-c09,G-cms-c10,G-cms-c11,P-cms-pair-nash600,P-cms-fail-diffcar \
  --timeout-min 8 --share none --cold-first --worker-provider hunyuan --run-id baseline-run-3 --save-glb <tmp>/glb --save-thumb <tmp>/thumbs --out docs/evidence/vehicle-ai-baseline-2026-11-12/baseline-run-3.json
# 4) 환경 · 집계
node tools/vehicle-ai-eval/baseline.mjs env --out docs/evidence/vehicle-ai-baseline-2026-11-12/environment.json --python <ai-worker>/.venv/Scripts/python \
  --hunyuan-repo C:/hunyuan/Hunyuan3D-2 --models-dir C:/hunyuan/models --dotenv .env --worker-log <backend log> --checkpoint-sha
E=docs/evidence/vehicle-ai-baseline-2026-11-12
node tools/vehicle-ai-eval/baseline.mjs summarize --manifest $M --runs $E/baseline-run-1.json,$E/baseline-run-2.json,$E/baseline-run-3.json \
  --gpu <tmp>/gpu.jsonl --out-dir $E [--reviews r1.json,r2.csv]
# 5) 사람 평가판 (Git 밖 폴더, 127.0.0.1 만)
node tools/vehicle-ai-eval/baseline.mjs review-board --manifest $M --raw $E/raw-results.json --images .,<data> --glb <tmp>/glb --thumbs <tmp>/thumbs --out <tmp>/board --serve 8765
# 6) 테스트
cd frontend && node --test tests/vehicleAiBaseline.test.js
```

## 파일

| 파일 | 내용 |
|---|---|
| `dataset-manifest.json` | 기준선 manifest v1 (sampleId · mode · difficulty · views · sha256 · viewRole · source · license · origin · expected · targetEligible) + 제외 후보와 이유 |
| `environment.json` | 하드웨어 · 드라이버 · PyTorch · Hunyuan commit · 체크포인트 sha256 · 실효 설정과 출처 · Ollama · 시각 |
| `baseline-run-1.json` | 환경 실패 실행 원본 (업로드 404, 집계 제외) |
| `baseline-run-2.json` · `baseline-run-3.json` | 측정 실행 원본 (hunyuan-e2e 출력) |
| `raw-results.json` | 집계에 쓴 줄 (+ 제외한 줄과 이유, 작업별 GPU 구간 값) |
| `summary.json` · `summary.csv` · `summary.md` | 모드별 · 모드 × 출처 지표, 합격선 항목별 판정 (자동 생성) |
| `human-review-template.json` | 사람 평가 질문 · 결함 종류 · CSV 열 · 합격선 · 평가 대상 샘플 |
| `failures/` | fallback · 잘못 통과 줄과 재현 방법 |
| `output-compare.png` | 합성 원본 ↔ 결과 썸네일 10 쌍 (저장소 테스트 자산 + 생성물, 개인정보 없음) |
