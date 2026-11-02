# 훈련 3. 생성 Worker 실패

> 로컬/스테이징만. EC2 · 운영에서는 하지 않는다. 운영 훈련은 사용자 승인 후 사람이 한다.

## 전제

- 로컬 백엔드 + `ai-worker/` 프로세스 실행 중, 테스트 계정으로 AI 생성 제출 가능.
- `ops/OpsMonitor` 가 worker heartbeat 로 `ai.worker.alive`, `generation.queue.depth`, `generation.jobs.running`, `generation.queue.oldest.age`, `generation.jobs.stale` 를 낸다.

## 일으키는 법 (로컬)

1. ai-worker 프로세스를 끈다 (Ctrl+C 또는 프로세스 종료).
2. 테스트 계정으로 생성 작업 2~3개 제출 → 대기열에 쌓인다.
3. T0 기록.

## 운영 화면에서 보이는 것

- 개요: `ai.worker.alive = 0` 위험, `generation.queue.depth` 증가, `generation.queue.oldest.age` 증가 (10분 넘으면 경고), 돌던 작업은 `generation.jobs.stale`.
- `GET /api/v1/admin/ops/status`: 생성 대기열 JSON.

## 복구 손순서

1. 새 제출 막기: `PUT /api/v1/admin/feature-switches/GENERATION_SUBMIT`
   `{"enabled":false,"expiresAt":"<1시간 뒤>","reason":"훈련: worker 다운","expectedVersion":<version>}` + `Idempotency-Key`.
   사용자는 503 `FEATURE_DISABLED` 안내를 받는다.
2. worker 재시작 → `ai.worker.alive ≥ 1` 확인.
3. 실패 · 멈춘 작업 재시도: `POST /api/v1/admin/generation/jobs/{id}/retry` (관리자 생성 탭).
4. 대기열이 줄면 `DELETE /api/v1/admin/feature-switches/GENERATION_SUBMIT` `{"reason":"훈련 종료"}`.

## 잴 것

- 감지까지 (T1−T0): worker 종료부터 `alive=0` 표시까지 (heartbeat 주기 영향).
- 복구까지 (T2−T1): 재시작부터 대기열이 비고 `oldest.age` 정상까지.

## 기록 칸

| 항목 | 값 |
|---|---|
| 날짜 · 환경 · 진행자 | |
| T0 / T1 / T2 | |
| 감지까지 / 복구까지 | |
| retry 한 작업 수 · 남은 실패 수 | |
| 막힌 점 · 고칠 것 | |
