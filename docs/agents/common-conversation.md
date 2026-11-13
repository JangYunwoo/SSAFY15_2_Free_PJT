# 공통 AI 호출·대화 (4·5단계)

## 구현 범위

접속 중인 AI 캐릭터를 더블클릭하거나 `AI와 대화`에서 선택한다. 공개 채팅의 맨 앞에서 이름을 부르는 방식도 지원한다. 대상은 `agent_cards → auth_identities → players`의 UUID 연결과 현재 WebSocket 접속으로 확인한다. 이름 목록을 하드코딩하지 않는다. 일반 유저와 일반 NPC는 이 창의 대상이 아니다.

대화는 개인 메시지가 아니다. 같은 공간의 가까운 주민에게 기존 채팅 HUD와 말풍선으로 공개된다. 새 창에도 공개 범위를 표시한다. 대화 시작·매 요청·응답 직전에 거리 12, 같은 장소, 양쪽 채팅 제한, 관계 차단, 실내 입장 권한을 검증한다. 공개 수신자도 같은 장소·거리 70·실내 권한을 확인한다. 클라이언트가 발화자의 UUID를 지정할 수 없다.

실제 따라가기·낚시·탑승·운전·게임 참여·구매 도구는 연결하지 않았다. 기존 생활 실행기와 Planner 모드는 변경하지 않는다. 새 장기 기억·활동 기록 답변도 이번 범위에 없다.

## 입력과 응답 계약

`GET /api/v1/agent-conversations/nearby`, `POST /session`, `/address`, `/turn`, `/close`를 사용한다. POST에는 기존 인증 쿠키와 CSRF가 필요하다.

`session` 입력은 `targetId`(플레이어 UUID), `turn`은 `sessionId`, `requestId`(UUID), `text`(1~300자)다. `agent-conversation-v1` 결과는 대상·의도·역할·활동·상태·처리 방식·지연을 포함한다. 클라이언트는 API URL, 이동 좌표, 실행 도구를 선택하지 않는다.

의도: CHAT, GREETING, FOLLOW, ACTIVITY, VEHICLE, DESTINATION, CANCEL, CLARIFY, UNSUPPORTED. 이름 호출은 별도 `/address` 계약이다. 명시적 표현·부정·취소·차량 탑승 역할을 규칙으로 먼저 판정한다. 여러 이름이나 동명이인은 임의로 고르지 않는다. 간접 언급은 호출하지 않는다.

현재 상태는 UNDERSTOOD, NEEDS_CONFIRMATION, UNAVAILABLE다. 후속 행동 단계가 허가·실행 도구·서버 결과를 연결하기 전에는 수락·실행 중·완료 상태를 생성하지 않는다. 취소 응답은 제안/대화 종료만 뜻하며 실제 진행 중인 게임 작업을 중단했다고 말하지 않는다.

## 대사와 모델 경로

- `prepared`: 규칙 판정 뒤 관계의 존댓말/반말 정책에 맞는 준비 대사를 순환 선택한다.
- `model-classified-prepared`: Qwen이 복잡한 요청의 의도를 분류하고 서버가 실행 불가 대사를 선택한다.
- `model-selected-prepared`: Qwen이 카드의 성격·말투와 최근 대화를 보고 허용된 응답 키를 선택한다.

**모델 자유 문장을 그대로 발화하지 않는다.** JSON Schema `{intent, replyKey}`만 허용한다. 최근에 쓴 준비 대사 키는 후보에서 제외한다. 후보 밖 키·추가 필드·잘못된 JSON은 실패 처리한다. 따라서 자유 대화의 풍부함과 캐릭터별 표현 차이는 제한적이다. 카드 정보가 선택에 제공되지만 성격 효과를 입증한 것은 아니다. 사실 질문에는 확인 불가 응답을 쓰며, 행동 수락·완료 문장은 허용 후보에 없다.

경로: 브라우저 → 인증된 대화 API → AgentConversationModel → NpcThinkBridge.converse → 기존 NpcRelay의 plan 작업 → 판단 전용 데스크탑 worker → 로컬 qwen3:8b. purpose는 `agent_conversation_v1`이다. 집 마련 프롬프트를 쓰지 않는다. `think:false`, temperature 0, seed 42, num_predict 120이다.

일반 NPC가 direct인 서버에서도 대화 relay를 별도로 만들려면 **로컬/격리 환경에서** `app.agents.conversation.relay-enabled=true`를 지정한다. 기본 false다. 일반 NPC LLM은 direct를 유지하며 운영 전역 NPC 모드를 바꾸지 않는다. 기존 plan-only relay를 사용한다. Ollama 외부 공개, 새 Gateway·큐·실행기, RunPod는 필요 없다.

대화 모델 동시 처리 1, 대화 자체 대기 큐 0(혼잡 시 즉시 안내), 공유 plan 큐 최대 2, 모델 대기 12초, 실패 후 5초 backoff, 사용자 발화 간격 700ms다. 배경 NPC 잡담의 인위적 3~15초 지연이나 30초 간격을 적용하지 않는다. 기존 plan 작업과의 자원 공유는 남아 있다.

## 분리·실패 처리

사용자별 서버 세션 하나, 최대 1,024개, 10분 만료, 최근 8줄, 중복 결과 20건을 메모리에만 둔다. 닉네임 대신 UUID와 양쪽 접속 ID 및 공간을 묶는다. 세션 전환·창 닫기·재접속 뒤 늦은 응답은 발행하지 않는다. 클라이언트도 계정/요청 epoch로 이전 결과를 버린다. 창을 바꾸는 서버 요청은 순서대로 처리한다.

