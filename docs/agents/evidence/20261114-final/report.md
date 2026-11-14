# 수집 결과와 검증 범위

## 구현과 병합

63빌딩 실제 주민 모집 구현은 [!2189](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/2189)로 develop에 병합했다. source 검사 SHA는 `60760152df3eae93638bdaa55e6fa416fea8b341`, 병합 SHA는 `3873760739a564a357959a9cc60f37b0ddf4a33a`다. 일반 채팅 !2184, 대화 정지 !2186은 선행 병합이다.

- 권한 결함 수정: 초대되지 않은 계정의 join 거절이 기존 모집방을 실패 처리하지 않도록, 멤버십을 lease 조회·상태 변경보다 먼저 검사한다. 일반 사용자·다른 AI 요청 이후 정상 초대자의 참가가 유지되는 회귀 검사 포함.
- 운영 노출 경계: 새 `app.agents.stairs-cohort-enabled`는 기본 false. 기존 `interactions-enabled`와 둘 다 true여야 모집·참가가 가능하다. state/leave는 정리에 사용할 수 있다. 운영 설정은 변경하지 않았다.
- develop은 매일 01:00 KST 자동 master 승격 대상이므로, develop 병합을 영구적인 운영 미반영 보장으로 설명하지 않는다. 이번 작업은 배포·모드 전환을 실행하지 않았다.

## 자동 검사

| 구분 | 실제 결과 | 해석 |
|---|---|---|
| 로컬 실행기 전체 | 860/860 통과 | 코드·모의 통신 회귀 검사 |
| 로컬 프런트 관련 검사 | 557/557 통과, 빌드 성공 | 화면을 직접 조작한 검증은 아님 |
| 로컬 stairs 백엔드 | 22건 중 21통과·opt-in 1제외 | 실제 수동 fixture는 실행하지 않음 |
| MR 필수 CI 실행기 | 860/860 통과 | source SHA 일치 |
| MR 필수 CI 프런트 | 557/557 통과·CI 보고서 자가 검사 5/5·빌드 성공 | 로컬 결과와 별도 실행 |
| MR 필수 CI 백엔드 | executed 34, skipped 0, failed 0 | CI 선택 범위. 로컬 stairs 22건과 혼동하지 않음 |
| 병합 후 집 구매 API | 12/12 통과 | 실제 Spring·일회용 Postgres/S3Mock, NpcThinkBridge는 mock |
| 병합 후 집 계획·가격·구매 실행 로직 | 102/102 통과 | 모의 게임 API를 사용하는 Node 검사 |

CI 출처: `evidence/mr2189-ci.json`. 격리 구매 API는 `evidence/home-api-results.json`. 외부 Claude 추가 검토는 120초 timeout으로 완료되지 않았으며 승인 근거로 세지 않았다. 내부 독립 코드 검토에서 발견한 권한 결함을 수정하고 수렴 검토를 받았다.

## 세 주민 운영 로그

조회 창: **2026-11-14 00:04:25.585510–00:14:25.585510 UTC**, KST **09:04:25.585510–09:14:25.585510**. 조회 시각 직전 10분의 selected_at 기준 회고적 표본이다. 실시간 10분 연속 관찰이나 화면 검증이 아니다. 실제 UUID는 agent_cards → LOCAL auth_identities → players 연결로 확인했다.

| 주민 | DONE | FAILED | CANCELLED | DONE 탐험 평균 | 주거 상태 |
|---|---:|---:|---:|---|---|
| 신일 | 탐험 17 | 배틀 1, home_buy 1 | 0 | 16.90초, n=17 | OFFICETEL 1·FARM 1 |
| 세연 | 탐험 12·story 1 | 0 | 탐험 1 | 21.42초, n=12 | HOME 1·FARM 1 |
| 진우 | 탐험 17 | home_buy 1 | 0 | 18.95초, n=17 | FARM 1, 주거 없음 |

총 작업 **51건: DONE 47, FAILED 3, CANCELLED 1**. 작업 종료 기록이며 구매·보상 성공률이 아니다. 같은 창의 결정 51건은 모두 `decided_by=rule`, `policy_source=rule`, `reason_code=RULE_SELECTED`다. 작업과 결정은 서로 다른 분모이며 합산하지 않는다. 해당 창에서 선택된 작업 사이의 겹침 쌍은 0이었다. 창 이전에 선택된 모든 작업까지 포함한 장기 무겹침을 증명하지 않는다.

실패·취소를 제외하지 않았다. 신일의 배틀은 `NOT_AVAILABLE / PERMANENT_INVALID`, 신일·진우의 home_buy는 `NO_HOME_SPOT / UNCLASSIFIED`, 세연의 탐험 취소는 `PREEMPTED`다. 새 행동 정상 여부·화면·복구까지 입증한 기록은 아니다. 근거는 `production-observation.json`, `production-failures.json`과 읽기 전용 SQL이다.

