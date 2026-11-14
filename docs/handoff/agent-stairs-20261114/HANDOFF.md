# 노트북 인계 — 일반 채팅·대화 정지·63빌딩 공동 경기

**미완료 작업 인계다. 63빌딩 최종 완료·develop 병합·운영 배포를 뜻하지 않는다.** 데스크톱에서는 사용자 요청 이후 새 기능 구현과 시험 재실행을 멈추고 코드 보존·자료 선별·원격 전달만 수행했다.

## 1. 받을 저장소와 버전

| 항목 | 값 |
|---|---|
| 원격 | https://lab.ssafy.com/s15-final/S15P31B206.git |
| 작업 브랜치 | `feat/agent-stairs-cohort` |
| 최종 코드 커밋 | `d7ae9bc448a1122548d8e5d9bd47d18a54ea1a82` — WIP, 미완료 63빌딩 코드·테스트·계약 문서 |
| 기준 develop / 인계 시 조회한 origin/develop | `3df47ec8f72b1476cbf58cd926b1042255024514` |
| 조회한 origin/master | `ac14615027bbd3f05052aa8040d5535a69de0d37` |
| 최종 전달 커밋 | 이 문서를 포함하는 위 작업 브랜치 HEAD. 아래 명령의 실제 40자리 SHA로 확인하며, 최종 답변에도 전달한다. 코드 커밋 뒤의 인계 자료 커밋이므로 코드 SHA와 구분한다. |

```powershell
git clone --branch feat/agent-stairs-cohort --single-branch https://lab.ssafy.com/s15-final/S15P31B206.git S15P31B206-handoff
cd S15P31B206-handoff
git rev-parse HEAD
git ls-remote origin refs/heads/feat/agent-stairs-cohort
git lfs pull
Get-Content docs/handoff/agent-stairs-20261114/HANDOFF.md -Encoding UTF8
```

문서 자신의 최종 Git SHA를 본문에 넣으면 그 문서의 커밋 SHA가 다시 바뀐다. 따라서 위에 **검증 대상 코드 SHA**를 고정하고, 인계 자료까지 포함한 **전달 SHA**는 Git HEAD·원격 ref·최종 답변으로 확인한다. `artifact-manifest.json`은 전달 파일의 존재와 내용 확인용이며 기능 검증 결과가 아니다.

데스크톱 실제 작업 경로는 `C:/S15P31B206-chat-v2`, 브랜치는 위와 같다. 원래 `C:/S15P31B206`의 `docs/common-progression-task-plan` 브랜치에는 별도 사용자 변경이 다수 있었으며 어떤 파일도 이번 커밋에 섞지 않았다. 원래 브랜치·worktree·사용자 파일·개인 Downloads 원본은 삭제하지 않았다. 노트북에는 이 절의 새 clone 경로를 기준으로 진행하면 된다.

## 2. 기존 MR·CI·병합

인계 시 GitLab API와 fetch된 커밋의 ancestry로 재확인했다. 필요한 필드만 `evidence/remote-state.json`에 보존했다.

| MR | 상태 | 검사 SHA | 필수 파이프라인 | develop 병합 커밋 |
|---|---|---|---|---|
| [!2184 일반 채팅 통합](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/2184) | merged → develop | `f95dbdb71bcbe910a244255af579c2eefd53b16d` | 296583 success | `c1bd7a66c88e45e12d5c2ff1843dbbd77d078e1b` |
| [!2186 대화 정지·복귀](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/2186) | merged → develop | `4c3824824b36e82074fe06ecbb8c4d0ec5f01cbf` | 296614 success | `3df47ec8f72b1476cbf58cd926b1042255024514` |
| 63빌딩 현재 브랜치 | **기존 MR 없음** — source_branch 전체 상태 조회 결과 빈 배열 | 코드 WIP SHA 위 참조 | **MR 필수 CI 미실행** | 미병합 |

두 병합 커밋은 조회 시 develop에 포함되고 master에는 포함되지 않았다. Git 포함 여부와 실제 운영 배포 여부는 다르다. 이번 기능의 운영 배포·모드 변경은 하지 않았으며, 인계 때문에 develop에 병합하거나 중복 MR을 만들지 않았다.

다음 MR 생성 전 source_branch로 다시 조회해 중복을 피한다. 병합은 `.agents/skills/affected-tests/SKILL.md`를 읽고 필수 검사 성공 후 `scripts/Enable-MrAutoMerge.ps1 <IID>`를 사용한다. `glab mr merge --auto-merge`는 사용하지 않는다.

