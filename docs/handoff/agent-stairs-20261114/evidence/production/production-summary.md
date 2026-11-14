# 세 주민 운영 관찰 — 2026-11-14

## 측정 계약과 환경

측정 계획은 관찰 전에 work-record.md에 기록했다. 관찰창은 **2026-11-13 19:30:11–19:40:11 UTC (11월 14일 04:30:11–04:40:11 KST), 600초**다. 주민별 종료 작업 3건 목표를 두었으며 세 주민 모두 목표를 충족했다. 운영은 READ ONLY 트랜잭션과 읽기 전용 컨테이너 조회만 사용했다. 시험 발화·강제 행동·모드 변경·배포·시험 데이터 주입은 하지 않았다.

시작/끝 모두 실행기 AI_CITIZEN_MODE=OFF, 대상 override 없음. 운영 체크아웃은 ac14615027bbd3f05052aa8040d5535a69de0d37로 동일했다. 체크아웃 SHA를 배포 버전으로 단정하지 않는다. 실제 컨테이너 image ID와 마운트된 runner/life/config의 SHA256은 production-observation-end.txt와 production-source-hashes.txt에 보존했다. 이번 develop 변경이 운영에 배포됐다는 뜻이 아니다.

| 주민 | login ID | UUID |
|---|---|---|
| 신일 | agentddf5b910de62 | 05335054-6ac0-4bea-8fe0-8c0b7ca38ab0 |
| 세연 | agente30629857ada | 25964b26-6f15-4dcd-8a58-181791b5e00e |
| 진우 | agentfae1bb57315c | c5e4aaf7-c7c6-4a7a-95e3-65be9bd6add7 |

계정은 agent_cards→LOCAL auth_identities→players 연결로 확인했다. 같은 이름만으로 매칭하지 않았다.

## 실제 기록

관찰창에서 선택된 ActionRun 37건: DONE 35, FAILED 1, 관찰 종료 시 STARTED 1. 완료된 36건과 진행 중 1건을 분리한다. 전부 source=rule이다. 완료 건수는 실행기 작업 종료 기록이며 게임 점수·낚시 성과·보상 성공을 뜻하지 않는다.

| 주민 | 종료 작업 | 실패·미완료 | 완료된 탐험의 평균 시간 | 결정 기록 |
|---|---|---|---|---|
| 신일 | 탐험 DONE 14 | 배틀 FAILED 1: NOT_AVAILABLE / PERMANENT_INVALID, 3.92초 | 13.22초, n=14 | rule 15건 |
| 세연 | 탐험 DONE 9 | 배틀 STARTED 1, 종료 시 미완료 | 15.59초, n=9 | rule 12건 |
| 진우 | 탐험 DONE 12 | 해당 창의 실패·취소 기록 없음 | 15.60초, n=12 | rule 12건 |

규칙 결정 39/39의 policy_source=rule, reason_code=RULE_SELECTED. 판단 기록을 작업 성공 분자에 합치지 않는다. 동일 주민의 시작/종료 시각이 겹치는 작업 쌍은 이 관찰창의 SQL 검사에서 0쌍이었다. 재접속·정리 실패·모델 장애가 발생한 구간의 복구를 확인한 것은 아니다.

## 집 마련 이후 관찰과 제안

실제 주거 원장을 추가 조회했다. 신일은 OFFICETEL 1채, 세연은 HOME 1채와 각각 FARM 1개를 보유한다. 두 주민의 buy_home/own_home 목표는 DONE이다. 해당 상태에서 탐험을 반복하고 배틀을 시도하는 기존 규칙 행동이 관찰됐다. 집 구매 순간부터 다음 활동까지 연속 관찰한 자료는 아니다.

진우의 PROPERTY 1개는 FARM이다. buy_home/own_home은 ACTIVE이며 주거 소유가 확인되지 않았다. 진우를 ‘집 마련 완료 후 행동’ 표본에 넣지 않는다.

정책 제안: 집 마련 완료 뒤의 목표·선택 이유를 별도로 보여 주고, 반복 탐험의 효용과 콘텐츠 재시도 대기를 평가할 수 있다. 진우는 현재 목표의 필요 자금·막힘을 따로 관찰해야 한다. 이는 제안이며 새 구매/생활 정책을 구현하거나 운영에서 켜지 않았다.

## 검증 한계

- 이번 창의 AI 시민 Planner 모드는 OFF다. Qwen 판단·자율 구매·낚시 성과를 실측했다고 주장하지 않는다.
- 모델 지연·오류·timeout·재시도·복구와 cold/warm 구분은 이번 운영 관찰에서 미관찰이다. 일반 NPC/채팅 모델 전체 호출 수가 0이었다는 뜻도 아니다.
- 10분의 작은 표본으로 정확도·P95·장기 안정성을 일반화하지 않는다. 시간은 ActionRun started_at→finished_at의 초 단위이며 브라우저 왕복/모델 처리 시간이 아니다.
- 중간 수집은 start, 유한 창 종료 후 수집은 end로 구분해 보존했다. 후속 보충 조회는 수집 시각이 다른 자료다.
- 세연의 진행 중 배틀은 완료·보상으로 집계하지 않는다. 실패 1건을 제외하고 성공률을 부풀리지 않는다.
- 금융 원장 전체·실시간 화면·위치·좌석·presence를 전부 대조한 운영 통합 시연 자료는 아니다.

근거: production-baseline.txt, production-observation-start.txt, production-observation-end.txt, production-extra.txt, production-property-classes.txt, production-source-hashes.txt. 인증정보·불필요한 개인정보·모델 내부 추론 원문은 수집하지 않았다.
