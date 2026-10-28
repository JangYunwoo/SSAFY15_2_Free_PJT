# Laya 채팅 욕설 자동 신고

섬 공개 채팅과 집 안 채팅을 서버에서 판정한다. Laya 다국어 모델의 욕설 판정 헤드를 추가 학습한 `seoulisland-chat`의 `noul` 욕설 점수가
`CHAT_MODERATION_THRESHOLD`(기본 0.9) 이상이거나 명시적인 욕설 보정 규칙에 해당하면 메시지는 보내는 사람을 포함한 모든 수신자에게
**검열된 채팅입니다.** 로 표시된다. 다시 접속할 때 받는 최근 공개 채팅에도 원문은 포함되지 않는다.

욕설 메시지마다 기존 관리자 신고함에 `ABUSE` / `LAYA` / `OPEN` 신고 한 건을 등록한다.
원문, 작성자, 장소, 시각, 모델 점수는 관리자 신고 증거로 저장한다. 신고자는 `Laya 자동 신고`로
표시되며 가짜 회원이나 자기 신고를 만들지 않는다. 자동 신고에는 일반 회원의 시간당 신고 한도를
적용하지 않는다. 제재는 기존 관리자 처리 절차를 사용한다. NPC 대화 API와 음성에는 적용하지 않는다.

실제 다국어 체크포인트는 짧은 한국어 욕설(`개새끼`, `병신아`, `ㅅㅂ` 등)에 낮은 점수를 내기도 한다.
따라서 모델을 호출한 뒤 사용자가 제공한 한글 욕설·초성·다국어 로마자 욕설 269개(기존 항목 포함)을 보정 규칙으로 함께 확인한다.
한글 표현의 띄어쓰기·문장부호·제로폭 변형과 전각 영문을 정규화한다. `[korean-word]` 및 영문 표현은 단어 경계를 검사하고 `시발점`·`시발역`·`보지 마/않/못` 같은 일반 표현은 제외한다. `class`, `hello`, `Saturday` 안의 부분 문자열은 검열하지 않는다.
신고 증거의 `moderation.basis`는 `LAYA` 또는 `EXPLICIT_PROFANITY`이며 관리자에게 보정 여부와
모델의 실제 점수를 함께 보여 준다. 보정 점수를 모델 확률로 바꾸지 않는다.

## 실행

```sh
docker compose up -d --build laya
docker compose logs -f laya
```

처음에는 Hugging Face의 고정된 `convaiinnovations/laya` revision `7b928d828b7b0e022f929d9bd2e44165aa270148`의 `multilingual` 체크포인트를 다운로드하므로
시간과 메모리가 필요하다. 이후에는 `seoulisland-laya-cache` 볼륨을 재사용한다.
동봉한 30MB 판정 헤드를 SHA-256으로 검증해 원본 인코더와 결합하고 모델 캐시에 저장한다. 모델 로딩이 완료된 뒤 백엔드를 실행한다. DB 변경은 백엔드 기동 시 Flyway가 적용한다.
`backend/compose.yml`에도 같은 서비스를 연결했으므로 기본 `Start-Local.ps1`·`Start-Background.ps1`
실행 시에도 Laya가 함께 시작된다 (`SkipDatabase` 사용 시 모델은 별도 실행).
백엔드를 컨테이너에서 실행한다면 같은 Compose 네트워크에서 `LAYA_BASE_URL=http://laya:8791`로 설정한다.

Docker 대신 Python 3.10 이상 환경에서 실행할 수도 있다:

```sh
python -m pip install 'laya[serve]==0.4.15'
python chat-moderation/serve.py
# 아래 환경변수를 지정한 뒤 serve.py 실행 (PowerShell은 $env:이름='값')
# LAYA_HOST=127.0.0.1 LAYA_PORT=8791 LAYA_PRELOAD=1 LAYA_THREADS=4
```

| 백엔드 환경변수 | 기본값 |
| --- | --- |
| `CHAT_MODERATION_ENABLED` | `true` |
| `LAYA_MODEL` | `seoulisland-chat` |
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

## 제공 목록 추가 학습

