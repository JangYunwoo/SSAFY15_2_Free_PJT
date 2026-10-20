# ERD·API 명세 대조와 충돌 검증

검토일: 2026-10-19 (한국 시간)
기준: 저장소 `docs/erd-api-design.md`의 MVP 2 범위.

## 최신 연동 변경 (S15P31B206-52)

아래 본문은 최초 백엔드 검토 이력이다. 이후 승인한 설계에 따라 프론트를 수정해 세션·CSRF·배열·questRunId·available 계약을 연결했고, V3로 경동시장 배치를 적용했다. 현재 화면 검토와 실행 방법은 [FRONTEND_REVIEW.md](FRONTEND_REVIEW.md), 검증 결과는 [FRONTEND_VALIDATION.md](FRONTEND_VALIDATION.md)를 참고한다. 기존 데모 API·WebSocket 차단과 자동 데이터 이전 미지원은 유지한다.

## 판정

명세를 기반으로 구현했다. 회원 인증·수집·전달·중복 지급 방지·영속성이라는 MVP 2 백엔드 핵심 계약은 검증을 통과했다.
다만 **문서 전체와 완전히 동일하거나 기존 프론트와 바로 호환되는 상태는 아니다.** 아래 차이점을 남긴다.
첫 재검증에서는 테스트 2개를 추가했고, MR 준비 검토에서는 지갑 잔액·원장을 같은 스냅샷으로 조회하도록 보완했다.

## 항목별 대조

| 명세 | 구현·증거 | 판정 |
|---|---|---|
| §6~7 회원·인증·플레이어 분리 | `accounts`, `auth_identities`, UUID `players`, 계정/닉네임 고유 제약 | 일치 |
| §6~7 아이템·인벤토리·원장 | `item_definitions`, `inventory_stacks`, `item_transactions`, 수량/예약량 CHECK | 일치 |
| §6~7 코인·업무 작업 | `coin_transactions`, `business_operations`, 요청 해시·응답·고유 제약 | 일치 |
| §6~7 퀘스트·콘텐츠·NPC·스폰 | `content_versions`, `npc_definitions`, `quest_definitions`, `quest_runs`, `collectible_spawns`, `player_collect_events` | 일치 |
| §7.10 한 진행 중 퀘스트 | `uq_active_quest_run` partial unique index + 사용자별 쓰기 잠금 | 일치 |
| §7.11 같은 스폰 회차 중복 방지 | 사용자/스폰/회차 UNIQUE, 서버 시각으로 회차 계산 | 일치 |
| §8.1 signup/login/logout/me | 명시된 경로·요청 필드·상태 코드, BCrypt·JDBC 세션 | 일치 |
| §8.2 quests/accept/me quest-runs | 수락 201, 목표·보상 스냅샷, 상태 필터·타인 기록 404 | 일치 |
| §8.3 collect | 200, 수량 +1, 소유권·진행 상태·활성 스폰·중복·속도 제한 | 일치 |
| §8.4 claim | 본문 없음, 201, 수량 -10·보상 +100·상태 CLAIMED | 일치 |
| §8.5 inventory/wallet/coin-transactions | 인벤토리·잔액·원장·커서 페이지 조회 | 일치 |
| §9 세션·보안 | HttpOnly/SameSite=Lax, 운영 Secure 설정, CSRF, 서버에서 사용자 결정 | 일치 |
| §9 오류·UUID·시각 | 새 API 오류 code/message/requestId/details, UUID, TIMESTAMPTZ·ISO 문자열 | 핵심 경로 일치 |
| §10 원자성·재요청 | 차감·지급·원장·상태·응답을 같은 트랜잭션에 저장, 실패 전체 롤백 | 일치 |
| §10.1 행 잠금 순서 | 실제는 player → quest_run → inventory_stack | 순서 차이 있음 |
| §13.2 기존 데이터 이전 | 기존 H2 데모와 새 PostgreSQL 계정 데이터 분리, 자동 이전 없음 | 미구현 |
| §13.3 프론트 전환 전 기존 API 유지 | 기본 설정은 기존 API·WebSocket 차단 | 명세의 전환 순서와 다름 |
| §14 PostgreSQL·Flyway·볼륨 | V1/V2 성공, validate, 독립 DB 컨테이너·named volume | 일치 |
| §15 프론트 세션 API 전환 | frontend 수정 금지에 따라 미수행 | 후속 작업 |

## 차이와 영향

### 기존 프론트 호환성

