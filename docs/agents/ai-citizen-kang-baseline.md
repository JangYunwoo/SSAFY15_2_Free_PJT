# AI 시민 자율계획 프로토타입 0단계: 강신일 기준선

> 상태: 0단계 구현 (2026-11-10)
>
> 기준: `origin/master` `5a7a08698cd31c4b472e205b2f395cc1c916b2d4` · 브랜치 `codex/ai-citizen-kang-baseline`
>
> 상위 설계: `origin/develop` 의 `docs/agents/ai-citizen-autonomous-planning-prototype.md` (master 에는 아직 없다. 읽기만 했고 병합하지 않았다)

이번 단계는 **강신일 한 명의 카드와 집 마련 목표 연결**만 한다. AI Planner · LLM · RunPod 연결, 운영 DB 변경, 실제 집값 변경, 문현우 · 서연주는 하지 않는다. DB 마이그레이션도 만들지 않았다.

---

## 1. 결정: 강신일은 새 전용 계정

기존 에이전트 카드(`agents/cards/*.json`, DB `agent_cards`)의 이름만 바꾸지 않는다. 소유권 · 기억 · 통계가 섞이기 때문이다.

| 항목 | 내용 |
|---|---|
| 카드 파일 | `agents/prototype/ai-citizen/kangsinil.card.json` |
| 넣는 방법 | 기존 관리자 API `POST /api/v1/admin/agents/import` (관리자 화면 "여러 장 만들기"와 같은 길) |
| 로그인 id | 서버가 새로 만든다 (`agent` + 12자리). 파일에는 넣지 않는다 |
| 비밀번호 | 실행기 환경변수 `AGENT_PASSWORD` (커밋하지 않음) |
| 에이전트 인정 | `agent_cards` 에 켜진 행이 있으면 (`AgentAccounts.isAgent`). `app.agents.login-ids` 설정은 건드리지 않는다 |

카드 파일을 `agents/cards/` 에 넣지 **않은** 이유: 그 폴더는 실행기가 켜질 때 모두 띄운다. master 는 운영 배포 브랜치라서 넣으면 운영 섬에 강신일이 나타난다. 프로토타입 폴더에 두면 관리자가 개발 · 시험 · 데모 서버에 직접 가져오기 전까지 어디에도 생기지 않는다.

### 카드 구조

| 칸 | 값 | 뜻 |
|---|---|---|
| `nickname` | 강신일 | |
| `summary` | 탐구적이고 독립적이며 책임감 있는 시민 | 성격 설명 (판단 · 채팅 보조 입력) |
| `personalityType` | `CURIOUS` | 기존 성격 목록에서 탐구적에 해당 |
| `stats` | 탐험 80 · 생활 60 · 스토리 45 · 게임 30 · 사교 30 | 탐구(탐험 최고) · 독립(사교 낮음) |
| `saving` / `risk` / `casino` | 75 / 40 / never | 책임감: 저축형 → 기존 planner 의 현금 경로, 도박 안 함 |
| `loanOk` | true | 다음 단계에서 대출을 후보로 비교할 수 있게 (시작 상태는 대출 없음) |
| `goalTypes` | `["HOME_OWNER"]` | 기존 목표 종류 |
| `wish` · `firstGoal` | 스스로 집을 마련해 | 화면에 보이는 목표 문구 |

성격은 행동을 정해 두는 표가 아니다. 기존 가중치(`personality.mjs`, `GOAL_TYPE_WEIGHTS`)로만 쓰인다.

## 2. 집 마련 목표 연결 (기존 계약 재사용)

새 `BUY_HOME` 목표 종류는 만들지 않았다. 흐름은 전부 기존 코드다.

```text
card.goalTypes = ["HOME_OWNER"]
→ agents/planner.mjs GOAL_TYPE_LONGS.HOME_OWNER
   = { key: 'long.home', kind: 'own_home', doneWhen: { homesAtLeast: 1 }, priority: 90 }
→ expand(): 저축형(saving ≥ 60) → 현금 경로 mid.home.save.cash (목표 = ⌈집값 / 0.85⌉)
            돈이 모이면 mid.home.buy.cash (kind buy_home — 중기 목표 이름, 목표 종류 아님)
→ PUT /api/v1/agent/goals 로 서버 목표 원장(agent_goals)에 기록
→ 완료는 서버가 원장으로 판정: homesAtLeast = 활성 PROPERTY 자산 수 (AgentBoard)
```

주의: `homesAtLeast` 는 자산 종류를 가리지 않고 PROPERTY 를 센다 (배치형 단독주택 · 오피스텔 · 아파트 모두 포함, 차고 · 농장이 남아 있으면 그것도). 데모 전에 강신일이 PROPERTY 를 하나도 갖지 않았는지 확인해야 한다.

## 3. 데모 주택 후보

모든 마이그레이션을 적용한 뒤 판매 중인 주거 매물 (`GET /api/v1/properties`, 가격 = `property_parcels.base_price`):

| 후보 | parcel_code | id | 종류 | 지금 가격 |
|---|---|---|---|---:|
| 1 (권장) | `SONGPA-OFT1-201` 송파 별빛오피스텔 201호 | `50000000-0000-0000-0000-000000000909` | OFFICETEL | 5,000 |
| 2 | 같은 건물 다른 호실 (202~602) | `…910` ~ `…918` | OFFICETEL | 5,000 |
| 3 | `SONGPA-APT1-101` 송파 햇살아파트 101호 | `…904` | APARTMENT | 7,000 |
| 참고 | 배치형 단독주택 (`POST /api/v1/home-sites/purchase`) | — | HOMESITE | 10,000 (`shared/home-sites.json`, 모든 집 공통) |