서버의 공개 메시지 ID는 서버가 만든 교환 UUID·발화자 UUID·요청 ID·발화 방향으로 분리한다. 같은 요청 ID를 다른 사용자나 새로운 대화 세션이 재사용해도 공개 HUD의 메시지가 충돌하지 않는다. 같은 세션/요청 ID에 다른 문장은 거부한다. 최대 20건의 중복 보존 이후에는 오래된 ID의 영구 중복 방지를 보장하지 않는다.

대상 이탈/공간 변경은 주기적 근처 목록 확인과 서버 재검증으로 처리한다. 모델 실패는 오류 안내이며 AI 답변으로 위장하지 않는다. `다시 확인`이나 같은 문장 재전송은 실패한 요청 ID를 재사용해 네트워크 응답 유실 뒤 중복 발행을 막는다. 대기 표시도 실제 요청 상태에만 연결한다. 이름 조회 API 장애는 기존 공개 WebSocket 채팅을 차단하지 않는다. 모호한 대상·권한 거부는 사용자에게 보인다. 이름 호출 후보도 같은 공간·대화 거리 안으로 제한한다.

로그는 요청 ID·대상·의도·처리 방식·지연·실패 코드 중심이다. 신규 영구 대화 원문 저장소는 없다. 공개 발화는 기존 신고용 IslandChatLog에 남는다. 세션과 브라우저 최근 대화는 크기를 제한한다.

## 검증 근거 (2026-11-13)

로컬 실제 게임과 격리 Postgres/S3Mock, 실제 WebSocket AI 두 명, 실제 Ollama worker로 확인했다. 운영 계정·공개 채팅·데이터는 사용하지 않았다.

- 브라우저: 캐릭터 더블클릭 → 올바른 이름/AI 표시, 명시적 대상 선택, 이름 호출 `누리야 안녕`, 대상 전환 시 이전 대화 미표시, 공개 범위 문구 확인.
- 브라우저: `같이 ㄱ?` → 실행 불가 안내, 실제 Qwen 키 선택 응답 확인. 입력 중 W는 입력창에만 들어가고 플레이어 좌표 유지. 한글 조합 Enter의 기본 동작 차단. Esc 후 canvas 포커스 복귀. 검사 구간 pageerror 0.
- 서버/클라이언트 회귀: 계정·대상·공간 분리, 권한, 중복, 늦은 응답, 취소/탑승 역할, 반복 억제. 모델 장애·timeout·잘못된 출력은 모의 주입으로 검증하며 공유 Ollama를 끄지 않았다. 세부 실행 수는 MR 결과에 기록한다.
- 실제 Qwen 계약 6표본: 12,331 / 3,869 / 3,460 / 3,006 / 4,644 / 2,950ms. Schema 유효 6/6. 콜드 호출 포함 P95 12,331ms로 5초 목표 **미달**. 나머지 5개는 2.95~4.64초였으나 장기 성능 보장은 아니다. 직접 HTTP 테스트 어댑터의 모델 시간이며 브라우저 왕복 P95로 계산하지 않았다. 실제 relay 경유 UI 응답은 별도 기능 확인이다. 자유 문장 생성 성능이나 의도 정확도 100%를 의미하지 않는다.
- 대기 표시 0.5초 목표는 정량 계측하지 않았다. 모바일은 명시적 진입 UI와 반응형 CSS를 제공하며 실제 모바일 기기 검증은 남았다.

재현: `AgentConversationPlaygroundTest`는 `CONVERSATION_PLAYGROUND=1`, `CONVERSATION_QA_DIR=<개인 임시 폴더>`일 때만 18145 포트의 격리 서버를 연다. 로컬 Ollama가 필요하다. 프런트는 `BACKEND_PORT=18145 npm run dev -- --host 127.0.0.1 --port 5179`. 임시 폴더의 ready.json은 격리 전용 계정이다. 검증 후 같은 폴더에 stop 파일을 만들어 종료하고 자신이 띄운 포트·브라우저만 정리한다. 테스트의 자원은 운영 자원과 공유하지 않는다.

Windows PowerShell에서는 저장소 루트의 첫 터미널에서 다음처럼 연다. 매번 새 임시 폴더를 써서 이전 stop 파일과 섞이지 않게 한다.

```powershell
$env:CONVERSATION_PLAYGROUND = '1'
$env:CONVERSATION_QA_DIR = Join-Path $env:TEMP ('seoulisland-conversation-' + (Get-Date -Format yyyyMMddHHmmss))
cd backend
.\gradlew.bat test --tests '*AgentConversationPlaygroundTest'
```

두 번째 터미널은 저장소의 `frontend`에서 `$env:BACKEND_PORT = '18145'`를 지정한 뒤 `npm run dev -- --host 127.0.0.1 --port 5179`를 실행한다. `http://127.0.0.1:5179`에 접속해 첫 터미널의 QA 폴더에 생성된 ready.json의 격리 계정으로 로그인한다. 종료할 때는 다른 터미널에서 `Set-Content -LiteralPath '<QA 폴더>\stop' -Value done`을 실행한다. 서버는 ready 파일 생성 후 최대 15분이면 자동 종료한다. 테스트 종료와 18145 포트 해제를 확인하고, 프런트 개발 서버는 해당 터미널에서 Ctrl+C로 종료한다.

## 후속 범위

6번 장기 이름·취향 기억과 실제 활동 답변은 별도 계약/검증 후 진행한다. 동행·차량·공동 게임은 서버 허가와 실제 도구 결과를 연결하는 별도 단계다. 이 변경만으로 시연 전체가 완성되는 것은 아니다. develop 병합과 운영 배포를 구분한다.
