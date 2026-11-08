# AI 자동차 품질 구현 · 검증 증거 (2026-11-08)

작업 지시: `문종빈/1108/3_AI자동차_품질_구현검증_Claude프롬프트.md` · 브랜치 `feat/1108-vehicle-ai-quality-verify` (기준 `origin/develop` `34780d75f`)
숫자 요약: [summary.md](summary.md) · 표: [summary.csv](summary.csv)

> 문서의 커밋 번호는 실험 때(develop 에 rebase 전) 번호다. MR 의 커밋과 대응:
> `defe1feda`→`db1591546` · `8152b7d9c`→`417012710` · `6a9b835e9`→`a26e753f0` · `9980f57c2`→`fcf3d56bf` · `746a3e520`→`0322ea3c7` · `9816cb560`→`b30dce425` (코드 같음)

## 환경

- PC: Windows 11 · **RTX 4050 Laptop 6GB** (NPC 용 Ollama 8B 와 GPU 공유 — 생성 중 `gpu_share` 가 Ollama 를 내림) · torch 2.6.0+cu124
- Hunyuan3D-2mv `hunyuan3d-dit-v2-mv-turbo` fp16 · LOW_VRAM · steps 5 · octree 256 · guidance 5.0 · `SEED_PER_INPUT=true`
- 백엔드: 이 worktree 를 local 프로필로 **8091** 포트에 따로 띄움 (다른 세션의 8080 서버 · DB 는 건드리지 않음)
  - DB `seoulisland_v1108`(같은 postgres 컨테이너의 새 DB) · 오브젝트 스토리지 로컬 s3mock · `GENERATION_COST_COINS=0`
  - 워커는 LocalWorkerLauncher 가 GPU hunyuan 으로 띄움 (가짜 provider 아님). 코드 바꿀 때마다 재기동 후 새 run id

```bash
cd backend && SPRING_PROFILES_ACTIVE=local SERVER_PORT=8091 DB_URL=jdbc:postgresql://localhost:5432/seoulisland_v1108 GENERATION_COST_COINS=0 ./gradlew bootRun
# 세트 C 이미지 (승인 차량 GLB 렌더)
ai-worker/.venv/Scripts/python tools/vehicle-ai-eval/render_view_pairs.py --out <data> --manifest <data>/setC-render.json
# 실행 (A·B 는 --share all, C 는 first)
PGDATABASE=seoulisland_v1108 node tools/hunyuan-e2e.mjs --base http://localhost:8091 --manifest <data>/setA.json --root <data> \
  --timeout-min 6 --grant 100000 --share all --run-id regression-run-4 --save-glb <glb>/regression-run-4 --out docs/evidence/vehicle-ai-2026-11-08/regression-run-4.json
node tools/vehicle-ai-eval/summarize.mjs docs/evidence/vehicle-ai-2026-11-08 regression-run-*.json realworld-run-*.json pairs-run-*.json
ai-worker/.venv/Scripts/python tools/vehicle-ai-eval/similarity_probe.py --glb-dir <glb> --pairs <pairs.json> --out similarity-probe.json
```

## 데이터셋 — [dataset-manifest.json](dataset-manifest.json)

이미지는 Git 에 넣지 않았다 (sha256 · 출처 · 라이선스만). 실제 사용자 사진 없음.

| 세트 | 수 | 내용 | 기대 |
|---|---:|---|---|
| A 회귀 | 10 | `assets/test/hunyuan-10` 합성 그림 5 · 합성 사진 5 (10-25 기준선과 같은 입력) | 전부 성공 |
| B 현실 | 10 | Wikimedia Commons 실사진 7 (CC0 / CC BY-SA, 사람이 크게 보이는 후보 제외) + 손그림 3 (옆 1 · 정면/뒷모습 2) | 전부 성공 |
| C 앞·옆 쌍 | 19 | 승인 차량 GLB(GT 5종 · 해치백) 렌더 12 (정상 6 · 다른 차 2 · 정면+정면 2 · 옆+옆 1 · 잘림 1) + 같은 차 연작 실사진 7 (정상 4 · 다른 차 2 · 정면+정면 1) | 정상 통과 · 불일치 INPUT_VIEW_MISMATCH |
| S 유사도 | 5 | A 입력의 색만 25° 바꾼 것 (중복 라벨용) | – |

