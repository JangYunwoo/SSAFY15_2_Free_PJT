# 아이템전 · 대회 · 시즌 (19단계)

코드: `racing/multi/KartRoomMatch`(아이템) · `racing/events` (`RaceCupService`, `RaceSeasonService`, `RaceEventController`). 마이그레이션 `V62__race_events_and_seasons.sql`.

## 아이템전 (멀티 방 kind = `ITEM`)

- 기록전(랭킹전 · 친선전 · 싱글 기록)과 분리: 아이템전 결과는 `kart_room_results(kind='ITEM')` 에만, 보상 0. 랭킹 보드 · 대회 · 시즌은 `kart_races`(아이템 없는 기록)만 본다.
- 상자: 트랙 길이 20 · 45 · 70 · 90% 자리. 아이템이 없을 때 상자 ±3 샘플 · 중심선 3.5m 안을 지나면 하나. 같은 상자는 한 바퀴에 한 번.
- 뽑기: 방마다 seed 난수로 `BOOST · SHIELD · MISSILE` 을 **같은 확률(1/3)**. 뽑는 함수는 사람 정보를 받지 않는다(등급 · 결제 · 순위 · 성능 배율 무관). 확률표 `ITEM_ODDS` 를 테스트가 고정.
- 사용 `{t:'item'}` → 서버 이벤트(방 상태 `events[]`, id 오름차순): `boost`(나 1.2초) · `shield`(4초, 미사일 한 번 막음) · `hit`(바로 앞 순위 한 명 1.2초 감속·회전) · `blocked` · `miss`(앞에 아무도 없음) · `got`.
  다른 사람 아이템은 `"?"` 로만 보인다.

## 일일 · 주간 대회 (표 없이 날짜로)

```
GET  /api/v1/race-cups            → { now, open:[daily, weekly], previous:[어제, 지난주] }  각 { key, kind, trackId, startsAt, endsAt, ended, entries, top[10], mine{rank,time,reward}, claimed, claimable }
POST /api/v1/race-cups/{key}/claim → { key, rank, awardedCoins, totalCoins, replay:false } · 두 번째부터 { ..., replay:true } (코인 없음)
```

- 일일 `daily-YYYYMMDD`(서울 시간 하루) · 주간 `weekly-YYYYWww`(월~일). 트랙은 날짜 · 주 번호로 돌아가며 정한다.
- 순위 = 그 기간 · 그 트랙의 **타임어택** 기록(모두 같은 카트 성능 · 기본 카트로 참가)에서 플레이어당 최고 1줄. 동점 같은 순위.
- 보상은 끝난 뒤 14일 안에만: 1위 300 · 2~3위 150 · 4~10위 80 · 참가 20. `race_cup_claims (cup_key, player_id)` 유일 + players 행 잠금 → 한 번.
- 열린 대회 · 기록 없음 · 기간 지남 → 422, 모르는 키 → 400.

## 시즌 (운영자)

```
POST /api/v1/admin/race-seasons            { code, name, tracks[], badgeCode, badgeLabel, badgeEmoji, rewardTop? }  (ADMIN · CSRF)
POST /api/v1/admin/race-seasons/{id}/activate   예정 → 켜짐 (켜진 시즌은 하나만: 부분 유일 인덱스)
POST /api/v1/admin/race-seasons/{id}/end        켜짐 → 끝남: 최종 순위 race_season_results 에 찍고 상위 N 명에게 배지
GET  /api/v1/race-seasons/current          켜진 시즌 · 실시간 상위 10 · 내 순위 (없으면 season:null)
GET  /api/v1/race-seasons/{id}/results     끝난 시즌 최종 순위 (보존)
GET  /api/v1/me/race-badges                내 배지
```

- 시즌 규칙 = 트랙 목록. 시즌 순위는 켠 시각부터 그 트랙들의 타임어택 기록(아이템 없음)으로.
- 꾸미기 보상 = 배지(`player_race_badges`, 성능 무관). 랭킹 줄의 닉네임 앞에 이모지로 보인다.
- 끝내도 `kart_races` 는 그대로(기록 보존), 최종 순위는 따로 찍어 둔다. 같은 시즌을 두 번 끝내면 422. 관리자 아님 403.

## 테스트

`KartRoomItemTest`(확률 1/3 · 사람 무관 · 상자 한 바퀴 한 번 · 이벤트 · 방패 · 기록전 방 아이템 없음) · `KartRoomApiTest.아이템전은_보상_없이...` · `RaceEventApiTest`(대회 순위 · 열린 대회 422 · 끝난 뒤 보상 한 번 · 키 검증 · 시즌 운영자 · 하나만 켜짐 · 시즌 트랙만 · 끝내기 결과 보존 · 배지 · 랭킹 배지).