`backend/src/main/resources/moderation/profanity.txt`가 사전과 학습 데이터의 공통 원본이다.
섹션 안 중복은 제거하며 `korean-word`에 중복된 한글 표현은 단어 경계를 우선한다.
`questions.json`도 학습과 실제 HTTP 요청이 함께 사용한다. 단어를 추가하는 것만으로 가중치가 바뀌지는 않는다.

`build_dataset.py`는 목록의 욕설과 직접 작성한 일반 게임 대화·부분 문자열 반례를 같은 문장 형식으로 만든다.
실제 사용자 채팅·신상 정보는 사용하지 않는다. `train.py`는 Laya 0.4.15의 `finetune`으로
다국어 인코더를 고정한 채 판정 헤드 약 1,497만 파라미터를 학습한다. GPU 학습은 개발 PC에서 수행하고
운영 서버는 동봉한 학습 결과를 CPU로 추론한다.

```sh
# 저장소 루트에서, NVIDIA GPU가 연결된 Docker 사용
# 전체 체크포인트와 데이터는 Git에서 제외된 chat-moderation/.runtime/에 저장된다.
docker build -f chat-moderation/Dockerfile.train -t seoulisland-laya-training chat-moderation
docker run --rm --gpus all --shm-size=2g \
  -v seoulisland-laya-cache:/root/.cache/huggingface \
  -v "$PWD:/workspace" seoulisland-laya-training
# 같은 컨테이너 환경에서 검사
# python -m unittest -v test_training
# python evaluate.py eval
# python evaluate.py test
```

`adapter/manifest.json`은 원본 모델 revision, 사전 해시, 판정 헤드 해시와 데이터 수를 기록한다.
`train_report.json`은 학습 전후 개발 문장 평가이며 `eval-threshold-evaluation.json`과
`test-threshold-evaluation.json`은 실제 운영 임계값 0.9의 결과다. 개발용 평가는 개선 과정에서 확인한 데이터다.
최종 평가는 학습·보정에 사용하지 않은 문장 형식을 사용하지만 단어 자체는 학습 목록과 공유한다.
따라서 이 수치를 모든 언어·실제 채팅의 정확도로 해석하지 않는다. 명시적 목록 보정은 모델이 놓친 표현도 처리한다.

main 변경 시 `deploy-chat-model`은 현재 모델의 해시와 상태를 확인한다. 변경된 모델은 내부 컨테이너로 먼저 기동해 실제 추론을 검사한 뒤
127.0.0.1:8791에 연결한다. 모델은 최대 CPU 2개·메모리 3GB를 사용하며 외부 포트를 공개하지 않는다.
기동 실패 시 이전 컨테이너로 복구한다. 모델 작업이 실패해도 앱 배포는 진행하며, 연결 장애 시에는 백엔드의 동일 사전 판정으로 채팅을 처리한다.

2026-10-28 학습 결과: 269개 고유 표현을 바탕으로 9,131문장(욕설 6,092 / 일반 3,039)을 생성해
5 epoch 학습한 뒤, 정상 영문 단어 조합 반례를 포함한 24,035문장(욕설 6,092 / 일반 17,943)으로
2 epoch 추가 학습했다. 최종 예약 문장 405개에서 모델 단독(임계값 0.9)은 욕설 269개 중 202개를
검출했고 일반 136개에는 오탐이 없었다. 나머지 67개는 명시적 사전으로 보완한다.
`ChatProfanityTest`는 저장된 실제 모델 점수와 현재 Java 사전을 합쳐 405문장의 정책 결과를 검증한다.
실제 WebSocket·PostgreSQL 통합 검사에서는 한글 변형·초성·로마자·단어 항목의 검열 및 자동 신고와
일반 대화 전달을 함께 확인한다. 평가용 합성 문장 안의 결과이며 실제 모든 채팅의 정확도를 보장하지 않는다.

운영 blue/green 백엔드 컨테이너는 `backend_default` 내부 네트워크의 `http://laya:8791`로 연결한다.
모델 컨테이너에 이 네트워크와 `laya` 별칭을 연결하며, 호스트 공개 바인딩은 127.0.0.1로 유지한다.
컨테이너 안의 127.0.0.1은 다른 컨테이너를 가리키지 않는다. `local` 프로필은 호스트의 127.0.0.1:8791을 사용한다.
