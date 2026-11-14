# AI 발표 근거 수집 계획

- 코드 기준: MR !2189 source `60760152df3eae93638bdaa55e6fa416fea8b341`, develop 병합 `3873760739a564a357959a9cc60f37b0ddf4a33a`.
- 목적: 세 주민의 실제 활동과 근거 출처를 분리하고 집값 변경·구매의 기존 서버 계약을 재확인한다.
- 운영은 읽기 전용이다. 배포·모드 변경·시험 발화·강제 행동·데이터 변경을 하지 않는다.
- 이번 운영 표본은 조회 시각 직전 10분의 기록을 한 번 조회하는 **회고적 로그 표본**이다. 새 10분 연속 관찰이나 장기 안정성 시험이 아니다. 조회 창은 DB 트랜잭션의 UTC 시각으로 고정한다.
- 대상은 agent_cards → LOCAL auth_identities → players로 확인한 신일·세연·진우 세 계정이다. 이름만으로 매칭하지 않는다.
- SQL은 `BEGIN READ ONLY`, statement timeout 5초, 세 계정 범위로 제한한다. 운영 모델 호출·재시도·브라우저 시간은 기록이 없으면 미관찰로 둔다.
- 활동 분모는 해당 창에 selected_at이 속한 ActionRun이다. DONE·FAILED·STARTED를 분리하며 진행 중 작업을 완료 분자에 넣지 않는다. 작업 종료가 보상 성공을 증명하지 않는다.
- 결정 분모는 같은 창의 agent_decisions다. 규칙·AI를 구분하고 결정 건수를 행동 성공 건수에 더하지 않는다.
- 주택은 property_class와 ACTIVE 소유권으로 확인한다. FARM·차고를 주택 완료로 세지 않는다. 기존 집 보유 상태와 활동 관찰은 구매 순간부터의 연속 관찰이 아니다.
- 격리 서버 자료: 기존 AgentAiCitizenActiveApiTest를 실제 Spring·Postgres에서 재실행해 가격 버전·PRICE_CHANGED·허용 대안·구매·원장·멱등성 계약을 확인한다. LLM과 실행기 전체의 종단 간 구매 시연은 아니다.
- 실행기 자료: 기존 home-price-replan/home-purchase/home-planner 테스트를 실행한다. 모의 API·모의 모델을 사용하는 로직 회귀 결과이며 실제 운영/Qwen 성능으로 해석하지 않는다.
- 실제 브라우저 플레이·전체 연속 시연·체감 난이도는 사용자 확인 대기다. 이번 작업에서 실행하지 않는다.
