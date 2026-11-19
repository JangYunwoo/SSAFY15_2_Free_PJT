# AI 에이전트 실행기

설계: [docs/designs/ai-agent-users.md](../docs/designs/ai-agent-users.md)

발표용 준비 대화: [9개 질문 분류·이름 호출·친구 대화·빈도·설정·롤백](../docs/agents/template-dialogue-demo.md).

공통 호출·집중 대화: [연결 설정·의도 계약·검증 범위](../docs/agents/common-conversation.md). 캐릭터 더블클릭/이름 호출로 여는 공개 대화다. 같은 공간에서는 거리와 관계없이 호출하며, 기존 실행기가 안전한 작업 경계에서 사용자에게 접근하고 끝인사까지 대기한다. 실외 동행·차량 동승·권한 있는 집 방문도 기본 OFF인 `app.agents.conversation.interactions-enabled`를 명시적으로 켜야 실행한다. 운영 활성화에는 `APP_AGENTS_CONVERSATION_INTERACTIONS_ENABLED=true`를 설정한다. 차량·집 정리를 확인하지 못하면 생활 복귀를 보류한다. 물고기 답변은 AI UUID의 현재 OWNED 원장을 쓰며 공동 게임·새 구매는 연결하지 않는다.

화면 없는 브라우저다. `cards/` 의 카드(에이전트 설정표)마다 보통 유저처럼 로그인해서 섬에 들어간다.