## 3. 구현 상태와 핵심 계약

### develop에 병합된 구현

- AI 전용 버튼·모달 대신 기존 ChatBox 입력과 공개 HUD·말풍선을 사용한다. 더블클릭 상대 선택, 이름 호출, 선택 변경·해제를 지원한다. 휴대폰은 유지한다.
- 입력 하나는 일반 채팅 또는 대화 API 중 한 경로로만 보낸다. timeout을 일반 채팅 재전송으로 처리하지 않는다. 늦은 lookup/turn/keepalive/poll은 계정·세션·세대·revision으로 차단한다.
- 대화 정지는 기존 interaction/social-plan, Life·Agenda·body 잠금과 lease를 재사용한다. 45초 수락, 10초 실행기 단절, 30초 대화 keepalive, 15분 행동 상한을 적용한다. STOP 미확인이면 생활 재개를 보류한다.
- **채팅 닫기·대상 해제는 기존 ACTIVE 동행·차량·집·게임 행동 취소가 아니다.** 대화 정지만 정리한다. 대화→동행/차량/집 전환은 같은 plan/body 소유권을 넘긴다.

### 현재 WIP 브랜치의 63빌딩 구현

- 기존 `StairsRelayMatch/Service`의 2:2·3:3·빈자리 봇·서버 보상 판정을 유지한다. 사람 사용자의 빈 2:2 방에서 가까운 실제 AI UUID 세 개를 고르는 초대 UI/API를 추가했다.
- 서버가 출근·인증된 AI 계정·lease·거리·공간·차단 관계·기존 상호작용/미정리 상태·다른 경기/모집을 검사한다. 세 주민 이름을 하드코딩하지 않는다.
- 방에 요청 UUID·사용자 연결·AI UUID 세 개·각 lease 세대·45초 모집 만료를 보관한다. 네 실제 소켓이 모두 붙기 전에는 출발하지 않는다. 빈자리 봇은 AI 주민 참가로 집계하지 않는다.
- `agents/stairs-relay.mjs`가 기존 Life의 minigame body 작업 안에서 실제 인증 소켓으로 참가·입력·종료한다. 기존 작업의 key/resume을 보존한다. 오래된 경기 작업은 재시작 복원하지 않고 남은 방을 먼저 정리한다.
- `agents/core/stairs-layout.mjs`는 브라우저와 공유하는 공개 계단 배치와 입력 알고리즘이다. 반응 300–650ms, 최대 4회/초, 실수 확률 6%·추가 500ms, 같은 seq ACK 재시도 1초×최대 3회다. 매 프레임 LLM 호출은 없다.
- 서버의 `agent`, `bot`, `acceptedSteps`와 roomId·ActionRun·보상 원장·정리 기록으로 실제 참가를 구분한다. 방 없음과 world 복귀가 확인되지 않으면 `cleanup_required` 상태로 일반 생활을 막는다.
- 자세한 상태/경계는 `docs/agents/stairs-cohort-contract.md`, 기존 행동 수명은 `docs/agents/interaction-contract.md`를 읽는다.

**미완료:** 최종 코드 SHA에서 실제 세 실행기 재검사·화면 검증, 전체 연속 시연, 위험 경로 통합 검사, MR3 필수 CI와 develop 병합. 아래 개발 중 경기 성공을 최종 통합 완료로 합산하지 않는다.

## 4. 마지막 실행 버전·실제 경기 증거

### 버전의 한계

마지막 전체 관련 백엔드 검사와 Node 검사 당시 미커밋 코드의 내용은 현재 코드 커밋 `d7ae9bc448a1122548d8e5d9bd47d18a54ea1a82`에 보존했다. 당시 HEAD는 기준 develop였고 작업 파일이 수정된 상태였다. 이 커밋은 인계 때 만든 것이므로 당시 이미 그 SHA로 실행했다고 주장하지 않는다.

실제 4인 경기(2026-11-13 20:20–20:21 UTC)는 **기준 develop + 당시 WIP의 개발 중 버전**이었다. 그 뒤 일반 종료 fence 우회 차단, 모집 만료와 자동 출발 경합, 복구 single-flight, UI 재조회 복구 등의 수정이 더 들어갔다. 당시 실행 파일의 불변 commit/전체 patch snapshot은 남기지 못했다. 따라서 이 경기는 **격리 프로토콜 수준의 개발 중 증거**이며 최종 SHA 성공 근거가 아니다. 노트북에서 최종 버전으로 다시 실행해야 한다.

