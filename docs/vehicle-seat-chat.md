# 착석 채팅 수정 v1

## A 연결 계약

`VehicleAppearanceService.readSeat/saveSeat`의 소유권·ACTIVE 차량·생성 모드·본인 허용 목록과 `appearance_revision` CAS를 그대로 사용한다. `appearance_config_json.seat` v1은 변경하지 않는다. GLB·물리·조수석은 수정하지 않는다.

좌표는 fitBody 이후 차체 local bounds에 대한 `(x/width, (y-bottom)/height, z/length)`이다. +X는 운전자 왼쪽, +Y 위, +Z 앞이다. 실제 cm 환산 근거가 없어 cm 명령은 확인 요청으로 돌린다. `position` 범위 x/z -2..2, y -1..3, yaw -180..180도, avatarScale .1..2다. 저장값 누락/미지원은 기존 자동 좌석이다. 미리보기의 실제 자동 좌석·캐릭터 크기를 정규화해 상대 편집의 시작점으로 쓰며, 허용 범위 밖이면 표면 선택을 요청한다.

## 명령·비동기

POST `/api/v1/me/vehicles/{ownedAssetId}/seat/interpret`에는 requestId·text·current·selected만 보낸다. 계정/대상/모델/URL은 요청이나 모델이 정할 수 없다. 서버가 A 권한 검사 후 모델을 호출한다. 명령은 move/position/yaw/scale/select/reset/undo/redo/clarify뿐이고 모양·자료형·범위·유한 숫자를 재검증한다. 다른 필드, 코드, URL, 차량 ID는 거절한다. 모호한 부위·미지원 도색/바퀴/차체는 clarify다.

응답은 서버에 저장하지 않는다. UI와 채팅은 createSeatSession의 change/command/undo/redo/reset/save를 공유한다. 저장 전 이력만 유지하며 저장 성공 시 기준점을 갱신한다. 저장 실패·CAS 충돌은 초안을 유지한다. 저장은 기존 PUT seat API만 사용한다.

채팅 한 건만 처리하고 동일 requestId+입력의 서버 응답을 재사용한다. 다른 입력/차량으로 requestId 재사용은 거절한다. 응답 대기 중 수동 편집·undo/redo·취소·저장·재조회 등 세션 상태가 한 번이라도 바뀌면 응답을 버린다. 차량 전환·계정 epoch 변경·unmount 응답도 버린다. LLM 실패를 성공이나 저장으로 표현하지 않으며 수동 조작은 계속된다. 대화 이력 전체를 보내거나 저장·로깅하지 않는다.

## 제공자·제한·공개

기존 NpcRelay의 인증된 outbound HTTPS 경로를 재사용하되 **seat 전용 작업 종류**를 쓴다. `NPC_RELAY_SEAT_ONLY=true` relay는 seat만 받으며 NPC chat/plan/stt/tts/embed를 받지 않는다. 따라서 자동차 편집을 켜기 위해 다른 NPC 기능을 활성화하지 않는다. 기존 일반/plan relay도 seat를 받지 않는다. 실제 Ollama는 relay PC의 127.0.0.1:11434에 있다. 운영 서버 localhost를 PC로 해석하지 않는다. 인증 파일은 수정하지 않는다.

- `VEHICLE_SEAT_CHAT_ENABLED=false` 기본: B만 독립 OFF. A의 `VEHICLE_SEAT_ENABLED`와 UUID 목록도 모두 통과해야 한다.
- `VEHICLE_SEAT_CHAT_MODEL=qwen3:8b`: 기존 설치 모델, endpoint는 기존 relay 설정.
- `VEHICLE_SEAT_CHAT_TIMEOUT_MS=12000` (1~15초 제한): 기존 AgentConversationModel의 12초와 120-token 예산을 재사용. 파싱 전 HTTP 본문 8192바이트 제한, 입력 400자, 전체 구조화 입력 2048자, 출력 2048자, 최근 대화 없음. 본문을 기다리는 연결 제한은 기존 Tomcat connection-timeout 정책을 따른다.
- 1인 진행 중 1건, 분당 10건: 기존 NPC 20건/분보다 보수적으로 절반. relay 대기 상한 2는 기존 plan 상한과 동일하나 seat와 plan은 별개로 계산. 서버 admission map 최대 1024개·60초 유휴 만료·분당 캐시 최대 10개.
- 조금 이동 .05(차체 치수 배수), 조금 회전 5도, 크기 .05배 가감. UI와 동일. 서 있는 캐릭터 키가 차체 최대 치수 절반인 값을 크기 1배 기준으로 한다.
- seat relay의 Ollama HTTP 호출도 15초로 제한하며 모델 출력은 120 token, keep-alive는 5분이다. 기존 다른 작업의 제한은 변경하지 않는다.
- 기존 생성 베타·RunPod와 무관하다. relay/모델 장애에는 별도 규칙 parser를 성공으로 위장하지 않는다.

## 검증 구분

자동 테스트는 폐쇄 명령·범위·권한·재전송·빈도 제한·시간 초과·늦은 응답·수동 경쟁·취소/undo/redo/reset·저장 실패/충돌과 A 변환을 검증한다. Python relay fixture는 작업 종류 격리를 확인한다.

`python scripts/verify-seat-llm.py`는 이미 설치돼 켜진 localhost qwen3:8b에만 접근하는 명시적 비운영 시험이다. 서버 프롬프트와 실제 Relay.chat을 사용한다. 모델을 설치하거나 운영 계정/차량을 만들지 않는다. CI mock 통과와 실제 모델 시험, 운영 relay 연결, 사용자 화면 검증을 각각 구분해 보고한다.

수동 승격·운영 설정·seat 전용 relay 기동은 구체적 배포 범위와 기존 운영 영향 확인 후 승인 범위에서 진행한다. UI 화면 검증은 사용자가 수행한다.