`config.json`의 `continuousActivityLogins`는 자동 자리 비움(💤)·개인 귀가를 생략할 로그인 ID 목록이다. 현재 운영 신일·세연·진우 계정만 지정하며, 이름이 같은 다른 시민에게는 적용하지 않는다. 개별 출근 고정과 함께 사용하며 Qwen/AI 모드와 무관하다. 관리자 수동 퇴근·중지, lease 인계, 서버 종료는 그대로 적용한다. 이미 자리 비움 중이면 다음 실행기 tick에서 해제한다. 설정 반영에는 정상 배포 또는 실행기 재시작이 필요하며, 이 설정만으로 서버의 교대 정책을 바꾸지는 않는다. 경로 이동·게임 매칭 등 정상적인 행동 대기는 유지한다.
지금 하는 일 (끊기면 다시 붙는다):
- **걷기** (`walk.mjs`): 유저처럼 늘 Shift 달리기로 명소 앞 · 물가 · 시장을 오간다 (코앞 3m 만 걷기). 가끔 자리 비움 💤
- **농사** (`farm.mjs`): 잠원 선착장에서 수상택시로 농장섬에 가서 텃밭 분양(500냥) → 씨 심기 → 물 → 다 자라면 수확 → 농장 가게에 팔기. 작물은 모험심 · 지갑에 따라 상추 · 토마토 · 딸기. 농장 빌딩 안(`shop:farmtower:<층>`, 층 좌표)에 실제로 들어가 엘리베이터 · 흙길로 내 텃밭 칸 앞까지 가서 앉아 일한다 (같은 층 사람 화면에 보임). 층마다 수용 인원, 거두기는 칸마다 고정 Idempotency-Key, 이미 거둔 칸(409)은 넘어가고, 할 일이 없으면 잠깐 둘러보고 나온다. 다 자란 작물 · 농사 성향이면 더 자주 간다
- **상점 안 쇼핑** (`shopping.mjs`): 살 가구가 있으면 논현 가구점 문 앞까지 가서 가게 안(`shop:furniture`, 방 좌표)으로 들어가 진열대를 둘러보고 계산대에서 기존 구매 API로 산 뒤 집에 놓는다. 가게마다 수용 인원 · 체류 시간이 다르고, 닫힘 · 꽉 참 · 구매 실패는 갈수록 긴 쉼 뒤에만 다시 고른다. 같은 가게에 들어온 사람 화면에 쇼핑하는 모습이 보인다
- **카지노 · 강원 낚시 순환** (`casino.mjs`): 잠원 선착장 → 수상택시 → 강원아일랜드 → 카지노 문까지 걸어 들어가 슬롯머신 앞(방 좌표)에서 칩 · 슬롯. 적극적(often) · GAMBLER 만 돈이 떨어지면 섬에 남아 판매 카트 앞 바닷가에서 낚시 → 카트에서 판매 → 복귀 목표(생활비 + 슬롯 2번 + 이동비)를 모으면 카지노로 돌아가 다시. 최소 생활 자금 · 일일 손실 한도 · 재방문 대기 · 순환 낚시 횟수는 `config.json` `casino`. 빈손 2번 · 횟수 한도면 포기하고 본섬으로, 상태는 체크포인트로 재시작 뒤 이어서
- **내 집** (`home.mjs`): 집 목표가 있고 돈(1만 냥 + 생활비)이 모이면 지을 자리(`data/homespots.json`, 다시 굽기 `node agents/tools/bake-homespots.mjs`) 앞까지 걸어가서 배치형 단독주택을 사서 세운다 → 섬 지도에 "OO의 집" 으로 보인다. 그 뒤 가끔 내 집 문 앞까지 가서 들어가(`space:<id>`) 쉬고 가구를 사서 놓는다. 서버 원장(내 집 · 집 주인 이름)이 맞을 때만 들어가고, 산 뒤 못 세운 집 · 집 안에서 꺼진 기록은 재시작 뒤 원장을 읽어 이어서 처리한다
- **미니게임** (`minigame.mjs`): 코인노래방 · 인형뽑기 · K-팝 포즈 · 무한의 계단 · 지휘자 · 로봇 공장 · 퍼레이드 · 자물쇠 중 가까운 곳에 가서 한 판. 점수는 서버 상한의 일부(성향 minigame)로 내고 냥은 서버가 정한다 (하루 한도에 걸리면 6시간 쉼)
- **차 · 지하철** (`transport.mjs`): 면허와 소유 차량이 있으면 먼 길에 구매 차량을 타고, 역이 양쪽에 가까우면 2호선을 탄다. 노란 연습차는 면허시험에서만 탄다 (역 자리 `data/tramstops.json`, 다시 굽기 `node agents/tools/bake-tramstops.mjs`).
- **면허·자동차 매장** (`license-run.mjs`, `showroom.mjs`): 캐릭터별 운전 능력으로 실제 코스를 응시하고 실패 후 성장·재응시한다. 합격 후 매장에 방문해 실제 차량을 구매·선택하며, 낚시 전에는 하차한다. 서버 판정·동시 관측·복구 규칙은 [면허·차량·낚시 문서](../docs/agents/driving-and-vehicles.md)를 따른다.
- **친구**: 운영자(`config.json` operators)는 바로, 다른 사람은 성격만큼 뜸 들여 수락
- **돈 벌기** (`life.mjs`): 한강 물가에서 낚시 → 모이면 노량진 수산시장에 들어가 팔기. 할 일과 이유를 로그에 남김
- **감정표현 · 약속** (`social.mjs` · `plans.mjs` · `together.mjs`): 스스로 하는 표현은 45~75분에 한 번 의미 있는 일에만, 반응은 가까이서 본 것에만 (반응의 반응 없음 · 최근 5개 반복 금지 · 실패 뒤 춤 금지). 같이 놀기는 서버 약속으로 남긴다. 제안받은 에이전트가 각자 성격·상황·LLM으로 수락/거절하고, 말과 실제 상태를 같은 약속 id로 잇는다. 겹침 · 안 옴 · 이동 실패 뒤 사과와 1회 재계획을 처리하고, 낚시 자리는 서버에 예약해 겹쳐 서지 않는다 ([docs/designs/agent-social-plans.md](../docs/designs/agent-social-plans.md))
- **정체성 · 언어** (`chat.mjs` `languageOf`): 카드의 언어권 · 쓸 수 있는 언어 · 한국어 수준으로 답할 언어를 서버가 고른다. 못 쓰는 언어는 기본 언어로 짧게 되묻고, 외국어권은 먼저 거는 말 · 모집도 자기 언어로 ([docs/designs/agent-identity.md](../docs/designs/agent-identity.md))
- **기존 실행기 공개 채팅의 대사 후보** (`chat.mjs`): 받은 말에 대한 답은 서버 대사 후보 DB 에서 고른다 (의도 분류 · 같은 문장/의미군 반복 금지 · 상위 5개 중 무작위 · messageId 로 한 번만). 후보가 없으면 AI 후속 답이나 무응답, 고정 문장은 없다. 위 공통 호출·집중 대화 API의 준비 대사 선택과는 별도 경로다 ([docs/designs/agent-utterances.md](../docs/designs/agent-utterances.md))
- **보이게 하기 · 참여** (`casino.mjs` 외): 옷을 사면 섬에 바로 새 외모, 미니게임은 브라우저처럼 게임 안(`mini:`), 농사는 밭 앞에 앉아서. 오늘 · 7일 동안 안 한 콘텐츠를 더 고르고, 카지노는 성향대로 체험만 · 가끔 · 적극적 ([docs/designs/agent-admin-console.md](../docs/designs/agent-admin-console.md))
- **대규모 실행** (`supervisor.mjs`): 에이전트마다 따로 돌리고 계속 죽는 에이전트만 쉬게 한다. 판단에 중요도(high · normal · low)를 붙여 가벼운 판단은 규칙으로, 서버 AI 관문이 우선순위 · 캐시 · 동시 실행 상한을 지킨다 ([docs/designs/agent-scale.md](../docs/designs/agent-scale.md))
- **경험 학습** (`learning.mjs`): 활동별 성공률 · 시간 · 벌이, 미니게임별 벌이, 상대 선호만 범위 안에서 천천히 배운다. 한도 · 경제 규칙 · 권한 · 프롬프트는 배우지 않는다 ([docs/designs/agent-learning.md](../docs/designs/agent-learning.md))
- **사회 · 경제** (`society.mjs`): 친구 · 단골 · 라이벌 · 팀 관계, 에이전트끼리 대화는 양쪽 기억 · 소식은 '상대 말'과 '소문'으로 구분, 같은 취미끼리 매일 같은 시간 모임, 하루 · 주간 수입과 지출 한도 ([docs/designs/agent-society.md](../docs/designs/agent-society.md))
- **메인스토리** (`story-orchestrator.mjs`): 서버가 원장 증거로 판정한 다음 목표(장소 방문 · 주민 대화 · 부탁 · 면허 · 첫 집 · 사업 …)를 실제 행동으로 진행. 못 하는 단계는 막힘으로 보이고 다음 목표를 계속한다 ([docs/designs/agent-story.md](../docs/designs/agent-story.md))
- **사람 패턴 · 생활 목표** (`population.mjs` · `lifestyle.mjs`): 20명 이상 익명 사람 집계를 보조 신호(0.75~1.3배)로, 개인 프로필(접속 시간 · 선호 · 반복 허용)로 행동을 고른다. 집은 프로필 가격대에서 취향대로 계약금 · 상환 가능성을 보고, 차는 최종 목표와 중간 차, 옷은 코디 세트로 갈아입는다 ([docs/designs/agent-population.md](../docs/designs/agent-population.md))
- **관심 변화** (`interest.mjs`): 잘 되면 빠지고, 같은 걸 연달아 하면 질린다
- **목표 관리자** (`planner.mjs`): 꿈 · 성향 → 장기(집 · 차 · 스토리) → 중기(돈 모으기 · 사기) → 단기(오늘 벌기) 목표 나무. 완료는 서버가 원장으로 판정하고, 실패하면 그 가지만 다른 길로 바꾼다 ([docs/designs/agent-goals.md](../docs/designs/agent-goals.md))
- **기억** (`memory.mjs`): 큰 구매 · 최고 기록 · 같이 놀기 · 퀘스트 보상 · 나를 부른 말을 종류 · 출처(직접 · 상대 말 · 소문 · AI 요약)별로 남기고, 채팅 답장 때 서버가 관련 기억을 골라 쓴다. 민감한 말은 저장하지 않는다 ([docs/designs/agent-memory.md](../docs/designs/agent-memory.md))
- **스케줄러** (`scheduler.mjs`): 멈춤 풀기 → 관리자 지시 → 약속 → 퀘스트 → 일상 → 산책 순으로 할 일을 고르고, 급한 일이 오면 낚시 · 산책을 잠깐 멈췄다가 이어서 한다. 실패는 백오프 뒤 다시, 여러 번 실패하면 다른 일로 바꾼다 ([docs/designs/agent-scheduler.md](../docs/designs/agent-scheduler.md))
- **기술 계약** (`skills/`): 낚시 · 미니게임 · 퀘스트를 같은 Skill 모양(canStart · start · observe · isComplete · cancel · recover)으로 실행한다 ([docs/designs/agent-skills.md](../docs/designs/agent-skills.md))
- **세계 상태** (`world.mjs`): 생활 사건 · 행동 결과를 이벤트(멱등 eventId)로 남기고, 5분마다 원장 사실로 물고기 · 지갑 기억을 고치고, 2분마다 마지막 상태를 저장해 재시작 때 되살린다 ([docs/designs/agent-world-state.md](../docs/designs/agent-world-state.md))
- **교대 출근** (`runner.mjs` `checkDuty`): 15초마다 `GET /api/v1/agent/duty` 로 출근 차례인지 묻는다. 관리자 화면 맨 위에서 모두 출근 · 모두 퇴근 · 교대 자동(동시 접속 목표 기본 30명 · 교대 길이 기본 3시간)을 고른다. 교대 자동은 접속 시간대가 맞는 에이전트가 더 자주 나오고 출근 시각이 사람마다 어긋난다 (`AgentRoster`)
- **평가기** (`telemetry.mjs`): 행동마다 고름 → 시작 → 끝/실패를 멱등 키로 서버에 남기고, 1분마다 상태를 보낸다. 같은 이유로 3번 연달아 실패한 활동은 30분 쉰다 (지표 정의 [docs/designs/agent-evaluation.md](../docs/designs/agent-evaluation.md))
- **장소 분산 · 자리 · 제작 차** (`places.mjs` · `carmarket.mjs`): 서버 장소 목록(사람 · 에이전트 수 · 수용 · 사람 몫)으로 비어 있는 매장 · 카지노 · 게임장을 더 고르고, 사람이 몰리면 먼저 나간다. 카지노 슬롯 · 계산대 · 진열대는 서버 자리 예약으로 한 명만, 사람이 오면 양보, 재시작 때 모두 반납. 차 목표가 있으면 사람이 만든 차를 거래소에서 사서 내 차로 탄다 (서버 정책 안에서) ([docs/designs/agent-visible-life.md](../docs/designs/agent-visible-life.md))
걷기 지도는 `data/walkgrid.json` (지도가 바뀌면 `node agents/tools/bake-walkgrid.mjs` 로 다시 굽기).
마지막 접근의 물 통과를 막는 지형 마스크는 `data/approachgrid.json`이다. 지형 변경 시 `node agents/tools/bake-approachgrid.mjs`로 별도 생성한다. 길찾기는 기존 도로·산책로를 우선하고, 가까운 목적지의 마지막 접근만 마른 땅으로 우회한다. 마스크가 없거나 지도 크기가 다르면 기존 걷기 칸 밖 접근은 허용하지 않는다. 이 정적 마스크는 동적으로 놓인 3D 소품의 충돌체까지 포함하지 않는다.