### 시험 환경과 참가자

- Windows / PowerShell, Node `v24.18.0`, npm `11.16.0`, Temurin Java `21.0.11+10-LTS`, Gradle wrapper `9.1.0`, Docker client/server `29.6.1`.
- 실제 Spring Boot 격리 서버 `127.0.0.1:18145`, Testcontainers `postgres:16`, `adobe/s3mock:5.2.3`. 운영 DB·운영 API는 사용하지 않았다.
- 실제 `agents/runner.mjs` 한 프로세스가 세 fixture 카드를 실행했다. 사용자 한 계정은 REST/Island/게임 WebSocket과 허용 step 입력을 자동화했다. **사람이 브라우저에서 끝까지 플레이한 결과가 아니다.** 최종 게임·실행기·점수·보상은 stub으로 대체하지 않았다.
- 시험 계정·초기 위치·출근, 필수 선행 목표 완료/스토리 대기는 격리 fixture의 초기 조건이다. 기존 원래 활동을 마친 실적이나 실제 획득 재산으로 집계하지 않는다.

공통 roomId: `df830545-6fc9-4cc2-8b0e-3558a9d20049`.

| 계정 | 실제 player UUID = 경기 participant ID | 서버 수락 입력 | agent / bot | 서버 보상 |
|---|---|---:|---|---:|
| stairsfixture0, 자동화된 사용자 | `f5d6b958-f185-461d-8e94-748056c9df0f` | 32 | false / false | 50 |
| stairsfixture1 | `83d19fc8-c4a9-4707-a879-93069256e48b` | 32 | true / false | 150 |
| stairsfixture2 | `ac77aeca-6c5d-4e17-9e1e-fde7776a741a` | 31 | true / false | 50 |
| stairsfixture3 | `f9dd0e6a-41d8-42ef-8f5f-bea6b260f77f` | 31 | true / false | 150 |

연결 근거는 `StairsPlaygroundTest`가 signup/login→`/me`로 얻은 UUID, 같은 UUID가 든 invitation, 최종 players/results와 본인 인증 소켓이다. `evidence/stairs-initial/finished.json`, `invitation.json`에 참가자 ID를 보존했다. 두 팀 모두 63층, 완료 시간은 49.163초 / 46.783초였다. 난이도 보정/장기 품질의 충분한 표본은 아니다.

`runner-events.jsonl`의 세 `stairs-return cleared=true`, `runs.json`의 같은 roomId correlation을 가진 minigame DONE 3건, 그 종료 뒤 시작한 story 활동, `ledger.json`의 GAME_REWARD 4건을 교차 확인했다. 실제 경기 참가·입력·정리 후 다음 활동 시작의 증거다. 중단되던 이전 원래 활동의 장시간 연속 복귀까지 증명한 것은 아니다. `positions.json`은 후속 격리 위치 스냅샷이며 좌표를 강제로 수정한 결과가 아니다.

## 5. 실행한 테스트·실패·재실행 사유

자료는 `evidence/tests/`의 선별 결과다. raw XML/system-out/세션 로그는 복사하지 않았다. 이 인계 작업에서는 기능 시험을 다시 실행하지 않았다.

