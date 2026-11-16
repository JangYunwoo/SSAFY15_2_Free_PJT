# RunPod 차 생성 Pod 켜기 · 끄기 (worker + 착석 채팅 relay)

한 Pod(RTX 4090 24GB)에서 **차 생성 worker** 와 **착석 · 외형 채팅 relay(Ollama qwen3:8b)** 를 같이 돌린다.
종빈 PC 의 relay 가 꺼져 있어도 채팅 수정이 된다.

| 항목 | 값 |
| --- | --- |
| Pod | `seoulisland-car-worker-20261113-migration` (ID `bgvpwejb4ca1ah`) |
| ROOT (Volume, Stop 해도 남음) | `/workspace/seoulisland-car-20261113` |
| 컨테이너 실행본 (Stop 하면 사라짐) | `/root/rt` (venv · ollama), `/root/.config/seoulisland-worker/worker.env` |
| 스크립트 | 저장소 `deploy/runpod-car/` → Pod `$ROOT/deploy/` |
| relay 소스 | 저장소 `npc-relay/relay.py` → Pod `$ROOT/relay/npc-relay/relay.py` |
| 인증 | worker 전용 credential `runpod-car-20261113` 하나로 worker 와 relay 모두 접속 (Pod env `WORKER_SECRET`) |

relay 는 `NPC_RELAY_SEAT_ONLY=true` 로 떠서 **seat 작업만** 받는다 (NPC 대화 · 목소리 · 말 벡터 · plan 은 받지 않음).
worker 는 `GPU_SHARE=false` 로 떠서 생성 중에도 qwen3:8b 를 내리지 않는다 → 생성 중 채팅도 처리.

## 켜기

1. RunPod 콘솔에서 Pod **Start** (비용 발생 — 승인 후). Connect 의 SSH 포트 · IP 를 본다 (매번 바뀔 수 있음).
2. 접속: `ssh -i C:\Users\jngbn\.ssh\runpod_car_20261113_access -p <포트> root@<IP>`
3. Pod 안에서:

   ```bash
   bash /workspace/seoulisland-car-20261113/deploy/start-all.sh
   ```

   인증 파일 복원 → OS 라이브러리 → Python · Ollama 압축본 복원 → worker → Ollama + qwen3:8b → relay 순서.
   마지막에 요약이 나온다. 정상이면:

   ```
   worker : worker initialized: id=runpod-car-20261113 provider=hunyuan protocol=3 readyModes=[...]
   relay  : seat-readiness true (..Z 서버 204)
   ollama : qwen3:8b 로드됨
   ```

   다시 실행해도 이미 떠 있는 것은 새로 띄우지 않는다. 상태만 볼 때: `bash $ROOT/deploy/status-all.sh`
4. 운영 서버 로그 확인 (읽기 전용): `NPC 릴레이 연결됨: runpod-car-xxxx kind=seat` 줄, 관리자 운영 상태의 worker presence.

## 끄기

```bash
bash /workspace/seoulisland-car-20261113/deploy/stop-all.sh
```

- worker 에 SIGTERM → 새 작업을 받지 않고 진행 중 작업을 끝까지 보고한 뒤 종료 (최대 20분 기다림).
- 그다음 relay · Ollama 종료. 끝에 관리 대상 프로세스 0 을 보여 준다.
- **exit 3 이면 성공이 아니다.** 진행 중 작업이 안 끝났거나 프로세스가 남았다. Pod 를 Stop 하지 말고 확인한다.
  강제 종료(kill -9)는 하지 않는다.
- 운영 서버에서 live lease 0 을 확인한 뒤 (`observe_connection.sh` 또는 관리자 `GET /api/v1/admin/ops/status`)
  RunPod 콘솔에서 **Stop**.

## 최초 설치 (한 번만)

PC 에서 스크립트와 relay 를 올린다 (저장소 루트에서):

```bash
scp -i ~/.ssh/runpod_car_20261113_access -P <포트> -r deploy/runpod-car root@<IP>:/workspace/seoulisland-car-20261113/deploy
ssh ... 'mkdir -p /workspace/seoulisland-car-20261113/relay/npc-relay'
scp ... npc-relay/relay.py root@<IP>:/workspace/seoulisland-car-20261113/relay/npc-relay/relay.py
```

Pod 안에서 `bash $ROOT/deploy/install-persistent.sh` — 이미 있는 것은 건너뛴다.

| 만드는 것 | 위치 | 크기(대략) |
| --- | --- | --- |
| Python 3.11 실행 환경 압축본 (`requirements-linux.lock` 고정) | `$ROOT/python-runtime.tar.gz` + `.sha256` | 3.4GB |
| Ollama v0.40.12 바이너리 압축본 (릴리스 sha256 검증) | `$ROOT/ollama/ollama-runtime.tar.gz` + `.sha256` | 2GB 안팎 |
| qwen3:8b (`OLLAMA_MODELS`) | `$ROOT/ollama-models/` | 5.2GB |

Volume 에서 Python 패키지를 바로 import 하면 느려서, 압축본을 컨테이너(`/root/rt`)에 풀어 실행한다.
Volume 남은 공간이 모자라면 멈춘다 — 지울 파일(예: `venv.broken`)은 사람이 정한다.

## 문제 해결

| 증상 | 확인 · 조치 |
| --- | --- |
| `단계 '인증 파일 복원' 에서 멈춤` | Pod env 의 `WORKER_SECRET`(RunPod 관리형 Secret 참조)가 빠졌다. 값은 출력하지 말고 Pod 설정을 본다. |
| `압축본 없음` | 최초 설치가 안 됐다 → `install-persistent.sh`. |
| `worker 프로세스가 끝남` | 출력된 `worker.log` 꼬리를 본다. GPU 잠금이면 stop 후 몇 초 기다렸다 다시 start. |
| worker 준비가 10분 넘게 걸림 | 스레드 env(`OMP/MKL/OPENBLAS_NUM_THREADS=16`)가 빠졌는지 `worker-run.sh` 확인. |
| relay seat-readiness 없음 | `reports/relay.log`. 401 이면 credential, 404 면 서버 `VEHICLE_SEAT_CHAT_ENABLED` 꺼짐. qwen3:8b 가 `/api/tags` 에 없으면 설치. |
| 게임에서 `RELAY_OFFLINE` | relay 가 30초 넘게 준비 신호를 못 보냈다. `status-all.sh`, `relay.log`. 5분 쉬면 모델이 내려가고 다음 채팅 때 다시 올라간다(몇 초). |
| `stop-all` exit 3 | 진행 중 생성이 안 끝났다. Pod 를 Stop 하지 말고 worker.log · 서버 lease 를 확인. |

로그: `$ROOT/reports/worker.log`, `ollama.log`, `relay.log`. 비밀값을 로그 · 화면에 옮기지 않는다.

## 시험

GPU 없이 Linux(또는 Docker `python:3.12-slim` + `procps curl util-linux`)에서:

```bash
bash deploy/runpod-car/tests/test-start-stop.sh   # 기동 · 재실행 중복 없음 · 정상 종료 · 실패 단계 · 시간 초과 · 인증 없음
bash deploy/runpod-car/tests/test-restore.sh      # 압축본 복원 · 재실행 건너뜀 · 손상 거부
python3 -m unittest deploy/runpod-car/tests/test_runpod_car.py
```