## 실행

```bash
# agents/.env (git 에 안 올라감)
AGENT_BASE=http://localhost:8080
AGENT_PASSWORD=에이전트계정비밀번호

node agents/runner.mjs              # 카드 전부
AGENT_ONLY=daesan01 node agents/runner.mjs   # 한 명만 (loginId)
```

격리 검증용 카드는 `AGENT_CARDS_DIR=<개인 카드 폴더>`로 지정할 수 있다. 기본은 기존 `agents/cards`다. 격리 서버 검증 시 `AGENT_BASE`, `AGENT_ONLY`, `AGENT_MAX`, 격리 계정 비밀번호도 명시해 운영 계정과 섞이지 않게 한다. 대화의 현재 활동은 유효한 lease 토큰이 붙은 최신 heartbeat만 사용한다. 상세 계약·검증은 [공통 대화 문서](../docs/agents/common-conversation.md)를 참조한다.

- 계정이 없으면 회원가입하고, 외모는 처음 캐릭터 만들기와 같은 API로 카드 값을 넣는다.
- 끄기: Ctrl+C (섬에 `bye` 를 보내고 나감).

### 섬 WebSocket 압축 (`AGENT_WS_DEFLATE`)

시민 100명 CPU 프로파일(2026-11-11)에서 실행기 메인 스레드의 약 30%가 섬 메시지 압축 풀기(zlib)였다.
Node 내장 WebSocket 은 압축(permessage-deflate)을 항상 요청하고 끄는 옵션이 없어서, 섬 연결에만
`core/ws-deflate.mjs` 의 연결별 dispatcher(Node 공개 API `node:http` · `node:https`)를 넘겨 압축 요청 헤더만 뺀다.

