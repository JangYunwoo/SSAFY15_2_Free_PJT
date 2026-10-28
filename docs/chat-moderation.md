# Laya 채팅 욕설 자동 신고

섬 공개 채팅과 집 안 채팅을 서버에서 판정한다. Laya 다국어 모델의 `noul` 욕설 점수가
`CHAT_MODERATION_THRESHOLD`(기본 0.9) 이상이거나 명시적인 욕설 보정 규칙에 해당하면 메시지는 보내는 사람을 포함한 모든 수신자에게
**검열된 채팅입니다.** 로 표시된다. 다시 접속할 때 받는 최근 공개 채팅에도 원문은 포함되지 않는다.

욕설 메시지마다 기존 관리자 신고함에 `ABUSE` / `LAYA` / `OPEN` 신고 한 건을 등록한다.
원문, 작성자, 장소, 시각, 모델 점수는 관리자 신고 증거로 저장한다. 신고자는 `Laya 자동 신고`로
표시되며 가짜 회원이나 자기 신고를 만들지 않는다. 자동 신고에는 일반 회원의 시간당 신고 한도를
적용하지 않는다. 제재는 기존 관리자 처리 절차를 사용한다. NPC 대화 API와 음성에는 적용하지 않는다.

실제 다국어 체크포인트는 짧은 한국어 욕설(`개새끼`, `병신아`, `ㅅㅂ` 등)에 낮은 점수를 내기도 한다.
따라서 모델을 호출한 뒤 명시적인 한국어 욕설·초성과 일부 영문 욕설을 보정 규칙으로 함께 확인한다.
띄어쓰기·문장부호·제로폭 문자를 제거해 변형을 확인하고, `시발점`·`시발역` 및 영문 단어의 부분 일치는 제외한다.
신고 증거의 `moderation.basis`는 `LAYA` 또는 `EXPLICIT_PROFANITY`이며 관리자에게 보정 여부와
모델의 실제 점수를 함께 보여 준다. 보정 점수를 모델 확률로 바꾸지 않는다.

## 실행

```sh
docker compose up -d --build laya
docker compose logs -f laya
```

처음에는 Hugging Face에서 `convaiinnovations/laya-multilingual` 체크포인트를 다운로드하므로
시간과 메모리가 필요하다. 이후에는 `seoulisland-laya-cache` 볼륨을 재사용한다.
모델 로딩이 완료된 뒤 백엔드를 실행한다. DB 변경은 백엔드 기동 시 Flyway가 적용한다.
`backend/compose.yml`에도 같은 서비스를 연결했으므로 기본 `Start-Local.ps1`·`Start-Background.ps1`
실행 시에도 Laya가 함께 시작된다 (`SkipDatabase` 사용 시 모델은 별도 실행).
백엔드를 컨테이너에서 실행한다면 같은 Compose 네트워크에서 `LAYA_BASE_URL=http://laya:8791`로 설정한다.

Docker 대신 Python 3.10 이상 환경에서 실행할 수도 있다:

```sh
python -m pip install 'laya[serve]==0.4.15'
# 아래 환경변수를 지정한 뒤 laya-serve 실행 (PowerShell은 $env:이름='값')
# LAYA_HOST=127.0.0.1 LAYA_PORT=8791 LAYA_PRELOAD=1 LAYA_MODELS=multilingual LAYA_THREADS=4
laya-serve
```

| 백엔드 환경변수 | 기본값 |
| --- | --- |
| `CHAT_MODERATION_ENABLED` | `true` |
| `LAYA_BASE_URL` | `http://127.0.0.1:8791` |
| `LAYA_API_KEY` | 비어 있음 (설정하면 모델 서버에도 동일하게 설정) |
| `CHAT_MODERATION_TIMEOUT` | `3s` |
| `CHAT_MODERATION_THRESHOLD` | `0.9` |

모델 서버 연결·시간 초과·잘못된 응답이 발생하면 명시적 욕설 규칙으로 전환해 일반 채팅은 전달하고,
규칙에 해당하는 욕설은 검열·자동 신고한다. 모델은 30초 뒤 다시 시도해 정상화되면 자동 복구한다.
이 경우 신고 증거에는 `modelAvailable=false`와 `EXPLICIT_PROFANITY_FALLBACK`을 기록하고,
모델 점수는 저장하지 않는다. 규칙만으로 판단하므로 모델이 다룰 수 있는 문맥 기반 표현에는 한계가 있다.
신고 DB 저장 자체가 실패하면 메시지 전송을 중단하고 재시도 안내를 보낸다. 검사를 끄는 로컬 개발 환경에서만
`CHAT_MODERATION_ENABLED=false`를 사용한다. 검사 작업은 섬 잠금 밖의 제한된 작업 큐에서 수행한다.
작성자당 진행 중인 메시지는 한 건이며 장소 이동·접속 종료·채팅 금지 발생 시 늦게 도착한 메시지는 전달하지 않는다.

한국어 욕설, 초성·띄어쓰기 변형, 무해한 단어와 문맥을 실제 데이터로 확인하며 임계값을 조정한다.
0.9는 초기 정책값이며 실제 한국어 욕설 정확도를 검증한 수치는 아니다.

공식 자료: [Laya HTTP API 및 모델 문서](https://github.com/NandhaKishorM/laya#self-hosting-http-server-jev-compatible).

## 검증

`LayaChatModeratorTest`는 공식 HTTP 요청 형식, 잘못된 응답 차단, 한국어 욕설 보정을 확인한다.
`LAYA_SMOKE_URL`을 실행 중인 모델 URL로 지정하면 실제 체크포인트 추론 테스트도 실행한다.
`IslandClockAndAskTest`는 수신자·재접속 기록 검열, 집 안 수신 범위, 모델·신고 DB 장애,
느린 판정 중 게임 응답 및 장소 이동을 확인한다. `PlayerReportApiTest`는 PostgreSQL과 실제
WebSocket으로 자동 신고·관리자 증거 조회·기각 감사 기록을 확인한다.

`ChatModerationLiveTest`는 판정기 대역 없이 실제 Laya HTTP 서버, Spring WebSocket,
PostgreSQL을 연결한다. `LAYA_SMOKE_URL=http://127.0.0.1:8791`을 지정하고 아래 테스트를 실행한다.

```sh
cd backend
./gradlew test --tests '*ChatModerationLiveTest' --tests '*MigrationVersionTest' --tests '*MigrationAndConstraintTest'
```

실제 Laya·PostgreSQL 통합 테스트는 별도 테스트 환경과 모델 서버가 필요하다.
