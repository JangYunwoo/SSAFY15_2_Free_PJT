# 사용자 수동 검증 안내: 대화·행동·63빌딩 공동 경기

이 문서는 사용자가 나중에 수행할 화면 검증 절차다. 브라우저 조작·게임 플레이 및 아래 opt-in 수동 fixture 실행은 하지 않았다. 별도 자동 API 검사에서 기동한 격리 Spring 서버와 결과는 report.md에 기록한다. 아래 기대 결과는 합격 기준이며, 이번 화면 검증의 관측 결과가 아니다.

## 1. 대상 버전과 증거 범위

| 항목 | 값 |
|---|---|
| 계단 구현 최종 source SHA | `60760152df3eae93638bdaa55e6fa416fea8b341` |
| develop 병합 SHA | `3873760739a564a357959a9cc60f37b0ddf4a33a` |
| 구현 MR | [!2189](https://lab.ssafy.com/s15-final/S15P31B206/-/merge_requests/2189), merged |
| 구현 CI | [296720](https://lab.ssafy.com/s15-final/S15P31B206/-/pipelines/296720), success |
| 본 문서 | 후속 문서 브랜치 `docs/agent-demo-evidence-20261114`의 문서. 실제 문서 SHA는 checkout의 `git rev-parse HEAD` 및 문서 MR에서 확인 |

source SHA, develop 병합 SHA, 후속 문서 SHA를 서로 같은 값으로 보고하지 않는다. 새 checkout에서 실제 시험할 때는 그 checkout의 HEAD와 작업 파일 변경 여부도 기록한다. CI 성공은 사용자의 실제 화면·연속 시연 완료를 뜻하지 않는다.

`docs/handoff/agent-stairs-20261114/HANDOFF.md`와 그 안의 원장은 이전 인계 시점 자료다. 인계 manifest는 최초 전달본 `f53c34f914127809571d9c6bcc4b81acff8ef71b` 시점의 파일 집합과 내용 확인용이다. 이후 source·문서가 바뀌었으므로 현재 checkout에서 이전 manifest와 달라지는 파일이 있다. 이전 `check-artifacts.py` 결과를 최종 구현의 합격·실패 판정으로 사용하지 않는다. 과거 경기 JSON은 과거 실행의 증거로 유지하고, 이번 새 실행의 증거와 섞지 않는다.

운영 관찰 자료는 과거 읽기 전용 관찰창의 기록이다. 운영 DB·설정·AI 모드·원격 서비스를 아래 시험에 사용하지 않는다. 격리 fixture의 미리 지급한 집·차·물고기, 강제 출근, 필수 목표 완료 처리와 story 일시 정지는 시험 선행 조건이며 실제 구매·낚시·목표 달성 실적으로 기록하지 않는다.

## 2. 준비와 터미널 규칙

Java 21, Node 22 이상, npm, Git/Git LFS, Linux 컨테이너를 실행하는 Docker가 필요하다. 구현 검증에 사용한 Node는 24 계열이다. 저장소의 Gradle wrapper를 사용한다. 대화 모델 시험에는 로컬 `http://127.0.0.1:11434`의 Ollama와 `qwen3:8b`가 필요하다. 이미 실행 중인 공유 Ollama를 중단하거나 재설정하지 않는다.

아래 예시의 `$repo`만 자신의 checkout 경로에 맞춘다. 터미널마다 변수를 다시 설정한다. 실행 폴더는 매번 새로 만들고, 다른 터미널에는 생성된 **동일한 절대 경로**를 복사한다. 과거 `stop`·`ready.json`·카드 폴더를 재사용하지 않는다.

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath $repo
git status --short
git rev-parse HEAD
git lfs pull
Set-Location -LiteralPath (Join-Path $repo 'frontend')
npm ci
Set-Location -LiteralPath $repo
```

새 clone이 필요하면 병합된 `develop`을 받는다. 삭제될 수 있는 이전 feature 브랜치만 지정해 clone하지 않는다. 기존 single-branch clone에서 기준 ref가 필요하면 다음처럼 목적 ref까지 지정한다.

```powershell
git fetch origin refs/heads/develop:refs/remotes/origin/develop refs/heads/master:refs/remotes/origin/master
```

시험은 대화 fixture와 계단 fixture를 **각각** 실행한다. 둘 다 18145 포트를 쓰므로 동시에 실행할 수 없다. 이 문서는 존재하지 않는 통합 fixture를 가정하지 않는다. 동일 환경에서 대화부터 세 AI 공동 경기까지 끊김 없이 이어지는 시연은 별도 준비와 검증이 필요하다.

## 3. 대화·기억·실외 동행·차량·집 검증 환경

### 터미널 1: 격리 backend

저장소 루트에서 실행한다. 아래 두 선택 플래그는 집·물고기 및 차량·면허·친구 관계를 일회용 DB에 준비한다. 미리 준비된 자산임을 시험 기록에 남긴다.

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath $repo
$env:CONVERSATION_PLAYGROUND = '1'
$env:CONVERSATION_QA_DIR = Join-Path $repo ('.runtime/conversation-manual-' + (Get-Date -Format yyyyMMddHHmmss))
$env:CONVERSATION_QA_SECONDS = '1800'
$env:CONVERSATION_QA_HOME = '1'
$env:CONVERSATION_QA_TRANSPORT = '1'
$env:APP_CORS_ORIGINS = 'http://127.0.0.1:5179,http://localhost:5179'
New-Item -ItemType Directory -Path $env:CONVERSATION_QA_DIR | Out-Null
$env:CONVERSATION_QA_DIR
Set-Location -LiteralPath (Join-Path $repo 'backend')
.\gradlew.bat test --tests 'com.ssafy.seoulisland.agent.AgentConversationPlaygroundTest' --rerun-tasks --console=plain
```

위 출력의 실행 폴더 경로를 다음 터미널에서 쓴다. `--rerun-tasks`를 빼면 Gradle이 이전 시험 결과를 재사용하여 서버를 열지 않을 수 있다. `ready.json` 생성 후 서버 수명은 위 설정에서 30분이다. 기본은 15분이며 `CONVERSATION_QA_SECONDS` 범위는 60~1,800초다.

fixture는 사용자 `convfixtureuser`, 두 번째 사용자 `convfixtureuser2`, AI `convfixturea`·`convfixtureb` 두 명을 만든다. AI 표시 이름은 다온·누리다. 실제 ID와 사용자 로그인 정보는 로컬 `ready.json`에서 확인한다. 이 파일에는 격리 계정 비밀번호가 있으므로 업로드·커밋하거나 통째로 보고서에 붙이지 않는다.

### 터미널 2: 실제 생활 runner에 인계

`$qaDir`에 터미널 1의 실제 경로를 넣는다. `ready.json`이 생긴 뒤 실행한다. 처음 fixture 자체가 만든 AI 접속·활동 보고와 실제 runner의 행동을 구분해야 한다.

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath $repo
$qaDir = '여기에 터미널 1의 CONVERSATION_QA_DIR 절대 경로'
if (-not (Test-Path -LiteralPath (Join-Path $qaDir 'ready.json'))) { throw 'fixture 준비 완료를 먼저 확인하세요.' }
$qaReady = Get-Content -LiteralPath (Join-Path $qaDir 'ready.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$env:AGENT_BASE = 'http://127.0.0.1:18145'
$env:AGENT_ONLY = 'convfixturea,convfixtureb'
$env:AGENT_CARDS_DIR = Join-Path $qaDir 'cards'
$env:AGENT_MAX = '2'
$env:AGENT_SEA_FISHING_RESIDENTS = '0'
$env:AGENT_PASSWORD = $qaReady.password
if (-not $env:AGENT_PASSWORD) { throw '로컬 fixture 로그인 정보를 확인하세요.' }
Set-Content -LiteralPath (Join-Path $qaDir 'activity') -Value 'runner' -Encoding ascii -NoNewline
Start-Sleep -Seconds 1
node agents/runner.mjs
```

`activity`는 BOM 없는 ASCII의 `runner`다. fixture가 기존 AI 소켓을 닫고 시험용 lease를 반납한 뒤 실제 runner가 접속한다. marker를 쓰지 않은 상태에서 runner를 동시에 실행하면 접속·lease 소유권이 충돌할 수 있다. 이후 marker를 `fishing` 등으로 바꾸어 fixture의 가상 활동 보고를 다시 켜지 않는다.

### 터미널 3: frontend

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath (Join-Path $repo 'frontend')
$env:BACKEND_HOST = '127.0.0.1'
$env:BACKEND_PORT = '18145'
npm run dev -- --host 127.0.0.1 --port 5179 --strictPort
```

브라우저에서 `http://127.0.0.1:5179`를 열고 로컬 `ready.json`의 사용자 계정으로 로그인한다. 비밀번호 값은 이 문서에 싣지 않는다. 두 번째 사용자 시험은 별도 브라우저 프로필을 사용한다. 같은 사용자로 Island 소켓을 중복 연결하지 않는다.

### 정상 흐름과 합격 기준

1. 가까운 AI를 더블클릭하거나 일반 채팅 맨 앞에서 이름을 불러 선택한다. 별도 AI 전용 대화창 없이 기존 채팅에서 현재 상대·공개 범위를 확인한다. 선택 후에는 매번 이름을 다시 붙이지 않아도 같은 상대에게 전달되어야 한다. 선택 해제 후 일반 채팅도 확인한다.
2. 이름·호칭·취향을 알려주고 조회·정정·삭제한다. 예: `내 이름은 다영이야`, `다영이라고 불러줘`, `나는 낚시가 좋아`, `아니 난 낚시 말고 축구가 좋아`, `내 취향 기억해?`, `내 기억 전부 지워 주세요`. 다른 AI·다른 사용자에게 기억이 섞이지 않아야 한다. `내 기억 삭제하지 마`를 삭제 요청이나 행동 취소로 처리하면 실패다.
3. `지금 뭐 해?`로 현재 활동을 묻는다. 실제 runner의 이동·현재 행동과 최근 관측 답변을 비교한다. 최근 정보가 없으면 확인 불가여야 한다. fixture의 과거 가상 heartbeat를 실제 낚시 수행으로 해석하지 않는다.
4. 현재 활동을 기록한 뒤 가까이서 `따라와`를 요청한다. 제안과 실제 수락을 구분한다. ACTIVE 이후 일반 키보드 이동으로 AI가 정상 경로를 따라오는지 확인한다. 순간이동이나 두 이동 루프의 동시 실행으로 판정하지 않도록 이전 행동 ID·중단 시각·동행 시작 시각을 함께 남긴다.
5. ACTIVE 실외 동행에서 채팅창을 닫거나 상대 선택을 해제한다. **이미 수락된 follow·차량·집 행동은 계속되어야 한다.** 다시 대화를 열어 기존 동행 상태를 확인하고 명시적 취소를 누른다. 취소 대기와 실제 STOP 확인을 구분하며, 정리 뒤 원래 활동 또는 정상 후속 활동으로 돌아가는지 관찰한다. 대화 상대 선택으로 잠시 멈춘 `conversation` 모드는 창 닫기·해제로 해제되는 별도 경우다.
6. 차량은 다온과 시험한다. fixture 친구 관계·면허·차량이 준비된 상태에서 `내 차 타` 또는 `태워줄게`는 사용자 운전, `나 좀 태워줘` 또는 `태워줄래?`는 AI 운전으로 구분되어야 한다. 기존 V/E/Y/N 절차를 사용한다. AI 운전은 목적지 확인과 실제 사용자 탑승 전에 출발하면 안 된다. 채팅창 닫기, 정상 하차, 명시적 취소 후 좌석·이동 정리를 확인한다.
7. 집은 사용자에게 미리 준비된 집을 사용한다. 게임의 정상 건물·문·입장 동선을 따라가고, 주인·대상이 모호하면 확인을 거친다. AI가 허가된 집에 정상 입장하고 실내에서 따라오는지 확인한다. 사용자가 밖으로 나간 뒤 AI의 정상 퇴장·world 복귀·후속 활동을 확인한다. 준비된 물고기 질문은 현재 OWNED 상태만 근거로 삼아야 한다.

비중단 판매·구매·수확·기존 약속·열차 절차 중에는 초대가 즉시 수락되지 않을 수 있다. 거절·대기 안내를 기록하고 해당 작업을 강제로 종료하거나 DB를 바꾸지 않는다. 문 앞 경로 실패를 개발자 콘솔 warp로 우회하지 않는다. 물고기 판매·이동 같은 시험은 정상 UI로 실제 수행했을 때만 그 후 답변을 판정한다.

## 4. 63빌딩: 실제 세 AI와 2:2 경기

대화 fixture를 종료하고 18145 포트 해제를 확인한 뒤 새 실행 폴더로 시작한다. 대화 fixture는 AI가 두 명이므로 세 AI를 요구하는 이 시험을 그대로 수행할 수 없다. 별도 두 시험의 성공을 같은 환경 연속 시연 성공으로 합산하지 않는다.

### 터미널 1: 계단 fixture

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath $repo
$env:STAIRS_PLAYGROUND = '1'
$env:STAIRS_QA_DIR = Join-Path $repo ('.runtime/stairs-manual-' + (Get-Date -Format yyyyMMddHHmmss))
$env:APP_CORS_ORIGINS = 'http://127.0.0.1:5179,http://localhost:5179'
New-Item -ItemType Directory -Path $env:STAIRS_QA_DIR | Out-Null
$env:STAIRS_QA_DIR
Set-Location -LiteralPath (Join-Path $repo 'backend')
.\gradlew.bat test --tests 'com.ssafy.seoulisland.stairs.StairsPlaygroundTest' --rerun-tasks --console=plain
```

`APP_CORS_ORIGINS`는 `application.yml`의 `app.cors.allowed-origins`에 바인딩된다. 기본 허용 포트는 5173이다. 이 설정 없이 안내의 5179로 접속하면 Island·게임 WebSocket Origin 검사가 막힐 수 있다. frontend의 `BACKEND_PORT`만 바꿔서는 해결되지 않는다.

현재 `StairsPlaygroundTest`는 `app.agents.conversation.interactions-enabled=true`와 `app.agents.stairs-cohort-enabled=true`를 모두 명시한다. 별도 계단 플래그는 기본 false이며 기존 대화 플래그만 켜서는 새 초대가 열리지 않는다. 이 opt-in test 실행에는 추가 rollout 플래그를 넣을 필요가 없다. 운영 설정은 변경하지 않는다.

fixture는 사용자 `stairsfixture0`과 AI `stairsfixture1`·`stairsfixture2`·`stairsfixture3`을 만든다. AI의 63빌딩 근처 시작 위치·강제 출근·필수 목표 완료 처리·story 일시 정지는 격리 선행 조건이다. 실제 게임 참가·입력·점수·보상은 기존 실행 경로를 사용한다. `ready.json`은 `ids`와 `port`만 포함하며 비밀번호·로그인 이름 필드는 없다. 생성 후 서버 수명은 10분이고 시험 timeout은 15분이다.

### 터미널 2: 세 AI runner

```powershell
$repo = 'C:\S15P31B206-ai-finish'
Set-Location -LiteralPath $repo
$qaDir = '여기에 터미널 1의 STAIRS_QA_DIR 절대 경로'
if (-not (Test-Path -LiteralPath (Join-Path $qaDir 'ready.json'))) { throw 'fixture 준비 완료를 먼저 확인하세요.' }
$env:AGENT_BASE = 'http://127.0.0.1:18145'
$env:AGENT_ONLY = 'stairsfixture1,stairsfixture2,stairsfixture3'
$env:AGENT_CARDS_DIR = Join-Path $qaDir 'cards'
$env:AGENT_MAX = '3'
$env:AGENT_SEA_FISHING_RESIDENTS = '0'
$fixtureSource = Get-Content -LiteralPath (Join-Path $repo 'backend/src/test/java/com/ssafy/seoulisland/stairs/StairsPlaygroundTest.java') -Raw -Encoding UTF8
$env:AGENT_PASSWORD = [regex]::Match($fixtureSource, '"password","([^"]+)"').Groups[1].Value
if (-not $env:AGENT_PASSWORD) { throw 'fixture 소스의 로그인 값을 확인하세요.' }
node agents/runner.mjs
```

비밀번호는 자신의 로컬 fixture 소스에서 확인하여 브라우저 로그인에 사용한다. 값 자체를 보고서·명령 출력에 붙이지 않는다. 계단 시험에는 대화 fixture의 `activity` marker가 필요 없다.

터미널 3은 앞 절과 동일하게 **frontend 디렉터리**에서 backend18145·frontend5179로 실행한다. 브라우저는 `stairsfixture0`으로 로그인한다. `tools/stairs-protocol.mjs`는 자동화 사용자의 별도 프로토콜 실험이므로 수동 화면 시험과 동시에 실행하지 않는다.

### 정상 경기와 합격 기준

1. 정상 이동으로 63빌딩 입구에 도착한다. 사용자는 서버 b63 중심 20m 이내, AI는 사용자와 12m 이내의 world 연결이어야 한다. 초기 seed 위치와 현재 위치를 구분한다. AI가 실제 활동으로 멀어졌다면 정상 합류가 필요한 상황으로 기록한다.
2. 계단 이어달리기의 **빈 2:2 방**을 만든다. 사용자 혼자 있고 방 소켓이 연결된 상태에서 `가까운 AI 주민 찾기`를 누른다. 실제 세 AI를 선택하여 초대한다. 빠른 참가나 3:3 방을 이 경로와 혼동하지 않는다.
3. 진행 중 동행이 있으면 먼저 명시적으로 종료하고 정리 확인을 기다린다. 채팅창 닫기만으로 동행을 취소했다고 간주하지 않는다.
4. 세 AI의 실제 runner 소켓이 연결되기 전에는 출발하지 않아야 한다. 네 참가자가 연결된 뒤 수동 또는 자동 출발한다. 모집은 45초 안에 완료되어야 한다. 빈자리 봇을 실제 초대 성공으로 세지 않는다.
5. 화면 안내의 Space 오르기·F 방향 전환을 직접 사용한다. 자신의 구간·바통·상대 팀 진행·종료 결과를 확인한다. 반복 매크로나 점수·좌표·좌석 직접 수정은 사용하지 않는다.
6. 결과에서 동일 roomId와 AI UUID 세 개를 대조한다. 각 AI는 `agent=true`, `bot=false`, `acceptedSteps>0`이어야 실제 입력 참가 증거가 된다. 화면에 이름만 보인 것으로 판정하지 않는다. 보상은 서버 결과와 새 실행의 ledger 기록을 대조한다. 일일 보상 한도가 반영될 수 있으므로 정해진 보상 숫자를 화면 성공의 유일 기준으로 쓰지 않는다.
7. 종료 후 runner의 `stairs-return`에서 `cleared=true`, room 탈퇴, world 복귀 및 후속 생활 시작을 확인한다. `positions.json`, `runs.json`, `ledger.json`은 이번 실행의 보조 자료다. 이전 인계 파일을 이번 결과로 복사하지 않는다. 원래 중단했던 작업의 실제 재개 여부와 단순히 다른 후속 작업을 시작한 사실도 구분한다.

## 5. 취소·지연·경합 확인

각 실패 경로는 새 세션·방에서 한 가지씩 시험한다. 다른 사용자 또는 운영 자원에는 시험하지 않는다. 아래 동작 후 화면·runner·서버 관측이 일치하는지 기록한다.

| 상황 | 확인할 결과 |
|---|---|
| 대화 응답 대기 중 상대 변경·선택 해제 | 이전 응답이 새 상대에게 표시되거나 기존 일반 채팅으로 재발행되지 않음 |
| 모델 지연·오류 | 오류/재시도 안내와 실제 AI 답변 구분. 기존 ACTIVE 행동을 모델 timeout만으로 취소하지 않음 |
| 대화 선택으로 잠시 정지한 상태에서 닫기 | 해당 conversation 정지만 정리. STOP 미확인이면 완료로 표시하지 않음 |
| ACTIVE follow·차량·집 행동에서 닫기 | 행동 유지. 명시적 취소 이후 좌석·실내 presence·이동 정리를 확인 |
| 요청 직후 이동·공간 변경·재접속 | 무효화된 미수락 요청이 뒤늦게 새 세션의 행동으로 시작하지 않음 |
| 취소 직후 새 요청·대상 전환 | 이전 요청의 늦은 STOP/응답이 새 요청을 해제하지 않음 |
| 계단 주민 조회 0~2명 또는 조회 오류 | 안내 표시 후 찾기 버튼 재사용 가능. 클릭 불가 상태에 고정되지 않음 |
| 세 AI 중 일부가 오지 않음 | 모집 중 출발 차단. 만료 후 방·주민 정리가 가능하고 일반 생활이 재개됨 |
| 계단 대기실에서 사용자 퇴장 | 이전 초대가 새 방으로 옮겨 실행되지 않으며 참가한 AI 정리 확인 |
| 같은 방 초대를 빠르게 다시 누름 | 같은 초대가 중복 참가·중복 보상으로 이어지지 않음 |
| 일반 사용자·초대되지 않은 AI의 참가 요청 거부 | 기존 예약을 파괴하지 않음. 공격성 요청 재현은 별도 소유 테스트 계정·격리 환경에서만 수행 |
| 자기 브라우저의 짧은 네트워크 단절 | 재접속 또는 명확한 실패. 인정 입력·보상 중복 없음 |
| 자기 runner 종료·재시작 | 과거 ACTIVE 명령을 무조건 되살리지 않음. 남은 방·입장 정리 확인 뒤 생활 시작 |
| 정리 실패 안내 | `cleanup_required`를 성공으로 기록하지 않음. 임의 이동/DB 수정 대신 상태·시간·로그를 남김 |

브라우저 DevTools의 Network/Console은 읽기 전용 관찰에 사용할 수 있다. 쿠키·토큰·전체 인증 헤더·비밀번호를 포함한 HAR나 로그는 공유하지 않는다. 지연은 사용자 전송→화면 응답 시간과 `model-metrics.jsonl`의 모델 시간·cold/warm 상태를 따로 기록한다. 적은 표본으로 장기 성능이나 P95 달성을 일반화하지 않는다.

## 6. 종료와 문제 보고

fixture 실행 폴더를 설정했던 별도 터미널에서 아래처럼 정상 종료 marker를 만든다. 대화·계단 각각 자신이 사용한 경로에만 적용한다.

```powershell
$qaDir = '종료할 자기 fixture의 절대 경로'
Set-Content -LiteralPath (Join-Path $qaDir 'stop') -Value 'done' -Encoding ascii -NoNewline
```

테스트 종료·18145 포트 해제를 확인한다. 자신이 실행한 runner와 frontend 터미널만 Ctrl+C로 종료한다. 운영 서비스, 공유 Ollama, 다른 사용자의 Docker 컨테이너·Gradle·Node 프로세스를 일괄 중단하지 않는다. 실행 폴더는 필요한 증거를 선별한 뒤 로컬 보관한다. 폴더 전체나 `ready.json`을 업로드하지 않는다.

문제 한 건당 아래 양식으로 남긴다. 관측하지 않은 항목은 `미확인`으로 쓴다.

```text
제목:
시험 일시 / 시간대:
실제 checkout HEAD / 작업 파일 변경 여부:
구현 source SHA / develop 병합 SHA / 문서 SHA:
fixture 종류: conversation(2 AI) 또는 stairs(3 AI)
브라우저 / OS / Node / Java:
사전 조건: HOME·TRANSPORT·활동 인계 여부, 이전 ACTIVE 행동 유무
재현 순서:
기대 결과:
실제 결과:
sessionId / planId / roomId / 해당 AI UUID / ActionRun 식별자(확인한 것만):
전송·수락·취소·정리·복귀 시각:
중복 입력·보상 여부 / world·좌석·실내 presence 정리 여부:
새 실행의 화면 캡처·선별 로그 경로:
후속 정상 활동 확인 여부:
```

화면 검증은 사용자가 직접 수행한 범위만 완료로 표시한다. 세 AI 계단 경기와 두 AI 대화·차량·집 시험을 별개로 적고, 같은 환경 연속 시연은 실제 수행 전까지 미검증으로 유지한다. 발표 원본·다른 페이지 편집과 운영 배포·모드 변경은 이 문서 범위에 포함하지 않는다.
