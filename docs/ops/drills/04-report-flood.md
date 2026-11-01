# 훈련 4. 신고 폭증

> 로컬/스테이징만. EC2 · 운영에서는 하지 않는다. 운영 훈련은 사용자 승인 후 사람이 한다.

## 전제

- 로컬 백엔드, 테스트 계정 여러 개(신고자) + 대상 계정 1~2개, 관리자 1명.
- 신고 접수: `POST /api/v1/player-reports` `{targetPublicId 또는 targetPlayerId, reason, note, messageAt}`, reason 은 `ABUSE` `SPAM` `SCAM` `INAPPROPRIATE` `OTHER`.

## 일으키는 법 (로컬)

1. 테스트 계정 세션들로 같은 대상에게 신고를 많이 보낸다 (사유 섞기).
2. T0 기록.

## 운영 화면에서 보이는 것

- 신고함 `GET /api/v1/admin/player-reports?status=OPEN` — 대상별 묶음 + 상태별 수 (OPEN 증가).
- 운영 개요(2-e)에는 신고 칸이 없다 → 신고 탭의 OPEN 수로 본다.

## 복구 손순서

1. 신고함을 대상별 묶음으로 보고, 같은 대상은 한 번에 처리:
   `POST /api/v1/admin/player-reports/{id}/resolve`
   `{"action":"WARNING|CHAT_MUTE|GAME_BAN|DISMISS","durationMinutes":60,"reason":"..","publicReason":"..","group":true}`
2. 허위 · 장난 신고 묶음은 `DISMISS`.
3. 실제 사고(도배 · 사기 확산)로 게임이 위험하면 해당 기능 스위치를 끄거나 점검:
   `POST /api/v1/admin/maintenance` `{startsAt, endsAt, message, autoEnd:true}`.
4. 감사 로그 `GET /api/v1/admin/audit` 에 처리 기록 확인.

## 잴 것

- 감지까지 (T1−T0): 첫 신고부터 관리자가 OPEN 증가를 알아챈 때까지.
- 복구까지 (T2−T1): OPEN 이 0 (또는 평소 수준) 될 때까지, 분당 처리 건수.

## 기록 칸

| 항목 | 값 |
|---|---|
| 날짜 · 환경 · 진행자 | |
| 신고 수 · 대상 수 | |
| T0 / T1 / T2 | |
| 감지까지 / 복구까지 | |
| 막힌 점 · 고칠 것 | |