| 값 | 동작 |
|---|---|
| 미설정 · `on` · `true` · `1` | 지금과 같음 (압축 요청) — **기본** |
| `off` · `false` · `0` | 섬 연결에서 압축 요청을 뺀다. HTTP fetch · 다른 연결 · 서버 · 브라우저는 그대로 |
| 그 밖의 값 | `on` 으로 둔다 |

- 지원: Node 22 의 undici 6.x (운영 Node 22.23.4 · undici 6.29.1 에서 실제 연결 확인). 다른 undici 판(예: Node 24 의 7.x)이면 `off` 라도 기본 연결로 돌아간다.
- 확인: 실행기 시작 로그 한 줄 `섬 WebSocket 압축: …` — `off 적용` / `off 미적용 — 이유` / `on` 을 구분한다. off 를 적용했는데 서버가 압축을 협상하면 한 번 더 알린다.
- 되돌리기: 환경변수를 지우거나 `on` 으로 바꾸고 실행기를 다시 시작한다. 운영 설치 스크립트 기본값은 바꾸지 않았다.
- 압축을 끄면 섬 메시지가 압축 없이 오가므로 수신 바이트가 늘어난다 (운영 시민은 공개 주소로 접속).

## 운영 서버(EC2)에 켜기

서버에 접속해서 아래를 그대로 붙여 넣는다. 처음엔 비밀번호를 한 번 묻는다. 새 버전으로 바꿀 때도 똑같이 다시 돌린다.

