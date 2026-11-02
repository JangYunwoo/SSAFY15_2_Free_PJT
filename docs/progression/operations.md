# 공통 성장 운영 · 배포 · 롤백 (3번 작업 7단계 · 배포와 롤백)

## 기능 플래그

| 설정 | 환경 변수 | 기본 | 끄면 |
|---|---|---|---|
| `app.game.xp.enabled` | `GAME_XP_ENABLED` | true | 모든 게임 새 경험치 지급 중단 (`reason=disabled`) |
| `app.game.xp.disabled-games` | `GAME_XP_DISABLED_GAMES` | (빈 값) | 쉼표로 적은 게임 id 만 새 지급 중단 (예: `battleroyale,soccer`) |
| `app.game.season-job.enabled` | — | true | 시즌 전환 · 보상 지급 정기 작업 중단 |
| `app.game.f1-xp-job.enabled` | — | true | F1 서버 인정 결과 → 경험치 정기 작업(30초) 중단 |

끄더라도 이미 쌓인 경험치 · 칭호 · 경기 결과는 지우지 않는다. 점진 적용은 새 콘텐츠를 `GAME_XP_DISABLED_GAMES` 에 넣고 배포 →
테스트 계정으로 확인 → 값에서 빼고 재시작 순서로 한다.

## 관리자 API (`/api/v1/admin/progression`, 관리자만)

| 요청 | 용도 |
|---|---|
| `GET /overview?days=7` | 콘텐츠별 지급량 · 판 수 · 판당 p50 · p90 · 시간당 평균 · 0 경험치 이유 · 이탈률 · 중복 차단 수(기동 후) · Lv 50 도달 시간 p50 · p90 |
| `GET /fast?hours=24&minXp=600` | 비정상적으로 빠른 성장 후보 |
| `GET /seasons` | 시즌 정산 상태(OPEN · PAYING · FAILED · DONE) · 보상 줄 수 · 지난 시즌 참가자 |
| `GET /seasons/failed` · `POST /seasons/failed/retry {reason}` | 지급 실패 보상 확인 · 다시 지급 |
| `POST /seasons/force-end {reason}` | 지금 시즌 강제 종료 + 정산 (테스트 환경 · 사고 대응) |
| `GET /players/{id}/ledger` | 주민 경험치 원장 |
| `POST /players/{id}/adjust {gameId, delta, reason}` | 경험치 직접 조정 — 변경 전 · 후 · 사유 · 작업자를 `admin_actions` 에 |
| `POST /backfill {source, dryRun, reason}` | 기존 사용자 제한 소급 (BATTLE · KART_ROOM, 기본 dryRun) |

## 시즌 정산

1. 한 트랜잭션: 최종 순위(plays 포함) 고정 → 보상 줄 `game_season_rewards` PENDING → 이전 시즌 ENDED + 새 시즌 ACTIVE.
2. 줄마다 따로 지급 (`FOR UPDATE SKIP LOCKED`). 서버가 도중에 꺼져도 다음 정기 작업(5분)에서 남은 PENDING 만 지급.
3. 5번 실패한 줄은 FAILED → 관리자 화면에서 원인 확인 후 retry.

정산 전에 DB 백업 · 복원 절차(`docs/db/README.md`)를 확인한다. 문제가 생기면 `app.game.season-job.enabled=false` 로 멈추고
코드는 `git revert` 로 되돌린다. 적용된 마이그레이션은 고치지 않고 새 마이그레이션을 더한다.

## 운영 지표 확인 목록

- 게임별 판당 경험치 p50 · p90, 시간당 평균 (상한 540/시간 넘으면 규칙 확인)
- Lv 50 도달 시간 (목표 12~18시간)
- 이탈률(`left`) · 잠수(`inactive`) 비율
- 시즌 참가율(eligible / players) · 보상 지급 실패 수
- 중복 지급 0건: `game_xp_grants (source_type, source_id, player_id)` UNIQUE, 시즌 보상 PK

## 남은 확인 (실제 플레이 · 성능)

- [ ] 미니게임 · 레이싱 승리/패배/DNF · 배틀로얄 정상/이탈 · 협동 기여 0 실제 플레이 비교
- [ ] 레벨 10 · 25 · 50 칭호 · 대표 칭호 이름표 표시
- [ ] 테스트 환경 `force-end` 로 시즌 종료 · 새 시즌 · 정산 도중 재시작
- [ ] p95: 경험치 지급 300ms · 내 진행도 500ms · 시즌 랭킹 500ms (`/actuator` 지표)
- [ ] 플래그 OFF · revert 리허설