| 구분 | 명령 | 실제 결과와 한계 |
|---|---|---|
| MR1 | frontend affected + build | 591 통과, build 통과, CI 296583 성공 |
| MR2 실행기 | `node --test agents/test/*.test.mjs` | 850/850 통과 |
| MR2 frontend | 기준 SHA 지정 `npm run test:related` + `npm run build` | 564 통과, build 통과 |
| MR2 backend 도메인 | `gradlew.bat test --tests 'com.ssafy.seoulisland.agent.*'` | 339건 중 2실패·2skip. 원인과 후속 수정은 아래에 명시 |
| MR2 수정 API 검사 | `gradlew.bat test --tests com.ssafy.seoulisland.agent.AgentInteractionsApiTest --tests com.ssafy.seoulisland.agent.AgentRosterApiTest` | 같은 조합 21+7=28/28 통과. 수정 후 전체 339를 다시 실행했다고 주장하지 않는다 |
| MR2 CI backend | 296614 | 179건(178통과·1skip), API 클래스는 선택되지 않음. 별도 실제 API 검사와 구분 |
| MR3 선택기 | Git Bash `scripts/backend-test-plan.sh --files <stairs 변경 경로들>` | `com.ssafy.seoulisland.stairs.*` 선택 |
| MR3 backend 최종 | backend에서 `gradlew.bat test --tests 'com.ssafy.seoulisland.stairs.*' --console=plain` | 19건 중 **18통과·1skip**, 실패/오류 0. opt-in playground skip. 2026-11-14 05:30 KST 종료, BUILD SUCCESSFUL |
| MR3 실행기 최종 | `node --test agents/test/*.test.mjs` | **860/860 통과**. 코드 커밋에 보존한 source 상태 |
| MR3 frontend | `$env:TEST_BASE_SHA='3df47ec8f72b1476cbf58cd926b1042255024514'; npm run test:related` | **557/557 통과** |
| MR3 frontend build | `npm run build` | 성공, 20.94초. 기존 번들 크기/Three 메시 경고가 있음 |
| 실제 격리 fixture | `STAIRS_PLAYGROUND=1`, `STAIRS_QA_DIR` 지정 후 opt-in test | BUILD SUCCESSFUL. 그 서버와 실제 세 runner로 위 프로토콜 경기 수행. 최종 SHA 시연은 아님 |

발생했던 실패와 재실행 이유:

1. MR2 최초 wrapper는 미커밋 diff를 보지 않아 none을 반환했다. 성공 근거에서 제외하고 `--files` 선택을 확인해 agent 도메인을 직접 검사했다.
2. Docker daemon 미응답 때문에 검사를 중단했다. 로컬 Docker 엔진 복구 뒤 같은 범위를 실행했다. 공유 Ollama를 중단하지 않았다.
3. MR2 권한 회귀가 PERMISSION_CHANGED 대신 NETWORK로 실패했다. 13.338초 호스트 지연이 기존 10초 단절 한도를 먼저 넘었다. 권한/퇴장 검사는 제어 Clock으로 고정하고 timeout 검사는 유지했다.
4. MR2 roster-fill은 공유 fixture 카드가 인구 상한 150을 소비해 실패했다. 생성한 fixture 카드만 AfterEach에서 retire하도록 수정했다. 영향받은 두 API 클래스를 함께 다시 실행해 28/28 통과했다. 운영 한도/데이터는 바꾸지 않았다.
5. MR3 최초 cohort 단위 테스트는 Java immutable list의 `contains(null)` 때문에 실패했다. null 검사를 수정하고 다시 검사했다. 마지막 18통과·1skip 결과에 반영됐다.
6. MR3 첫 전체 Node 검사는 855 중 1실패였다. `available`의 새 stairs 정리 가드 때문에 기존 source-contract 정규식이 불일치했다. 해당 계약 회귀를 갱신하고 전체를 다시 검사했다. 후속 신규 회귀까지 포함한 최종 860통과를 보존했다.
7. 첫 실제 runner 시작은 fixture 카드 외모 필드 누락으로 거부됐다. 초기 로컬 카드에 필요한 look을 설정했고 fixture 생성 코드에도 반영했다. 전체 runner와 경기 서버 자체는 대체하지 않았다. 당시 서버에 이미 등록된 옛 카드의 갱신 경고는 진단 로그에 있었으며, 이후 최종 fixture 소스로 재실행해야 한다.
8. 리뷰에서 입력 유실 후 정지, 일반 leave의 lease 우회, 인스턴스별 ws 경로 누락, busy 상태의 재조회 버튼 고정이 확인돼 수정·회귀를 추가했다. 이후 복구 조회의 중복 실행/지연 응답, 정리 예외, 만료 직후 자동 출발 경합도 검사했다.

독립 읽기 전용 리뷰는 수정한 경로에서 잔여 확정 결함 없음으로 보고했다. 전체 CI/브라우저/최종 실험의 대체가 아니다. gstack review-plan은 `Cannot find module '../scripts/resolvers/fix-check'` 설치 오류가 있었으므로 자동 리뷰 receipt 완료로 표시하지 않는다.

## 6. 실제 화면 관찰과 도구 중단