## 결론

### 1. 이미 구현돼 있던 것 — 실제로 동작 확인

| 기능 | 확인 | 결과 |
|---|---|---|
| 앞·옆 일관성 검사 (`vehicle_views.check_views`) | 단위 + GPU 쌍 19 | 불일치는 GPU 전에 거절 · 결함 3개 발견 (아래) |
| seed / buildId (`build_id`, `SEED_PER_INPUT`) | 같은 코드 반복 29건 | buildId · seed · **GLB 바이트까지 29/29 동일** |
| 좌우 대칭 (`MAX_ASYMMETRY 0.06`) | 성공 결과 전부 | 최대 0.0201, 위반 0 · 결함 1개 (비대칭이 엉뚱한 실패로) |
| GLB 구조 검사 · 정규화 (`glb_check`, `normalize`) | 성공 결과 전부 + 다른 계정이 받은 GLB | 전부 통과 · B 가 받은 GLB = 생성 GLB (sha256) |
| 휠 마스크 · 선택 (`wheel_mask`, 게임 `wheelChoice`) | GLB extras + 프론트 단위 20건 | 바퀴 사라짐 · 두 벌 0. 기본 바퀴 선택 가능은 모델 몸통의 일부만 (summary) |
| 저장 · 선택 · 다른 계정 표시 · 주행 | `--share all` | 최종 30/30 (저장 → active-vehicle → B 가 `{t:vehicle}` + GLB 200 → A 의 `move.car.d` 를 B 가 20 m 받음) |
| 템플릿 대체 분리 집계 | 모든 실행 | `bodySource=template` 은 성공이지만 AI 모델 본체에 안 셈 |

### 2. 새로 고친 것 (모두 재현 테스트 먼저)

1. `INPUT_VIEW_MISMATCH` 가 실패 목록에 없어 '알 수 없는 문제 · 자동 재시도' 문구로 나감 → 입력 실패 · 다시 찍어 달라는 문구 (`defe1feda`)
2. 비대칭 모델 몸통이 `MESH_CONVENTION_VIOLATION`('바닥에 맞추지 못했어요')으로 작업 실패 → 품질 실패 `ASYMMETRIC` 로 템플릿 대체 (`8152b7d9c`)
3. 앞·옆 길이/폭 하한 1.0 → 같은 정면 두 장 · 넓은 정면 + 짧은 옆이 통과 → 1.3 (`6a9b835e9`)
4. 배경 있는 실사진 쌍은 경계 색 모델이 화면 전체를 차로 봐서 같은 차도 전부 CROPPED 거절 → 두 장 작업은 U2Net 분할(이미 워커에 있던 사진 분석용) 사용, 없으면 판단 보류 (`6a9b835e9`, `746a3e520`)
5. 한 장 실사진은 흰 판이 없어 그림 윤곽이 직사각형 → 멀쩡한 Hunyuan 몸통도 `SILHOUETTE_MISMATCH` 로 전부 템플릿 → 윤곽이 상자 0.97 이상이면 옆 윤곽 비교만 건너뜀, 품질 검사 v2 (`9980f57c2`)
6. 짧고 높은 차가 4.3 m 로 늘면 2.8 m 를 넘어 `OUTPUT_BOUNDS_INVALID` 작업 실패 → 품질 실패 `OUT_OF_BOUNDS` 로 템플릿 대체 (`9816cb560`)
7. 측정 도구: 매니페스트 · 앞옆 쌍 · 품질 수치 · p50/p95 · 공유+주행 전부 (`tools/hunyuan-e2e.mjs`), 렌더 · 유사도 · 요약 (`tools/vehicle-ai-eval/`)

### 3. 기존 차량과 지나치게 비슷한 결과 차단 — **DEFERRED**

