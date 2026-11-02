# 훈련 2. DB 지연

> 로컬/스테이징만. EC2 · 운영 DB 에서는 하지 않는다. 운영 훈련은 사용자 승인 후 사람이 한다.

## 전제

- 로컬 백엔드 + 로컬 Postgres (`compose.yml` 의 `postgres`, 또는 Testcontainers). 관리자 계정 1개.
- 풀 설정 (`application.yml` hikari): `DB_POOL_MAX` (기본 20), `DB_POOL_MIN_IDLE`, `DB_POOL_CONNECTION_TIMEOUT_MS` (기본 30000).
- 게임 tick 스레드는 DB 를 쓰지 않는다 (`TickDbGuard`). DB 가 느릴 때 tick p99 가 오르면 그 자체가 이상 신호 (`realtime.tick.db_access` 확인).

## 일으키는 법 (로컬)

둘 중 하나 또는 둘 다:

1. 풀 축소: `DB_POOL_MAX=3 DB_POOL_MIN_IDLE=1 DB_POOL_CONNECTION_TIMEOUT_MS=5000` 로 백엔드 재시작, 테스트 계정 몇 명 접속.
2. 느린 쿼리 · 잠금 — **로컬 DB 에만**:

   ```bash
   for i in $(seq 1 10); do docker compose exec -T postgres psql -U <user> -d <db> -c "select pg_sleep(120)" & done
   docker compose exec -T postgres psql -U <user> -d <db> \
     -c "begin; lock table players in access exclusive mode; select pg_sleep(60); commit;"
   ```

3. T0 기록.

## 운영 화면에서 보이는 것

- 개요: DB 풀 `hikaricp.connections.pending > 0` 경고, `hikaricp.connections.active = .max` 위험. API 응답 지연 · 타임아웃.
- tick p99 (`tick.time` · `tick.lag`) 는 원칙상 그대로여야 한다. 오르면 tick 안 DB 접근 의심.
- 백엔드 로그: `Connection is not available, request timed out`.

## 복구 손순서

1. 무거운 관리자 조회(통계 · 감사 · 조회 탭) 중지, 관리자 화면 새로고침 멈춤.
2. 오래 걸리는 세션 확인 · 종료 (로컬):

   ```sql
   select pid, now() - query_start as age, state, left(query, 80)
     from pg_stat_activity where state <> 'idle' order by age desc;
   select pg_terminate_backend(<pid>);
   ```

3. 풀 설정 원복 (env 지우고 재시작). 필요하면 영향 큰 기능을 잠시 끈다 (`MARKET_TRADE`, `CASINO` 스위치).
4. 풀 pending 0 · API 응답 정상 확인 → 끈 스위치 `DELETE` 로 원복.

## 잴 것

- 감지까지 (T1−T0): 풀 pending 경고가 개요에 뜰 때까지.
- 복구까지 (T2−T1): 원인 세션 종료 · 원복부터 pending 0 까지.

## 기록 칸

| 항목 | 값 |
|---|---|
| 날짜 · 환경 · 진행자 | |
| 방법 (풀 축소 / pg_sleep / 잠금) | |
| T0 / T1 / T2 | |
| 감지까지 / 복구까지 | |
| 막힌 점 · 고칠 것 | |