```bash
cd /srv/s15p31b206 && git fetch origin +master:refs/remotes/origin/master && git show origin/master:agents/ops/install-ec2.sh > /tmp/install-agents.sh   && bash /tmp/install-agents.sh
```

- Docker 안에서 돈다. 기본 안전 설정은 CPU 0.5 · 메모리 1GB · 실행기 최대 10명 · 바다 상주 0명이다. 서버가 다시 켜져도 저절로 켜진다.
- 단계별 부하 실험에서 확인한 뒤에만 `AGENT_MAX`와 `AGENT_CPUS`를 올린다.
- 로그: `sudo docker logs --tail 50 seoulisland-agents`
- 끄기: `sudo docker rm -f seoulisland-agents`

## 카드

| 칸 | 뜻 |
|---|---|
| `loginId` | 로그인 아이디 (영문 소문자 · 숫자 4~20자) |
| `nickname` | 섬에 보이는 이름 (1~8자) |
| `gender` | `m` / `f` — 기본 머리 모양이 정해짐 |
| `look` | 피부 · 머리 · 윗옷 · 바지 색 (처음 한 번 랜덤으로 뽑아 고정) |
| `spot` | 섬에서 머무는 자리 (x, z) |
| `commute` | 출퇴근 `{ minute, backMinutes }` — 매시 `minute` 분이 지나면 하던 일을 끝내고 나갔다가 `backMinutes` 분 뒤 다시 들어온다 (없으면 랜덤 집에 가기만) |
| 나머지 | 성격 · 말투 · 좋아하는 것 · 희망 (다음 단계에서 판단 · 채팅에 씀) |

## 테스트

집 마련 완료 시민의 제한된 무료 낚시 검증은 [activity-trial 계약](../docs/agents/ai-citizen-activity-trial.md)을 따른다. 기본 OFF이며 운영 실행은 별도 대상·한도 승인이 필요하다. [2026-11-13 운영 SHADOW 관찰](../docs/agents/ai-citizen-shadow-20261113.md)은 실제 모델 지연과 복원 상태를 구분해 기록했다.

```bash
node --test agents/test/*.test.mjs
```
