# EC2 부하 테스트 계획 (1025 TODO 14번)

> 로컬(S0 ~ S12)에서는 100 · 150명이 통과했다 ([S12 최종](results/S12-final-2026-10-25.md)).
> 로컬 PC 는 22코어, 운영 EC2 는 4 vCPU 라서 **진짜 서버에서 한 번 재야** 운영 숫자로 말할 수 있다.
> 설계: [서버 다듬기 · 관리자](../designs/server-scale-and-admin.md) E-3 "운영(EC2)" · E-4 합격 기준

## 한 줄

팀원이 안 쓰는 시간에, 팀원 PC 2~3대에서 봇을 나눠 EC2 섬에 붙여 50명 → 100명 → 100명 + 게임방 5개를 각 10분 이하로 재고, 끝나면 봇 계정을 정리한다.

## 정할 것 (사람)

| 항목 | 기본안 | 결정 |
|---|---|---|
| 날짜 · 시간 | 팀원 접속이 없는 시간 (예: 평일 아침 9시 전) · 1시간 잡기 | |
| 부하 PC | 팀원 PC 2~3대 (IP 가 달라야 함, 아래 "요청 제한") | |
| 서버 지표 | 운영자 PC 에서 SSH 터널로 actuator 읽기 (`~/.ssh/K15B206T.pem`) | |
| 공지 | 팀 채널에 시작 30분 전 · 시작 · 끝 | |

## 왜 PC 여러 대인가 — 요청 제한

- 운영 백엔드는 **IP 하나당 상태 변경(POST) 요청을 분당 60번**만 받는다 (`RATE_LIMIT_MAX_REQUESTS`, 기본 60).
- 봇 하나가 처음 붙을 때 가입 + 로그인 = POST 2번. 100명을 한 PC 에서 붙이면 200번 → 막힌다.
- 그래서: PC 마다 봇 ~35명, 그리고 `--login-per-min 25` 로 천천히 들어온다. 두 번째 판부터는 같은 계정을 재사용(로그인만, POST 1번)하니 `--login-per-min 50`.
- 운영 설정은 바꾸지 않는다 (진짜 사용자 조건 그대로).

## 준비 (테스트 전날까지)

1. 각 부하 PC: 저장소 main 받기, Node 22 이상. `tools/perf/` 만 쓴다 (백엔드 · DB 필요 없음).
2. 운영자 PC: EC2 SSH 확인 → 지금 켜진 색(blue 8081 / green 8082) 확인
   ```bash
   ssh -i ~/.ssh/K15B206T.pem ubuntu@k15b206.p.ssafy.io 'curl -s localhost:8081/actuator/health; echo; curl -s localhost:8082/actuator/health'
   ```
3. 송신량 계산: v2 프로토콜 100명 전원 이동이면 섬 송신 약 214 KB/s (S12-A-100) → 10분에 약 0.13 GB. 3판 합쳐 1 GB 이하.

## 판 (각 10분 이하, 앞 판 결과를 보고 다음 판)

봇 아이디는 `--bot-prefix ec2` → `ec2r0` · `ec2r1` …(섬) · `ec2g0` …(게임방) · `ec2s0` …(느린 봇). PC 마다 번호가 겹치지 않게 **PC 별로 접두어를 다르게** 한다: PC1 `ec2a`, PC2 `ec2b`, PC3 `ec2c` (정리 SQL 이 둘 다 잡는다).

| 판 | 내용 | PC 당 명령 (PC 3대 기준) |
|---|---|---|
| EC2-A-50 | 섬 50명 전원 이동 | `--scenario A --users 17 --duration 600 --moving 1 --spread clusters --proto v2` |
| EC2-A-100 | 섬 100명 전원 이동 | `--scenario A --users 34 …` |
| EC2-C-100-r5 | 섬 100 + 게임방 5 | PC1 만 `--scenario C --users 34 --rooms soccer:2,survival:2,kart:1`, 나머지는 A 34명 |

명령 전체 (PC1 예):

```bash
# 운영자 PC 에서 지표 터널 (켜진 색이 8081 이면)
ssh -i ~/.ssh/K15B206T.pem -N -L 18090:localhost:8081 ubuntu@k15b206.p.ssafy.io &

node tools/perf/loadtest.mjs --base https://k15b206.p.ssafy.io --scenario A --users 34 --duration 600 --warmup 30 \
  --moving 1 --spread clusters --proto v2 --bot-prefix ec2a --login-per-min 25 \
  --metrics-base http://localhost:18090 --label EC2-A-100-pc1 \
  --out docs/perf/results/ec2/EC2-A-100-pc1.json --md docs/perf/results/ec2/rows.md
```

- 섬에서 봇 이름을 `bot1` · `bot2` … 로 보이게 하려면 `--bot-name bot` 을 붙인다 (PC 여러 대면 `--bot-from 35` 처럼 번호를 나눔). 닉네임은 가입할 때 정해지니 **처음 쓰는 `--bot-prefix`** 와 같이 쓴다.
- `--metrics-base` 는 터널을 연 PC(운영자 PC) 한 대만 넣는다. 다른 PC 는 빼면 봇 쪽 숫자(받은 state/s · 끊김)만 남긴다.
- 섬 정원은 운영 기본 100명 — 100명 판에 팀원이 들어오면 자리가 모자라니 그 시간엔 들어오지 말아 달라고 공지.

## 바로 멈추는 조건

- 봇 쪽: 오류율 5% 넘음 · 서버가 끊은 소켓이 생김 · 봇 state/s 가 5 아래로
- 서버 쪽 (터널 PC): 섬 tick 지연 p99 1초 넘음 · CPU 90% 넘음 · readiness 가 503
- 멈추기: 각 PC 에서 Ctrl+C (봇은 소켓을 닫고 나간다). 서버를 재시작할 일은 없다.

## 끝나고

1. **봇 정리**: [`tools/perf/ec2-bot-cleanup.sql`](../../tools/perf/ec2-bot-cleanup.sql) — 먼저 1) 로 몇 명인지 보고(팀원 아이디가 섞이지 않았는지), 2) 로 DELETED.
   ```bash
   ssh -i ~/.ssh/K15B206T.pem ubuntu@k15b206.p.ssafy.io
   # EC2 안에서 운영 DB 에 psql 로 붙어 BEGIN; → 1) → 2) → 숫자 확인 → COMMIT;
   ```
2. 결과: `docs/perf/results/S13-ec2-YYYY-MM-DD.md` — 로컬 S12 와 같은 표에 나란히, E-4 합격 기준 칸마다 통과 / 실패.
3. 1025 TODO 14번을 ✅ 로, 못 넘은 항목은 16번(분리 근거)으로 넘긴다.

## E-4 합격 기준 (그대로)

| 항목 | 기준 | 로컬 S12 (100명) | EC2 |
|---|---|---|---|
| 섬 tick 지연 p99 | 150ms 미만 | 0 ms | |
| 축구 · 서바이벌 tick 지연 p99 | 75ms 미만 | 16.8 ms | |
| 서버가 닫은 WebSocket | 0 | 0 | |
| API p95 | 1초 미만 | 263 ms | |
| CPU | 70% 미만 | 2.1% (22코어 기준) · EC2 추정 약 12% | |
| 섬 송신 (100명 전원 이동) | 1 MB/s 미만 | 214 KB/s | |
| heap (GC 뒤) | 계속 늘지 않음 | 82 MB | |
