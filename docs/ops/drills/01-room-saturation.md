# 훈련 1. 게임 방 포화

> 로컬/스테이징만. EC2 · 운영에서는 하지 않는다. 운영 훈련은 사용자 승인 후 사람이 한다.

## 전제

- 로컬 백엔드(arena 역할 포함) + Postgres(`compose.yml`) 실행, 관리자 계정 1개, 테스트 계정 여러 개(또는 봇).
- 한도는 노드마다 `ServerCapacity` 가 계산한다:
  - arena 묶음 `APP_CAPACITY_ARENA_BUDGET` (기본 2190), racing 묶음 `APP_CAPACITY_RACING_BUDGET` (기본 2190)
  - 방 1개 무게 `APP_CAPACITY_COST_SOCCER` · `_SURVIVAL` · `_DUCKBOAT` · `_KART` · `_RACING` (기본 54). 배틀로얄은 `BattleCapacityPolicy` 측정값.
- 넘치면 새 방 요청이 503 `SERVER_ROOMS_FULL` "지금 방이 꽉 찼어요" (돌던 방은 그대로).

## 일으키는 법 (로컬)

1. 한도를 방 2개 분량으로 낮추고 백엔드 재시작: `APP_CAPACITY_ARENA_BUDGET=108` (= 54 × 2).
2. 테스트 계정/봇으로 축구 · 서바이벌 방을 3개 이상 만든다. 3번째부터 `SERVER_ROOMS_FULL` 이 나와야 한다.
3. T0 기록.

## 운영 화면에서 보이는 것

- `GET /api/v1/admin/ops/overview`: 그 노드의 게임 방 사용/한도가 한도에 붙어 빨강, `room.count` · `room.players` (tag game) 증가, 위쪽 경고 목록.
- `GET /api/v1/admin/ops/nodes`: 그 노드 `capacity` 의 사용 ≈ 한도.
- 사용자: "지금 방이 꽉 찼어요" 토스트.

## 복구 손순서

1. 몰리는 게임의 새 방을 끈다 (진행 중 판은 유지):

   ```bash
   curl -b "$C" -H "$X" "$B/api/v1/admin/feature-switches"      # ROOM_SOCCER 의 version 확인
   curl -b "$C" -H "$X" -H 'Content-Type: application/json' -H 'Idempotency-Key: drill-room-001' \
     -X PUT "$B/api/v1/admin/feature-switches/ROOM_SOCCER" \
     -d '{"enabled":false,"expiresAt":"<1시간 뒤 ISO 시각>","reason":"훈련: 방 포화","expectedVersion":0}'
   ```

2. 원인 판단: 진짜 수요면 `APP_CAPACITY_ARENA_BUDGET` 상향 또는 노드 추가(운영은 배포 절차로). cost 설정 실수면 되돌린다.
3. 사용/한도가 내려가면 스위치 원복: `DELETE /api/v1/admin/feature-switches/ROOM_SOCCER` `{"reason":"훈련 종료"}`.
4. 로컬 env 원복 (`APP_CAPACITY_ARENA_BUDGET` 지우고 재시작).

## 잴 것

- 감지까지 (T1−T0): 첫 `SERVER_ROOMS_FULL` 부터 개요 화면 빨강까지 (개요는 10초 주기).
- 복구까지 (T2−T1): 스위치 끔 → 거절이 `FEATURE_DISABLED` 로 바뀜(1초 안) → 사용/한도 정상.

## 기록 칸

| 항목 | 값 |
|---|---|
| 날짜 · 환경 · 진행자 | |
| T0 / T1 / T2 | |
| 감지까지 / 복구까지 | |
| 막힌 점 · 고칠 것 | |