MR1 격리 Chrome 화면에서 일반 채팅 이름 호출로 다온을 선택하고, 사용자 발화 한 개/답변 한 개가 기존 HUD에 보이며, 이름을 다시 붙이지 않은 후속 발화가 같은 상대에게 전달되는 것을 관찰했다. 휴대폰 버튼도 남아 있었다. 선택 해제 화면 검사는 당시 사용자 중단으로 마치지 못했다. 회귀 테스트 결과와 화면 결과를 구분한다.

화면 이미지들은 당시 대화 도구 결과에만 표시됐고, 이 작업의 `.runtime`에서 PNG/JPG/WEBP/영상 파일을 찾지 못했다. 따라서 원격으로 전달 가능한 실제 화면 캡처는 없다. 스크린샷을 다시 만들거나 꾸미지 않았다. 위 서술은 세션 관찰 기록이며 재검증 가능한 이미지 증거의 대체가 아니다.

최후 Chrome 화면 검증은 로컬 `http://127.0.0.1:5179`를 여는 단계에서 끝났다. 도구의 정확한 메시지:

> Computer Use has been stopped for this turn because it could not determine the current browser URL on Windows with enough confidence to enforce policy. Stop your work and send a final message noting why Computer Use ended.

이후 화면 검증을 계속하지 않았고 완료 summary는 `중단된 로컬 화면 검증`이었다. **미완료 화면/시나리오:** 최종 주민 선택·0명 조회 후 재조회·세 명 초대·실제 경기 입력·결과/복귀 화면, 대화창 닫아도 ACTIVE 동행 유지의 최종 화면, 같은 SHA에서 선택→채팅→기억→활동 답변→동행→차량→집/물고기→63빌딩→원래 활동 복귀의 연속 시연 전부.

## 7. 세 주민 운영 관찰·집 실험·발표 자료

### 읽기 전용 운영 관찰은 일부 확보됨

`evidence/production/production-summary.md`와 시작/종료/보충 조회를 전달한다. 관찰창은 2026-11-13 19:30:11–19:40:11 UTC, 600초. 세 주민의 rule ActionRun 37건 중 DONE 35·FAILED 1·진행 중 STARTED 1, rule 결정 39건이었다. 모드는 **OFF**였다. AI 판단/자율 구매/모델 복구 성공 실측값이 아니다.

- 신일 `05335054-6ac0-4bea-8fe0-8c0b7ca38ab0`: 탐험 DONE 14, 배틀 FAILED 1.
- 세연 `25964b26-6f15-4dcd-8a58-181791b5e00e`: 탐험 DONE 9, 배틀 STARTED 1은 미완료.
- 진우 `c5e4aaf7-c7c6-4a7a-95e3-65be9bd6add7`: 탐험 DONE 12.

운영 체크아웃 SHA는 위 master SHA와 같았지만 실제 실행기/백엔드는 이미지 ID·마운트 파일 hash로 따로 기록했다. 이번 변경이 배포됐다는 뜻이 아니다. 운영에는 시험 발화·강제 행동·데이터를 넣지 않았고 모드/설정을 바꾸지 않았다. 새 관찰이 필요하면 새 유한한 기간·표본 계획을 먼저 적고 기존 OFF/SHADOW/ACTIVE를 구분한다. 제공한 `.readonly.sql`은 기존 관찰창을 읽는 쿼리이지 새 관찰을 실행한 결과가 아니다. 운영 접근 자격은 전달하지 않았다.

신일은 OFFICETEL, 세연은 HOME 보유와 목표 DONE이 확인됐고 기존 규칙 탐험/배틀 시도가 관찰됐다. 구매 순간부터 연속 관찰은 아니다. 진우의 PROPERTY는 FARM이므로 주택 마련 이후 표본에서 제외한다. 정책 제안만 정리하고 새 자율 생활 정책은 구현하지 않는다.

**최종 버전 집값 변경→재계획→실제 구매 격리 재검증은 미완료.** 기존 `docs/agents/ai-citizen-home-price-replan.md`, `agents/ai-citizen/`, `AgentAiCitizenActiveApiTest`와 관련 도구/실험 계약을 조사한 뒤 소유한 격리 DB에서 재현한다. 예전 문서 결과를 새 최종 버전 실험으로 바꾸어 쓰지 않는다.

### 발표 파일 보존

지정 파일 `C:/Users/SSAFY/Downloads/동글서울_발표장표_텍스트구성.html`은 인계 시 **없었다**. 이 PC의 사용자 폴더에도 SSAFY가 없었다. 원본을 가정해서 다른 파일에 덮어쓰거나 원본이라고 이름 바꾸지 않았다. 실제 경로를 사용자에게 요청해 둔 상태다.

