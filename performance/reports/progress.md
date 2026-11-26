# 진행 상황 · 이어서 하기 (2026-11-26 기준)

다른 PC 에서 이어서 할 때 이 문서부터 읽는다. 측정이 끝나면 내용은 `test-results.md` · `bottleneck-analysis.md` 로 옮기고 이 파일은 지운다.

## 한 줄 요약

HTTP 측정은 끝났고 첫 병목(DB 연결 풀)을 숫자로 확인했다. WebSocket · AI NPC · 경제 동시성은 스크립트만 써 두고 **아직 한 번도 실행하지 않았다.** 서비스 코드는 아직 고치지 않았다.

## 끝난 것

- [x] 구조 분석 — [architecture-analysis.md](architecture-analysis.md)
- [x] k6 환경 — `performance/` (사용법은 [../README.md](../README.md))
- [x] HTTP: Smoke · Baseline · Load · High · Stress · 접속 폭주 · 처리 한계
- [x] 병목 1 확인 실험 (연결 풀 20 대 50)

## 측정 조건

- 측정 대상: `master` 461943da8 을 빌드한 jar (수정 전 = before)
- 한 PC(Windows 11 · RAM 31.5GB)에서 k6 · 백엔드(`-Xmx1g` · prod 프로필) · PostgreSQL 16(Docker)을 같이 돌렸다. **절대 수치가 아니라 상대 비교로만 읽는다.**
- 전용 DB `seoulisland_k6`, 테스트 계정 200개(`k6u0001`~`k6u0200`), 계정마다 코인 1,000,000
- 원본 결과: `performance/results/` (label 이 `before-` 로 시작)

## 결과 1 — 평소 사용 패턴 (요청 사이 0.5~1.5초 쉼)

| 시나리오 | VU | 시간 | RPS | p95 | p99 | 실패율 | TPS | 결과 |
|---|---|---|---|---|---|---|---|---|
| Smoke | 1 | 30초 | 4.8 | 26ms | - | 0% | - | 통과 |
| Baseline | 5 | 1분 | 4.5 | 25ms | 95ms | 0% | 0.40 | 통과 |
| Load | 20 | 3분 | 18.2 | 24ms | 90ms | 0% | 1.93 | 통과 |
| High | 50 | 5분 | 45.6 | 23ms | 92ms | 0% | 4.57 | 통과 |
| Stress | 25→100 | 8분 | 57.8 | 24ms | 32ms | 0% | 5.69 | 통과 |

- High(50 VU)에서 백엔드 CPU 평균 1% · 최대 6%, 힙 132MB, DB 연결 사용 평균 0.8개 · 최대 7개, 대기 0.
- **평소 패턴으로는 100명까지 여유롭다.** 응답 시간이 사람 수에 따라 늘지 않았다.

## 결과 2 — 접속 폭주 (5초 안에 모두 로그인 + 첫 화면 9개 API)

| 인원 | RPS | 로그인 p95 | 첫 화면까지 p95 | 실패율 | DB 연결 최대 |
|---|---|---|---|---|---|
| 50명 | - | 121ms | 284ms | 0% | - |
| 100명 | 183.7 | 285ms | 798ms (최대 880ms) | 0% | 20 / 20 (꽉 참) |

- 200명은 `미실행`.

## 결과 3 — 처리 한계 (쉬지 않고 계속 요청, 사람별 요청 상한 해제)

| 동시 요청 | 연결 풀 | RPS | 평균 | p95 | p99 | 실패율 | 풀 사용(평균/최대) | 풀 대기(평균/최대) |
|---|---|---|---|---|---|---|---|---|
| 10 | 20 | 313.7 | - | 49ms | - | 0% | 8 / 12 | 0 / 0 |
| 25 | 20 | 501.2 | - | 75ms | - | 0% | 16.6 / 20 | 2.6 / 8 |
| 50 | 20 | 507.1 | - | 145ms | 192ms | 0% | 17.3 / 20 | 22.3 / 32 |
| 50 (다시) | 20 | 504.9 | 80ms | 143ms | 207ms | 0% | 17.1 / 20 | 22.1 / 32 |
| 100 | 20 | 616.4 | 129ms | 236ms | 313ms | 0% | 17.0 / 20 | 60.7 / 83 |
| 50 | **50** | **643.7** | 64ms | 114ms | 149ms | 0% | 38.6 / 50 | 0.1 / 2 |
| 100 | **50** | **712.1** | 109ms | 197ms | 290ms | 0% | 40.1 / 50 | 35.1 / 52 |

- 백엔드 프로세스 CPU 는 내내 12~17%, 힙 150MB 안팎, GC 최대 10ms. PC 전체 CPU 는 57~76% (k6 · DB 가 같이 씀).
- 동시 100 · 풀 20 이 동시 50 보다 RPS 가 높게 나온 것은 판마다 흔들림(약 ±10%)으로 본다. 반복 측정은 `미실행`.

## 병목 1 — DB 연결 풀 대기 (확인됨)

**무엇이 먼저 나빠지나:** CPU · 메모리가 아니라 "DB 연결을 빌리려고 기다리는 시간"이 먼저 늘어난다.

근거 (동시 50 · 풀 20, `before-pool20-cap50`):

| 항목 | 값 |
|---|---|
| 요청 1건이 연결을 빌리는 횟수 | **4.33회** |
| 요청 1건의 DB 트랜잭션 수 | 4.62개 |
| 한 번 빌려서 쥐고 있는 시간 | 7.2ms |
| 한 번 빌릴 때 기다린 시간 | **10.0ms** (풀 50 에서는 0.03ms) |
| 요청 평균 응답 80ms 중 연결 대기 | 약 43ms (4.33 × 10.0) |
| PostgreSQL 에서 실제 실행 중인 연결 | 평균 3.6개 (20개 중) |
| 트랜잭션을 열어 둔 채 쉬는 연결 | 평균 7.0개 |

