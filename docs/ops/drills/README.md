# 장애 훈련 절차서 (9번 작업 5장)

> **EC2 · 운영 DB · 운영 서버에서는 하지 않는다.** 아래 "일으키는 법"은 로컬(또는 따로 만든 스테이징)에서만 한다.
> 운영에서 하는 실제 훈련은 **사용자 승인 후 사람이**, 운영 사용자가 없는 시간에 한다 (`문종빈/1031/9번작업-추가할일-진행중.md` 8장 "남은 일").

| # | 시나리오 | 문서 | 주 지표 (2-e `GET /api/v1/admin/ops/overview`) | 첫 조치 |
|---|---|---|---|---|
| 1 | 게임 방 포화 | [01-room-saturation.md](01-room-saturation.md) | 게임 방 사용/한도, `room.count`, 503 `SERVER_ROOMS_FULL` | `ROOM_*` 스위치 끔 → 한도 조정 |
| 2 | DB 지연 | [02-db-latency.md](02-db-latency.md) | `hikaricp.connections.pending` · `active=max`, tick p99 | 무거운 관리자 조회 중지 · 풀/쿼리 확인 |
| 3 | 생성 Worker 실패 | [03-generation-worker-down.md](03-generation-worker-down.md) | `ai.worker.alive=0`, `generation.queue.oldest.age` | `GENERATION_SUBMIT` 끔 → worker 재시작 → retry |
| 4 | 신고 폭증 | [04-report-flood.md](04-report-flood.md) | 신고함 OPEN 수 | 묶어 보기 · 일괄 처리, 필요하면 점검 |

## 공통

- 관리자 API 는 `/api/v1/admin/**` (관리자 로그인 세션 + CSRF). 예시는 `$B`(예: `http://localhost:8080`), `$C`(쿠키 파일), `$X`(CSRF 헤더 한 줄) 를 가정한다.
- 기능 스위치 (`admin/ops/FeatureSwitch`):
  - `GET /api/v1/admin/feature-switches` — 목록 · `version`
  - `PUT /api/v1/admin/feature-switches/{code}` `{enabled, expiresAt?, message?, reason, expectedVersion}` + `Idempotency-Key` 헤더. `expiresAt` 은 7일 이내.
  - `DELETE /api/v1/admin/feature-switches/{code}` `{reason}` — 기본값(켜짐)으로 되돌림.
  - 1초 안에 모든 노드에 반영. 꺼지면 사용자는 503 `FEATURE_DISABLED` + 안내문.
  - code: `ROOM_SOCCER` `ROOM_SURVIVAL` `ROOM_DUCKBOAT` `ROOM_KART` `ROOM_RACING` `ROOM_BATTLE` `GENERATION_SUBMIT` `MARKET_TRADE` `CASINO`
- 점검: `POST /api/v1/admin/maintenance` `{startsAt, endsAt, message, autoEnd}`, `POST …/{id}/extend`, `POST …/{id}/end`.
- 노드 상태: `GET /api/v1/admin/ops/nodes` (노드 drain status 의 `capacity` 포함), 생성 대기열: `GET /api/v1/admin/ops/status`.
- 운영 개요 `GET /api/v1/admin/ops/overview` 는 2-e(`feat/admin-ops-overview`)에서 만든다. 화면은 10초마다 다시 부른다. 임계치 기본: CPU 80/95%, 힙 85/95%, tick p99 33/100ms, DB 풀 pending>0 경고 · active=max 위험, Worker alive 0 위험, 대기열 가장 오래된 작업 10분 경고, `realtime.tick.db_access` 증가 경고.
- 시간 재기: **T0** = 장애를 일으킨 시각, **T1** = 운영 화면에서 처음 경고를 본 시각, **T2** = 지표가 정상으로 돌아온 시각. 감지까지 = T1−T0, 복구까지 = T2−T1.