발견한 다음 두 파일은 원본을 그대로 둔 **후보 복사본**으로 함께 전달한다. 지정 원본으로 확정된 것이 아니다.

- `presentation/candidates/dongle-seoul-presentation.html`: section 24개, 외부/로컬 참조 없음.
- `presentation/candidates/동글서울_최종_스타일.html`: section 22개, 이미지 data URI 50개 포함. `trailer.mp4` 참조 파일은 원래 Downloads에도 없어 미전달. Google Fonts는 외부 네트워크 의존이며 복사하지 않았다.

`presentation/inventory.json`에 원본 경로 부재, 후보별 크기·원본 SHA256·참조 누락을 기록했다. 후보 HTML은 Git LFS로 원본 바이트를 보존한다. clone 후 `git lfs pull`로 실물을 받고 inventory hash와 확인한다. 큰 원본을 일반 Git binary patch로 push할 때 로컬 검사기가 `engine.input_too_large: Input too large to scan safely (4214608 > 1048576 bytes)`로 fail-closed하여, 검사를 우회하지 않고 LFS로 바꿨다. 페이지 12·대본 수정과 브라우저 넘침/이동 검증은 아직 하지 않았다. 원본이 확정되면 별도 백업 뒤 해당 페이지만 수정하고 다른 페이지·전체 장수를 유지한다. 기존 `docs/presentation` 사용자 파일은 건드리지 않았다.

## 8. 노트북 준비와 재현 순서

Git·Git LFS(전달 호스트 3.7.1)와 GitLab 저장소 접근, Git Bash, Java 21, Node(로컬 검증 v24.18.0 / CI Node 22), npm, Linux 컨테이너를 실행할 Docker, Python 3(전달 파일 무결성 확인용)를 준비한다. 저장소 Gradle wrapper를 사용한다. 큰 asset들이 있는 일반 clone이며 `frontend npm ci`가 필요하다. 시험 시작 전 `AGENTS.md`, `.agents/skills/affected-tests/SKILL.md`, `agents/README.md`, 관련 계약을 읽는다. 새 migration은 필요 시 반드시 기존 생성 스크립트를 쓴다.

### A. 먼저 전달 파일만 확인 — 기능 시험 아님

```powershell
git status --short
git rev-parse HEAD
git lfs pull
python docs/handoff/agent-stairs-20261114/tools/check-artifacts.py
git fetch origin develop master
git log --oneline origin/develop..HEAD
```

사용자 변경이 있는 기존 checkout은 보존하고 별도 clone/worktree에서 이어간다. 원격 최종 HEAD와 인계 답변 SHA가 같은지 확인한다.

### B. 의존성과 선택된 검사

```powershell
cd frontend
npm ci
$env:TEST_BASE_SHA='3df47ec8f72b1476cbf58cd926b1042255024514'
npm run test:related
npm run build
cd ..
node --test agents/test/*.test.mjs
cd backend
.\gradlew.bat test --tests 'com.ssafy.seoulisland.stairs.*' --console=plain
cd ..
```

새 develop 변경을 가져오거나 후속 코드가 바뀌면 selector 기준과 영향 범위를 다시 확인한다. Windows의 `bash`가 WSL을 가리키면 Git Bash의 bash를 직접 사용한다. 이 데스크톱에서는 WSL Ubuntu VHD 경로 오류로 기본 bash가 실패했으며 Git Bash selector는 정상 동작했다. 임의로 전체 요구 범위를 줄이거나 실패를 통과할 때까지 반복하지 않는다.

### C. 실제 3 runner 격리 경기

환경변수 이름: `STAIRS_PLAYGROUND`, `STAIRS_QA_DIR`, `AGENT_BASE`, `AGENT_PASSWORD`, `AGENT_ONLY`, `AGENT_CARDS_DIR`, `AGENT_MAX`, `AGENT_SEA_FISHING_RESIDENTS`. 로컬 프런트는 `BACKEND_PORT`, `BACKEND_HOST`를 사용한다. 운영 `.env`는 복사하지 않는다.

터미널 1, 저장소 루트에서 다음과 같이 **새 비공개 실행 폴더**를 준비한다. 과거 `stop` 파일/ready 파일을 재사용하지 않는다. 기존 폴더는 삭제하지 않고 새 이름을 쓴다.