풀을 20 → 50 으로 늘리면 (코드 변경 없이 `DB_POOL_MAX=50`):

| 동시 요청 | RPS | p95 | 연결 대기(1회) |
|---|---|---|---|
| 50 | 505 → 644 (+27%) | 143 → 114ms (-21%) | 10.0 → 0.03ms |
| 100 | 616 → 712 (+16%) | 236 → 197ms (-16%) | 22.7 → 11.2ms |

읽는 법:

- 풀을 늘리면 대기가 사라져 처리량이 오른다 → **연결 풀이 병목이라는 가설은 맞다.**
- 다만 풀 50 에서는 "한 번 쥐고 있는 시간"이 7ms → 13ms 로 늘었다. 연결을 많이 열수록 DB 한 건이 느려진다(한 PC 에서 CPU 를 나눠 써서 더 심하게 보일 수 있음). 풀만 키우는 것은 한계가 있다.
- 더 근본적인 원인은 **요청 1건이 연결을 4번 넘게 빌린다**는 점이다. 코드로 확인한 내역:
  1. Spring Session JDBC 가 세션을 읽는다 (요청마다)
  2. `AccountStatusFilter` 가 `SELECT EXISTS(... accounts ... status='DELETED')` 를 한다 (요청마다 · `identity/auth/AccountStatusFilter.java`)
  3. 컨트롤러 · 서비스의 본래 조회
  4. Spring Session JDBC 가 마지막 접근 시각을 `UPDATE` 한다 (요청마다)
  - 1 · 4 가 실제로 요청마다 한 번씩인지는 설정 기본값으로 추정한 것이고, SQL 로그로 세어 보는 것은 `미확인`.

## 수정 후보 (아직 아무것도 고치지 않음 · 승인 필요)

| 후보 | 내용 | 기대 | 위험 |
|---|---|---|---|
| A. 풀 크기 조정 | 운영 `DB_POOL_MAX` 를 20 → 40 안팎 | 위 표의 효과. 코드 변경 없음 | 운영 DB `max_connections` · 서버 대수와 맞는지 확인 필요 (`미확인`) |
| B. 계정 상태 확인 캐시 | `AccountStatusFilter` 의 요청마다 조회를 짧은 메모리 캐시(예: 몇 초)로 | 요청당 연결 대여 1회 감소 | 탈퇴 직후 몇 초 동안 세션이 살아 있을 수 있음 → 보안 성격 변경이라 승인 필수 |
| C. 세션 마지막 접근 시각 기록 줄이기 | 요청마다 `UPDATE` 하지 않고 일정 간격으로만 | 요청당 쓰기 1회 감소 | 세션 만료 시각이 그만큼 부정확해짐 |

추천 순서는 A(설정만) → B → C. 무엇을 고르든 **같은 조건(cap50 · cap100)으로 다시 재서** 전 · 후를 비교한다.
핫픽스는 `master` 에서 브랜치를 따서 `master` 로 MR 을 낸다.

## 남은 것

- [ ] WebSocket: `websocket-load` c5 → c20 → c50 → c100 (dense · spread). **스크립트 첫 실행이라 검증부터.**
- [ ] AI NPC: `npc-load` mock(`NPC_MODE=relay`, LLM 없음) → llm(`NPC_MODE=direct`, 로컬 Ollama). 첫 실행.
- [ ] 경제 동시성: `run/economy.sh before-economy`. 첫 실행.
- [ ] (선택) Soak, 접속 폭주 200명, 반복 측정으로 흔들림 폭 확인
- [ ] 병목 정리 → 수정 승인 → 핫픽스 → after.jar 로 같은 조건 재측정
- [ ] 문서: `test-plan.md` · `test-results.md` · `bottleneck-analysis.md` · `optimization-results.md` · `portfolio-summary.md`
- [ ] 이 브랜치(`perf/k6-load-test-20261126`)를 `develop` 으로 MR

## 다른 PC 에서 이어서 하기

```bash
git fetch origin && git switch perf/k6-load-test-20261126

# 수정 전 기준 jar (master 461943da8)
git worktree add ../base 461943da8
(cd ../base/backend && ./gradlew bootJar -x test)      # build/libs/*.jar → before.jar 로 쓴다

docker compose up -d postgres objectstorage             # 컨테이너 이름: seoulisland-postgres
bash performance/run/start-server.sh <before.jar> before   # 전용 DB 를 새로 만든다
bash performance/run/seed.sh 200 1000000                    # 계정 200개 + 코인
bash performance/run/k6.sh smoke smoke before-smoke         # 환경 확인

# 이어서
bash performance/run/k6.sh websocket-load c5 before-ws-5
```

주의:

- PC 가 바뀌면 앞의 숫자와 **직접 비교할 수 없다.** 전 · 후 비교에 쓸 before 측정(최소 cap50 · cap100)은 새 PC 에서 다시 잰다.
- 메모리가 빠듯하면 측정이 끊긴다 (이 PC 에서 여유 6GB 아래로 내려갔을 때 한 번 끊김). 브라우저 탭을 닫고 돌린다.
- `.env` · `performance/run/.state/` 는 Git 에 없다. 테스트 비밀번호는 새 PC 에서 자동으로 새로 만들어진다.