**2,000냥 근처 매물은 없다.** 가장 싼 집이 5,000냥이다. 옛 1,500 · 3,000냥 종로 매물은 V20261026041813 에서 판매 중지, 그 밖의 주택은 V68 · V20261026072951 · V20261029061652 에서 중지 · 삭제됐다.

권장: 오피스텔 1개 호실을 데모 주택으로 쓴다. 단독주택은 가격이 전체 공통 규칙이라 한 채만 바꿀 수 없다.

### 지정 방법 (다음 단계, 이번에 하지 않음)

- 한 매물의 가격을 바꾸는 관리자 API는 **없다** (admin/content · admin/economy 확인). 지금 바꾸려면 SQL 뿐이다.
- 두 가지 길:
  1. 개발 · 데모 DB 에서만 `UPDATE property_parcels SET base_price = 2000 WHERE parcel_code = 'SONGPA-OFT1-201'` (원래 값 5,000 기록 → 끝나면 되돌림). 운영 DB 에서는 하지 않는다. `property_price_history` 에 트리거로 기록이 남는다.
  2. 설계 문서 5.3 대로 "전용 데모 주택 한 채"에만 적용되는 관리자 시나리오 기능(권한 · 감사 로그 · 복구)을 만든다. 필요하면 `./scripts/new-migration.sh` 로 데모 전용 매물을 따로 추가한다 (운영 매물 가격을 바꾸지 않게).
- 강신일이 다른 매물을 고르지 않게: planner `pickHome` 은 판매 중 · 살 수 있는 매물 중 위험 성향으로 고른다 (risk 40 → 싼 쪽). 데모 주택을 2,000 으로 내리면 가장 싼 매물이 되어 선택된다. 다만 `pickHome` 은 종류를 거르지 않으므로 다른 판매 중 매물이 더 싸지 않은지 함께 확인한다.

## 4. 시작 상태 설정: 1,500냥 · 무주택 · 무대출

**개발 · 시험 · 데모 서버에서만.** 운영 서버에서 강신일을 만들거나 지갑을 바꾸지 않는다.

1. 강신일 넣기 (관리자 로그인 · CSRF 필요)
   ```text
   POST /api/v1/admin/agents/import
   { "cards": [ <kangsinil.card.json 내용> ], "reason": "AI 시민 프로토타입 데모" }
   → results[0].loginId 기록
   ```
2. 실행기를 강신일만 켠다 (가입 · 외모는 실행기가 처음 접속할 때 한다)
   ```bash
   AGENT_BASE=<데모 서버> AGENT_PASSWORD=<비밀, 커밋 금지> AGENT_ONLY=<loginId> node agents/runner.mjs
   ```
   필요하면 관리자 `POST /api/v1/admin/agents/duty { playerIds:[강신일], onDuty:true }` 로 출근 고정.
3. 보유금 1,500 맞추기: 잔액을 직접 정하는 API 는 없고 더하고 빼는 API 만 있다.
   ```text
   GET  /api/v1/admin/players/{playerId}              → 지금 잔액 c
   POST /api/v1/admin/players/{playerId}/coin-adjustments
        Idempotency-Key: <새 값>
        { "amount": 1500 - c, "reason": "AI 시민 데모 시작 상태", "mail": false }
   ```
   감사 로그가 남는다. 새 계정의 가입 보상이 있으면 그만큼 빼게 된다.
4. 무주택 확인: 강신일 세션 `GET /api/v1/me/properties` 가 비어 있음 (서버 `homesAtLeast` 사실도 0).
   새 계정이라 보통 비어 있다. 이미 집이 있으면 데모 계정을 지우고(`DELETE /api/v1/admin/agents/cards/{loginId}`) 다시 가져오는 쪽이 안전하다.
5. 무대출 확인: 강신일 세션 `GET /api/v1/loans` 에 ACTIVE 대출 없음. 다른 사람 대출을 보거나 지우는 관리자 API 는 없다. 새 계정은 대출이 없으므로 다시 가져오기로 해결한다.
6. 목표 확인: `GET /api/v1/agent/goals` (강신일 세션) 또는 관리자 에이전트 화면에서 `long.home` ACTIVE.

## 5. 검증

| 확인 | 방법 | 결과 |
|---|---|---|
| 카드 로딩 · 계정 분리 · 성격 · 목표 · 기존 경로 | `node --test agents/test/ai-citizen-kang.test.mjs` | 자동 |
| 서버 카드 검사 · 새 계정 · 다른 사용자 지갑 불변 · `long.home` 원장 기록 · 일반 사용자 거절 | `AiCitizenKangCardApiTest` (affected-tests 가 agent 패키지 선택) | 자동 |

### 실환경 미확인 (데모 서버에서 해야 함)

- [ ] 데모 서버에 강신일 가져오기 → 실행기 로그인 · 섬 입장 · 기존 행동 하나(낚시 등) 수행
- [ ] 실행기가 실제로 `long.home` 을 원장에 올리는지 (관리자 화면)
- [ ] 1,500 맞추기 · 무주택 · 무대출 실제 값
- [ ] 데모 주택 가격 조정 방법 결정 (3절)
- [ ] 교대 명단(자동 출근)이 강신일을 퇴근시키지 않는지
- [ ] 운영 배포 SHA (이번에 확인하지 않음)

## 6. 다음 단계 (1단계)

- 데모 주택 방식 확정 (SQL 임시 조정 vs 전용 매물 · 관리자 시나리오 기능)
- `world-state-v2` 에서 Planner 입력 필드 고르기, `home-planner-input-v1` · `home-plan-v1` 스키마
- 강신일에게만 여는 기능 플래그, precheck · decide 연결, 규칙 선택 기준선 기록