```powershell
$env:STAIRS_PLAYGROUND='1'
$env:STAIRS_QA_DIR=Join-Path (Get-Location) '.runtime/stairs-laptop-01'
New-Item -ItemType Directory -Path $env:STAIRS_QA_DIR
cd backend
.\gradlew.bat test --tests 'com.ssafy.seoulisland.stairs.StairsPlaygroundTest' --rerun-tasks --console=plain
```

fixture는 실제 signup/login으로 사용자 1명과 AI 3명을 만들고 localhost 18145의 격리 Postgres/S3Mock과 카드 폴더를 준비한다. 63빌딩 근처의 시작 위치·출근·필수 목표 선행 조건만 설정한다. 점수·좌석·게임 결과·경기 참가자는 직접 변경하지 않는다. `ready.json`은 개인 `.runtime` 안에만 두고 커밋/업로드하지 않는다. 서버 수명은 10분, test timeout은 15분이다.

터미널 2, 동일 저장소 루트:

```powershell
$env:STAIRS_QA_DIR=Join-Path (Get-Location) '.runtime/stairs-laptop-01'
$env:AGENT_BASE='http://127.0.0.1:18145'
$env:AGENT_ONLY='stairsfixture1,stairsfixture2,stairsfixture3'
$env:AGENT_CARDS_DIR=Join-Path $env:STAIRS_QA_DIR 'cards'
$env:AGENT_MAX='3'
$env:AGENT_SEA_FISHING_RESIDENTS='0'
# 테스트 소스의 일회용 fixture 로그인 값을 환경변수로 읽는다. 값을 출력/문서화하지 않는다.
$qaFixtureText=Get-Content backend/src/test/java/com/ssafy/seoulisland/stairs/StairsPlaygroundTest.java -Raw
$env:AGENT_PASSWORD=[regex]::Match($qaFixtureText,'"password","([^"]+)"').Groups[1].Value
node agents/runner.mjs
```

터미널 3에서는 같은 `STAIRS_QA_DIR`, 동일한 방식으로 `AGENT_PASSWORD`를 설정한 뒤 아래 보존 도구를 실행할 수 있다. 이 도구는 사용자 입력을 자동화하는 **격리 프로토콜 실험**이며 UI/전체 연속 시연은 아니다. 인계 때 경로와 환경변수 입력을 휴대 가능하게 정리했으며 **이 이동된 사본은 데스크톱에서 다시 실행하지 않았다**.

```powershell
node docs/handoff/agent-stairs-20261114/tools/stairs-protocol.mjs
```

최종 화면 검증에는 위 자동화 사용자 대신 Chrome에서 fixture 사용자로 로그인해 실제 UI를 조작한다. 동시에 같은 사용자 Island 소켓을 두 개 실행하지 않는다. 로컬 프런트는 `BACKEND_PORT=18145`, `BACKEND_HOST=127.0.0.1`을 지정해 `npm run dev -- --host 127.0.0.1 --port 5179 --strictPort`로 띄운다. UI 조작을 위해 점수·좌표·좌석을 임의 변경하거나 dev-console warp를 사용하지 않는다. 가까운 초기 위치는 격리 seed라고 명시한다.

시험 종료는 해당 비공개 실행 폴더에 `stop` 파일을 만들고 **자신의** runner/dev-server 터미널만 Ctrl+C한다. 운영 서비스, 공유 Ollama, 다른 사용자의 Docker 컨테이너/Gradle 프로세스는 중단하지 않는다.

### D. 대화·차량·집 연속 시연 준비

`AgentConversationPlaygroundTest`의 opt-in 환경변수 이름은 `CONVERSATION_PLAYGROUND`, `CONVERSATION_QA_DIR`, `CONVERSATION_QA_SECONDS`, `CONVERSATION_QA_HOME`, `CONVERSATION_QA_TRANSPORT`다. 로컬 18145를 쓰므로 계단 fixture와 동시에 띄우지 않는다. 카드·초기 집/물고기·차량·면허·친구관계는 격리 선행 데이터임을 기록한다. `activity` 파일의 runner 모드가 fixture 소켓을 닫아 실제 runner에 인계하는 경로를 읽고 사용한다.