- 구현 여부: 차량 유사도 검사는 없다 (백엔드는 한 작업 안의 같은 파일 · 같은 방향 중복만 막음).
- 실험 ([similarity-probe.json](similarity-probe.json)): 옆 · 위 · 앞 실루엣 IoU descriptor, 라벨 90쌍 (중복 7: 색 변경 5 · 좌우 반전 2 / 다른 차 83: 서로 다른 입력 45 · 생성 차 vs 승인 카탈로그 40).
  중복 최소 **0.688** < 다른 차 최대 **0.944** → **어떤 임계값도 오탐 0 · 누락 0 을 못 만든다** (descriptor 31 ms p50 로 속도는 문제없음).
  - 색만 바꾼 같은 그림도 한쪽이 템플릿으로 대체되면 모양이 달라진다 (0.71)
  - 합성 사진 세단끼리는 원래 모양이 비슷하다 (0.94) · 생성 차 vs 카탈로그 최대 0.86 (작은 차 ↔ 해치백)
- 보류 이유: 문서 조건 중 '라벨 데이터로 오탐 · 누락 확인'을 못 채움. 진짜 위험(사용자가 카탈로그 차를 그대로 베낌)을 대표하는 라벨이 없다.
- 다음 작업: ① 카탈로그 차를 찍은 사진 · 따라 그린 그림으로 '베낌' 양성 라벨 10쌍 이상 ② 템플릿 대체 결과는 비교에서 빼기
  ③ descriptor 에 바퀴 위치 · 지붕선 추가 후 재실험 ④ 통과하면 저장 직전 검사 + 관리자 근거(점수 · 가장 가까운 asset) 설계.

### 4. 남은 위험

- **실사진 AI 모델 본체 4/10**: 남은 실사진 템플릿 대체 2장은 TOO_WIDE (폭/길이 > 0.95, 배경이 섞인 몸통). 손그림 3장은 정면/뒷모습이라 대체가 맞다.
- **앞·옆 판정 미스 2/19**: 비율이 비슷한 다른 고전 세단 두 쌍 — 평균 차체 색 비교가 약하다 (청록 vs 금색이 0.13). 색 대신 분할 마스크 안 색 분포 비교가 다음 후보.
  U2Net 이 없는 워커(PHOTO_SEGMENTER=border)는 배경 섞인 실사진 쌍을 판단 보류한다 (막지 않음).
- **기본 바퀴 선택 가능**: 모델 몸통 중 일부만 (A 2/9 · B 2/4 · C 3/12) — 나머지는 바퀴 마스크가 MASK_SHARE 로 보류.
- 섬 WebSocket `welcome` 8 s 시간 초과 1/30 (원인 미확인).
- 이번 GPU 는 6GB 노트북용이라 시간이 10-25(8GB 데스크톱)보다 약 1.5 배.
- 브라우저 스모크(`smoke-vehicle-wheels` · `smoke-vehicle-release`)는 **BLOCKED**: 스크립트가 10-28 이후 바뀐 인증(11-04)·기본 차 지급 중단(`BASE_VEHICLE_DISCONTINUED`)을 반영하지 못해 로그인 · 첫 차 단계에서 멈춤.
  같은 여정은 위 GPU E2E(저장 → 선택 → 원격 → 주행 30/30)와 프론트 단위(wheelChoice · generationUx · drawingInputs 20/20)로 확인.
  또 develop 의 `frontend/src/game/engine.js` 가 없는 `boatFishingBlockedText` 를 import 해서 개발 서버에서 게임이 안 뜬다 (다른 작업 영역이라 고치지 않고 보고만).

## 파일

| 파일 | 내용 |
|---|---|
| `regression-run-1..4.json` · `realworld-run-1..3.json` · `pairs-run-1..3.json` · `similarity-variants-run-1.json` | hunyuan-e2e 원본 (줄마다 jobId · buildId · seed · 품질 · GLB sha256 · 공유) |
| `summary.md` · `summary.csv` | 표 |
| `reproducibility.json` | 같은 코드 실행끼리 buildId · seed · GLB 비교 |
| `similarity-probe.json` | 유사도 실험 90쌍 |
| `realworld-run-2-model-bodies.png` | 실사진에서 새로 통과한 모델 몸통 4대 + 템플릿 1대 (생성 GLB 렌더) |
| `failures/failures.json` · `failures/README.md` | 실패 · 대체 · 미스 줄과 재현 방법 |