런타임 근거: `production-runtime.jsonl`, `production-mode-sources.json`. 운영 checkout은 `9fbe6405632bc77ee0de25cb2e654bb5dbc68198`; 실제 container image ID·시작 시각도 별도 기록했다. checkout SHA를 이미지 빌드 SHA로 단정하지 않는다. 컨테이너 환경과 확인 가능한 설정 파일에 AI_CITIZEN_MODE 지정이 없으며 코드 기본값은 OFF다. 실제 메모리 상태 전체를 읽은 것은 아니다. 이번 로그에서 확인된 판단은 모두 규칙 기반이다. 운영 Qwen의 호출·지연·cold/warm·복구는 미관찰이며 0건이라고 단정하지 않는다.

## 집값 변경·구매: 확보한 근거

기존 `AgentAiCitizenActiveApiTest`를 병합 코드에서 재실행했다. 새 정책이나 임의 성공 결과를 구현하지 않았다.

| 조건 | 검사에서 확인한 서버 계약 |
|---|---|
| 가격 2,000→2,600, 기존 판단 가격 2,000 | `PRICE_CHANGED`, 가격 이력 revision 증가, 플레이어 원장 version은 그대로 |
| 가격 변경에 따른 계획 기록 | `PRICE_CHANGED`, 부족액 500→1,100, 이전/새 가격 보존, 허용하지 않은 필드 제외 |
| 허용 대안 2,200과 비허용 대안 | 허용 대안 판단 기록 수락, 비허용 매물 `ACTIVE_ACTION_NOT_ALLOWED` |
| 잔액 2,300, 실제 가격 2,000에 expectedPrice 1,900 | 409 `PRICE_CHANGED`, 잔액 2,300 유지 |
| 같은 매물에 expectedPrice 2,000 | 201, 잔액 300, residentialHomes 0→1 |
| 같은 Idempotency-Key 재전송 | 동일 propertyId·응답, 구매 거래 1건·잔액 300 유지 |
| 새 키로 이미 보유한 매물 재구매 | `ALREADY_OWNED` |

이는 실제 서버·DB의 API 계약 검사다. replan/targetSwitch 입력의 일부는 시험에서 구성했고 모델은 mock이다. Node 102건은 실행기 계획·검증 로직의 별도 모의 API 검사다. 두 결과를 합쳐 실제 Qwen→실행기→구매가 같은 환경에서 연속 성공했다고 주장하지 않는다. 실제 브라우저 구매와 종단 간 자율 구매는 미검증이다.

## 집 마련 이후 행동과 정책 제안

신일·세연은 주거 원장을 보유한 상태에서 탐험·기존 활동이 관찰됐다. **구매 순간부터 이후 행동까지 연속 관찰한 자료는 아니다.** 신일에게도 home_buy 실패 시도가 있으므로 ‘집 마련 완료 후 구매 시도가 완전히 사라진다’고 말할 수 없다. 진우는 FARM만 있어 집 마련 완료 표본에서 제외한다.

후속 제안: 주택 목표 완료와 규칙 기반 추가 구매 시도의 관계를 관찰하고, `NO_HOME_SPOT` 뒤 반복·대체 목표·재시도 대기를 평가한다. 현재 탐험 반복의 빈도와 사용자의 공동 활동 제안을 목표 우선순위에 어떻게 반영할지 설계할 수 있다. **이 제안은 구현·운영 적용하지 않았다.**

## 사용자 확인 대기

최종 코드의 실제 4인 화면 플레이, 체감 난이도, 대화→차량→집→게임의 같은 환경 연속 시연, 화면에서의 실패·복구는 사용자 확인 대기다. 기존 대화 fixture는 AI 2명, 계단 fixture는 3명이다. 별도 fixture의 성공을 연속 시연으로 합산하지 않는다. 자세한 시작·종료·확인 항목은 `manual-verification.md`에 있다.

지정 발표 경로의 현재 원본은 17장이고 AI 설명이 11페이지로 이동했다. 현재 12페이지는 로딩 개선이다. 대상 확인 전 다른 장표를 덮어쓰지 않도록 원본은 수정하지 않았고, 보존 사본·AI 단독 HTML 교체안·대본을 준비했다. 원본 반영은 사용자 선택 대기다.

운영 SQL의 첫 실행은 CTE 이름 `overlaps`가 예약어여서 파싱 실패했다. `overlap_counts`로 수정한 후 읽기 전용 조회에 성공했다. 실패한 쿼리는 관찰 성공 표본으로 세지 않았으며 쓰기 작업은 없었다.