명세 §13.3은 기존 `/api`를 프론트 전환까지 유지하도록 되어 있다. 현재 기본 설정은 이 경로와 기존 `/ws/island`를 차단한다.
프론트의 `src/api/client.js`는 `/api`, `src/game/net.js`는 `/ws/island`를 사용한다.
따라서 기존 화면에서는 서버 저장·랭킹·멀티플레이가 동작하지 않거나 오프라인 처리된다.
기존 데모 테스트 17개는 테스트 전용으로 이 경로를 허용했을 때의 회귀 결과이며, 기본 설정의 프론트 연동 성공을 증명하지 않는다.

기본 차단 이유는 닉네임/임의 playerId·클라이언트 coins 기반 데모 API를 새 인증·경제 경로와 구분하기 위해서다.
MR 준비 시 최신 main `2870503`의 회원·퀘스트 화면 추가를 확인했다. 해당 화면의 요청에는 CSRF 헤더가 없으며,
목록 `{items}`/배열, 실행 ID `id`/`questRunId`, 스폰 `availableAt`에도 차이가 있다.
보안 설정을 완화하지 않고 프론트·백엔드 계약을 맞추는 후속 Jira `S15P31B206-52`로 분리했다.

### 잠금 순서와 row_version

문서는 quest_run → inventory_stack → player 순서다. 실제 쓰기는 모든 경로에서 player를 먼저 잠근다.
동일 사용자의 최초 요청·다른 키 재요청·반복 실행 생성까지 직렬화하기 위한 선택이다.
현재 새 쓰기 경로들은 같은 순서를 사용하며 동시성 테스트에서 교착·중복 지급을 발견하지 못했다.
향후 다른 서비스에서 동일 테이블을 갱신한다면 이 순서를 통일해야 한다. 테스트 통과가 임의의 미래 코드까지 보장하지는 않는다.
`row_version`은 증가시키지만 낙관적 충돌 검사를 수행하는 JPA `@Version` 모델은 아니다. 현재 보호는 `FOR UPDATE` 잠금과 DB 제약조건이다.

### 데이터 이전과 구현 방식

기존 H2 주민/코인을 새 회원에 자동 연결하거나 이전하지 않는다. 로컬 시연 데이터와 새 회원 데이터가 분리된다.
새 도메인은 JPA 엔티티 대신 JDBC SQL로 구현했고, Spring 트랜잭션과 PostgreSQL 제약조건을 사용한다.
Spring Data JPA는 기존 데모 코드와 스키마 validate에 유지한다.

### 추가 API와 기본값

CSRF 취득용 `GET /api/v1/auth/csrf`, 스폰 발견용 `GET /api/v1/collectibles`를 추가했다.
과일/NPC 좌표와 300초 재생성·300ms 수집 간격은 로컬 테스트 기본값이다.
실제 3D 지형·NPC 대화·캐릭터 거리 기반 판정은 검증 범위가 아니다.

## 새로 실행한 검증

```powershell
.\gradlew.bat test postgresTest --rerun-tasks --console=plain
.\scripts\Smoke-Test.ps1 -VerifySaved
```

- **24개 통과, 실패 0, 오류 0**. 기존 17개 + PostgreSQL/실제 HTTP 시나리오 7개.
- 실제 HTTP 동시 요청 8개: 수락 1회, 같은 과일 수집 1회, 보상 지급 1회.
- 같은 성공 키로 HTTP 동시 재전송: 동일 응답, 추가 코인 지급 없음.
- 서비스 계층에서도 같은 키/다른 키 최초 동시 청구 각 8개 검증.
- 재접속한 실제 로컬 서버에서 이전 세션·CLAIMED 기록·100코인 유지 확인.
- 재시작/컨테이너 재생성 자체는 앞선 구현 단계에서 실행했고, 이번에는 그 저장 결과를 다시 확인했다.
- MR 준비 검토에서 지갑 조회의 `REPEATABLE_READ` 보완과 보상 중 지갑 조회 25회 검증을 추가했다. 실행 jar의 상태·해시는 `VALIDATION.md`를 따른다.

## 실제 개발 DB 직접 조회

PostgreSQL `seoulisland`의 전체 새 경제 데이터에서 다음을 확인했다. 별도 테스트 DB의 오류 주입용 fixture와 구분한다.

| 검사 | 결과 |
|---|---:|
| Flyway 적용 실패 | 0 |
| 코인 잔액과 코인 원장 합계 불일치 | 0 |
| 과일 보유량과 아이템 원장 합계 불일치 | 0 |
| 같은 퀘스트 진행 기록의 중복 보상 | 0 |
| 완료되지 않은 업무 작업 | 0 |

Flyway 이력 V1/V2 성공, 명세의 MVP 2 테이블 14개·세션 테이블 2개와 핵심 고유 인덱스 존재를 확인했다.
테스트·DB 조회에서 새 경제 경로의 충돌은 발견하지 못했지만, 위에 명시한 프론트 호환성 차이는 남아 있다.
