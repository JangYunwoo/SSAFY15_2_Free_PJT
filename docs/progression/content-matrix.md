# 공통 성장 연동 정본 표 (3번 작업 1단계)

새 게임을 추가하면 **반드시** 이 표에 한 줄을 넣는다. 공통 경험치 = `GameXpService.grant` (중복 키: `game_xp_grants(source_type, source_id, player_id)` UNIQUE).

상태 구분: ✅ 공통 경험치 연동 완료 · ⚠️ 경험치는 있으나 서버 판정 부족 · 🏁 시즌 랭킹만 · 🎯 게임 전용 성장만 · ❌ 성장 시스템 없음

| 콘텐츠 | 게임 id | 종료 지점 | 서버 결과 ID (sourceId) | 정상/이탈 구분 | 승패·순위 | 플레이 시간 | 점수·최고 | 개인 기여 | 봇 | 보상(냥) | 중복 방지 | 상태 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| C급 미니게임 전체 | fruit · bug · … | `MinigameService.submitInTx` | 티켓 `minigame_runs.id` | ACCEPTED/REJECTED | 0점=패배 | 서버 `started_at`→제출 | 점수·개인 최고 | — | — | ✅ 일일 한도 | 티켓 FOR UPDATE + UNIQUE | ✅ |
| 낚시 (미니게임) | fish | 위와 같음 | 티켓 id | 위와 같음 | — | 서버 | 점수 | — | — | ✅ | 위와 같음 | ✅ |
| 낚시 (바다 낚시·판매) | fish | `FishingMarketService.claim` | cast id | CASTING→OWNED (4초~5분) | — | cast→claim | 길이 cm | — | — | 판매 시 | BO 키 + 상태 | ✅ `FishingXp` 마리당 2 + 월척·희귀 |
| 협동 건설 (싱글) | construction | `MinigameService` | 티켓 id | ACCEPTED | — | 서버 | 점수 | perfect 수 | — | ✅ | 티켓 | ✅ |
| 협동 건설 (멀티) | coopbuild | `CoopService.settle` → `CoopRewards.pay` | session id | SUCCESS/TIMEOUT/ALL_LEFT, Left NONE/VOLUNTARY/GRACE | 성공·실패 | 세션 시간 | — | delivered + 2·assembled | — | ✅ | BO `coop:{session}` | ✅ `CoopXp` 기여도 · 이탈/기여 0 = 0 |
| 일반 레이싱 (리그·방) | kart | `RacingLeagueService` / `RacingRoomService` → `RacingXpService.award` | raceId | 완주/DNF | 순위 | 서버 기록 | RP | — | 봇 자리 | ✅ | UNIQUE | ✅ |
| 카트 타임트라이얼 | kart | `KartRaceService.submitInTx` | 티켓 race id | dnf | 순위(클라이언트 AI) | 서버 시계로 제한 | 기록·랩 | — | 클라이언트 AI | ✅ | UNIQUE(player, race) + BO | ✅ `KartXp.timeTrial` (AI 순위 미신뢰) |
| 카트 멀티 방 | kart | `KartRoomService.settle` → `record` | room id + player | finished/dnf/left | 순위 | 서버 측정 | 기록 | — | 없음 | RANKED 만 | 메모리 settled + UNIQUE(room, player) | ✅ `KartXp.room` 순위 · 이탈 0 · 혼자 절반 |
| F1 | (없음) | 브라우저 전용 (`F1GrandPrixService.saveSeason`) | 없음 | 없음 | 클라이언트 | 없음 | 랩(검증 랩만 신뢰) | — | — | — | — | 🎯 서버 판정 전까지 공통 경험치 미연동 (원칙 4·5) |
| 오리배 | duckboat | `DuckboatResults.record` | room id | 완주/미완주 | 순위 | 서버 | 기록 | — | bot 열 | ✅ | UNIQUE(room, player) | ✅ |
| 축구 3:3 | soccer | `SoccerMatch.tick` (종료) | match id (메모리) | left | 팀 점수 | 서버 | 골·태클 | 골·태클 | AI 빈자리 | 없음 | soccer_match_results PK | ✅ `SoccerResults` 승무패 · 골 · 태클, 이탈/잠수 0 · 시즌 `soccer_match` |
| 서바이벌 | survival | `SurvivalResults.settle` | run id | eligible | — | active 초 | 점수 | 피해·부활 | — | ✅ | ON CONFLICT | ✅ |
| 협동 생존 | survivalcoop | 위와 같음 | run id | eligible | — | active 초 | 점수 | 피해·부활 | — | ✅ | ON CONFLICT | ✅ |
| 배틀로얄 | battleroyale | `BattleStore.finishedSnapshot` | match id | left | placement | — | kills·damage | kills·damage | 연습만(저장 안 함) | 없음 | status FOR UPDATE + PK | ✅ `BattleXp` 순위 · 처치 · 생존 · 참가자 수 |

## 규칙 요약 (2단계)

- 최고 레벨 50, 등급 1~9 브론즈 · 10 실버 · 20 골드 · 30 플래티넘 · 40~50 다이아, 칭호 10 · 25 · 50.
- 경험치 상한: 실제 플레이 분당 9 (`time_cap`) — Lv 50 ≈ 12.7시간(상한) ~ 18시간.
- 0 경험치: 너무 짧은 판(`too_short`), 10분 안 연속 패배 3번 뒤(`repeat_loss`), 잠수·봇(`inactive`), 재전송(`duplicate`).
- 하루 600 넘으면 절반(`daily_soft_cap`), 건설 제외. 냥 일일 한도는 따로 (`DailyGameRewardCap`).

## 시즌 집계 (4단계)

| 방식 | 게임 | 시즌 점수 |
|---|---|---|
| 기록형 | 섬 미니게임 전체 (낚시 · 축구 미니게임 포함), 서바이벌, 협동 생존 | 시즌 최고 점수 |
| 누적형 (`GameSeasonStandings.CUMULATIVE`) | kart, duckboat, battleroyale, coopbuild | 시즌 인정 경험치 합 (이탈 · 잠수 · 재전송 0 제외, 관리자 조정 제외) |
| 누적형 · 축구 방 경기 (`soccer_match`) | 3:3 축구 방 (미니게임 `soccer` 와 다른 시즌 id) | `soccer_match_results.season_score` 합 — 정상 참가(승 30 · 무 10 · 패 5 + 골 10 + 태클 2)만, 이탈(LEFT) · 잠수(INACTIVE) 0 |

- 동점: 점수 → 먼저 달성 → 서버 결과 ID. 레이싱 RP · 6주 리그는 따로.
- 3:3 축구 방 경기는 시즌 id `soccer_match` 로 따로 센다 (2026-10-31). 같은 게임 id 의 축구 미니게임(기록형 `soccer`)과 섞지 않는다. 시즌 칭호: 1위 "S{n} 시즌 3:3 축구 챔피언", 상위 10% "S{n} 3:3 축구 경기 상위 10%". 시즌 랭킹 `GET /api/v1/games/seasons/current/soccer_match/rankings`.
- 소급: 필요 없음 — 시즌 순위는 `soccer_match_results` 를 바로 읽으므로 이번 시즌 기존 경기는 자동으로 들어가고, 이미 정산이 끝난 지난 시즌은 다시 열지 않는다 (기본안).
- F1 은 서버 판정 결과가 없어 경험치 · 시즌 모두 미연동 (원칙 4 · 5).