이 기존 fixture는 AI가 두 명이다. 최종 3주민 게임까지의 **같은 환경 연속 시연을 바로 충족하지 않는다**. 노트북에서 실험 선행 조건을 명시하고 기존 실제 실행기/최종 게임을 유지한 통합 fixture 또는 정상 합류 동선을 준비해야 한다. 선행 조건을 생략한 별도 실험 여러 개를 연속 성공으로 합산하지 않는다.

대화의 실제 Qwen 경로에는 접근 가능한 로컬 Ollama와 `qwen3:8b`가 필요하다. 이미 공유 Ollama가 있으면 임의로 중단/재설정하지 않는다. 모델 cold/warm·처리시간·브라우저 왕복을 분리해 기록하고 모델 내부 추론 원문은 수집하지 않는다.

## 9. 노트북에서 이어갈 작업

1. 전달 SHA/필수 파일·기존 MR 상태를 확인하고 최신 develop과 차이를 읽는다. 인계 자체 검증과 기능 시험을 구분한다.
2. 최종 코드에서 선택기 검사·실제 3 runner 경기·봇 구분·허용 입력·서버 보상·중복 참가/보상·만료/취소/재접속/정리 실패를 검증한다. 관련 실패를 남긴 채 MR 완료 처리하지 않는다.
3. 최종 코드 버전과 환경을 고정해 전체 연속 시연·위험 경로를 실행한다. 한 AI와 6–9단계, 게임의 추가 두 AI 모집을 구분한다. 한 AI 동행을 근거 없이 3명 동행으로 확장하지 않는다.
4. MR3를 중복 없이 만들고 필수 CI 대상 SHA와 실제 검사 SHA를 맞춘다. 성공 후 규칙의 helper로 develop 병합한다. 후속 결함은 원인별 MR로 수정하고 새 최종 SHA에서 영향받는 시연을 다시 확인한다.
5. 신일·세연·진우 운영 관찰 자료의 기존 10분/OFF 한계를 유지하며 부족한 표본·모델/복구/원장 항목을 읽기 전용으로 보완한다. 꺼진 기능은 켜지 않고 미관찰로 남긴다.
6. 집값 변동→목표/계획 변경→실제 구매·원장을 현재 코드의 격리 실험으로 확인한다. 설정한 자금·가격을 게임에서 번 성과로 합치지 않는다.
7. 주택 마련 이후 실제 다음 행동/목표와 정책 제안을 분리한다. FARM만 가진 진우를 주택 완료 표본으로 세지 않는다. 새 정책은 구현하지 않는다.
8. 지정 발표 원본과 누락 trailer를 확보/확정한다. 주장별 코드·실험·로그·화면 근거표를 만든 뒤 12페이지와 대본만 반영하고 전체 장수/다른 페이지를 유지해 브라우저 표시·넘침·이동을 확인한다. 미관찰 수치를 채우지 않는다.

**제외 유지:** 축구, 새 자율 생활/집 구매 정책 구현, 자유 문장 생성 전환, 운영 배포, ACTIVE 전환, 운영 설정 변경, 운영에 시험 대화·강제 행동·시험 데이터 주입.

## 10. 전달 자료와 미전달 항목

`evidence/`에는 선별한 실제 경기 JSON·runner 사건·ActionRun·원장, 최종 관련 검사 요약, 읽기 전용 운영 관찰/쿼리가 있다. `presentation/`에는 두 후보 복사본과 참조 inventory가 있다. `artifact-manifest.json`과 `tools/check-artifacts.py`는 내용/존재 검사용이다.

**원격에 보존하지 못한 것:** 지정된 발표 원본(파일 부재), `trailer.mp4`(파일 부재), 당시 CUA 인라인 화면 이미지(디스크 사본 부재), 개발 중 실제 경기의 불변 전체 코드 snapshot(당시 미커밋). 이 한계를 최종 검증 완료로 바꾸어 쓰지 않는다.

**의도적으로 전달하지 않은 것:** raw ready.json·쿠키·auth/session 로그·전체 XML system-out·thread dump·운영 `.env`·SSH 키/인증정보·node_modules·Gradle/Docker 캐시·빌드 산출물. 시험 데이터는 제공한 opt-in fixture로 새로 만든다. 다른 사용자 미커밋 변경도 포함하지 않았다.

선별·복사와 원격 새 clone 확인은 기능 시험을 재실행한 것이 아니다. 인계 완료 후 데스크톱의 추가 코드 수정·develop 병합은 중단한다.
