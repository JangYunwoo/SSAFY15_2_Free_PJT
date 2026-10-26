# 5단계 — 노트북 relay · 장애 복구 (2026-10-26)

## 바꾼 것

| 무엇 | 어디 | 왜 |
|---|---|---|
| LLM 이 대답을 못 하면 503 대신 **그 주민 · 그 상황 노트**로 대답 (mode=rest) | `NpcChatService.llmFallback` | 503 이면 화면이 주민당 고정 대사 2개만 번갈아 → 장애 중 반복 96.7% (2단계 S2-1). 이제 장애 중에도 성격 · 생활 · 부탁 상태가 맞는 대답 |
| 회로 차단기: 연결 장애 3번 잇달아 → 30초 동안 LLM 을 안 부르고 바로 노트 → 그 뒤 한 말로 시험 → 성공하면 자동 복귀 | `NpcBreaker` | 장애 중 말마다 시간 초과를 기다리지 않게 (fallback 전환 2초 목표). 형식 오류는 장애로 세지 않는다 |
| 운영 숫자에 LLM 대신 노트 까닭(llm_error · format) · 화면 자리 상태에 차단기 | `NpcStats.llmFail` · `seatStatus.breaker` · `breakerStatus()` | 6단계 관리자 화면 |
| 말 벡터 제한 시간 ≤ 대답 제한 시간 | `OllamaNpcLlm.embedTimeout` | 멈춘 Ollama 에서 1초 제한인데 말 한 번 6초 (벡터 5초 고정) — 실제 HTTP 테스트로 찾음 |
| `NPC_TIMEOUT` 기본 30s → 15s | `application.yml` · `NpcProperties` | 넘으면 노트로 대답하므로 15초 넘게 기다리게 하지 않는다 (실측 p95 2.5초 · 최대 8.7초) |
| relay: 한 PC 에 하나만 (127.0.0.1:8792 잠금) | `relay.py single_instance` | 같은 GPU 를 두 번 세지 않게. 이 PC 에서 실제로 예전 relay.py 2개가 같이 떠 있었다 |
| relay: 게임 서버 연결 실패면 5 → 10 → 20 → 40 → 60초 (복구되면 5초로) | `relay.py Backoff` | 서버가 오래 꺼져 있을 때 5초마다 두드리지 않게 |
| 운영 스크립트 `relay-ctl.ps1`: status · start · stop · restart · logs · model(목록 · 미리 올리기) · gpu · autostart(로그온 자동 시작) | `npc-relay/relay-ctl.ps1` | 노트북 운영. 기존 `setup-laptop.ps1` 의 켜기 파일(죽으면 10초 뒤 다시 켬)을 그대로 쓴다. 비밀값 파일은 모델 줄만 읽는다 |

이미 있던 것 (코드로 확인): relay 인증(worker 자격 증명, 401 이면 relay 종료) · 연결 timeout 2초 · claim 길게 기다리기 ·
실패한 작업은 다른 PC 에 한 번 더 · 줄 상한 32 · 동시 자리(PC 상태로 계산, 느림 · 메모리 부족이면 자리 0) · 3D 생성 중 GPU 양보 ·
relay 가 30초 안 오면 자리 0 → 바로 쉬는 모드 · 서버가 뜨면 모델 미리 올리기(`NPC_WARMUP`) · 대화창을 닫은 뒤 온 대답은 화면이 버림
(`engine.js npcSay: if (dialog !== d) return`) · 같은 대화창에서 대답을 기다리는 동안 새 말 막음(`busy`).

## 장애 시나리오

| # | 시나리오 | 검증 | 결과 |
|---|---|---|---|
| 1 | Ollama 종료 (연결 거부) | `NpcBreakerTest` 실제 HTTP · `NpcApiTest` · 평가 fallback 모드 | 200 노트 대답 · 3번 뒤 바로 노트 |
| 2 | relay 종료 | `NpcRelayTest`(30초 안 오면 자리 0) · 평가 note 모드(relay 없음) | 쉬는 모드 100% 성공 |
| 3 | 노트북 네트워크 끊김 | = 2 (claim 이 안 옴) + relay 쪽 backoff | 서버는 쉬는 모드 · relay 는 복구되면 다시 붙음 |
| 4 | 백엔드 ↔ relay 끊김 | relay `Backoff` 테스트 | 5 → 60초 간격, 복구 즉시 5초 |
| 5 | 응답 timeout (연결은 받고 대답 없음) | `NpcBreakerTest` 실제 HTTP black hole (제한 1초) | 말 한 번 ≤ 2초 + 여유 · 3번 뒤 0.3초 안 노트 |
| 6 | 잘못된 인증 | 기존 `NpcRelayApiTest` · relay 401 → 종료 로그 | 작업 안 넘어감 |
| 7 | 모델 미로딩 | 서버 warmup · `relay-ctl model` 로 미리 올리기 | 첫 대답이 늦으면 15초에서 노트 |
| 8 | 메모리 부족 | relay 가 OOM 을 알리면 1분 자리 0 (기존) · 실패는 노트 | 쉬는 모드 |
| 9 | 동시 요청 과부하 | 자리 · 줄 상한(기존) · 줄 서면 이번 말은 노트 | 7단계 부하에서 잰다 |
| 10 | 노트북 재부팅 | `relay-ctl autostart` (작업 스케줄러 로그온 트리거) | **이 PC 에서 등록은 안 했다** (다른 세션 PC 라 시스템 설정을 바꾸지 않음). 스크립트 구문 검사 · status 실행만 |
| 11 | relay 복구 | 차단기 반열림 시험 → 닫힘 (`NpcBreakerTest.장애와_복구`) · relay 가 claim 하면 자리 > 0 | 자동 LLM 복귀 |
| 12 | LLM 응답 중 게임 서버 재시작 | 작업 줄은 서버 메모리 → 재시작 뒤 relay 의 complete 는 404 로 끝나고 다음 claim | 화면은 대답 실패 → 고정 대사 한 번, 다음 말부터 정상 |

같은 요청 중복 응답: 서버는 작업 id 마다 한 번만 완료(`NpcRelay.finish` 는 이미 끝난 작업을 무시), 화면은 기다리는 동안 새 말을 막는다.

## 테스트

- `NpcBreakerTest` 4개 (차단기 상태 · 장애와 자동 복구 · 형식 오류는 장애 아님 · 실제 HTTP 시간 초과 · 연결 거부)
- 503 을 기대하던 기존 테스트 4곳을 새 동작(200 노트)으로 고침 (`NpcApiTest` · `NpcChatServiceTest` 2 · `NpcQualityBaselineTest$Fallback`)
- `npc-relay/test_relay.py` + 2개 (backoff · 잠금 포트) → 8개 통과
- NPC 백엔드 테스트 206개 통과 (3 skip: GPU 전용)
- `relay-ctl.ps1` 구문 검사 0 오류 · `status` · `gpu` 실행 (읽기만)

## 하지 않은 것

- 클라이언트가 연결을 끊으면 Ollama 생성 취소: Java HttpClient 요청을 끊어도 Ollama 쪽 생성이 멈춘다는 보장이 없고,
  15초 제한 + 차단기로 충분하다고 보고 두었다.
- 실제 노트북 재부팅 · Ollama 프로세스 종료: 이 PC 의 Ollama 를 다른 세션이 쓰고 있어 끄지 않았다. 같은 효과(연결 거부 · 무응답)를 실제 HTTP 로 재현했다.
