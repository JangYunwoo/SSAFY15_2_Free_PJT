# 로컬 채팅 욕설 검열

실시간 공개 채팅과 집 안 채팅은 외부 모델 호출 없이 서버의
`moderation/profanity.txt` 사전과 `ChatProfanity` 규칙으로 즉시 검사한다.

## 처리 흐름

- 정상 문장: DB 접근 없이 그대로 전달한다.
- 욕설 문장: 탐지된 원문 구간 전체를 `**`로 바꾼 뒤 전달한다.
- 숫자·공백·문장부호·zero-width 문자가 욕설 문자 사이에 들어간 회피형도 탐지한다.
- 공개 최근 채팅 메모리에는 검열된 문자열만 기록한다.
- 원문은 `source=PROFANITY`, `type=ABUSE` 관리자 자동 신고 증거에만 저장한다.
- 자동 신고는 제재를 만들지 않는다. 운영자가 경고·채팅 금지·이용 정지·기각을 결정한다.

문자열 위치 매핑이 안전하지 않으면 일부 원문을 남기지 않고 메시지 전체를 `**`로 바꾼다.
욕설 원문은 로그나 metric에 기록하지 않는다. 채팅 최대 길이는 80자다.

## 도배 막기

`island/ChatSpamGuard` 가 메모리에서만 판단한다 (DB 없음 · 섬 tick 안에서도 안전, 원문 대신 정규화 해시만 기억).
정규화는 NFKC · 소문자 · 공백/기호 제거라 `돈 줘요`, `돈줘요!!`, `ＤＯＮ` 같은 변형도 같은 말로 본다.
거절 안내(`t:muted` · 배틀은 `t:denied`)는 보낸 사람에게만 가고 다른 사람에게는 아무것도 가지 않는다.

| 채널 | 같은 말 연속 | 빠른 연속 | 막는 시간 | 같은 말 다시 셈 |
|---|---|---|---|---|
| 섬 (월드 · 집 안) | 3번째 거절 | 10초에 6개 넘으면 | 10초 | 30초 뒤 |
| 배틀 (대기실 · 팀) | 5번째 거절 | 10초에 10개 넘으면 | 10초 | 30초 뒤 |

환경 변수: `CHAT_SPAM_ISLAND_REPEAT`, `CHAT_SPAM_ISLAND_BURST`, `CHAT_SPAM_ISLAND_WINDOW`, `CHAT_SPAM_ISLAND_BLOCK`,
`CHAT_SPAM_ISLAND_REPEAT_RESET` (배틀은 `ISLAND` 대신 `BATTLE`). 기존 0.5초 간격 규칙은 그대로다.

## 사전과 예외

사전: `backend/src/main/resources/moderation/profanity.txt`

규칙은 NFKC, 대소문자, 전각 문자, 초성, 영문 단어 경계를 처리한다. `시발점`, `시발역`,
`보지 마/말/못/않` 같은 기존 정상 표현 예외를 유지한다. 정규식은 애플리케이션 시작 때
한 번 컴파일하며 문자 사이 회피 구간은 최대 12자로 제한한다.

## 테스트

```powershell
cd backend
.\gradlew.bat test --tests "com.ssafy.seoulisland.island.ChatProfanityTest"
.\gradlew.bat test
```

운영 Compose에는 별도 채팅 모델 서비스가 없다. 기존 외부 Laya 컨테이너·캐시 볼륨은
이 변경이 자동 삭제하지 않는다.
