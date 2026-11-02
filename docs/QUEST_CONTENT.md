# 퀘스트·NPC 콘텐츠 목록 (12/12)

- 기준일: 2026-10-20
- 정본: `backend/src/main/resources/db/migration/V16__quest_chains.sql` (퀘스트·NPC·대사·목표 장소·보상)
- 화면 전용 값: `frontend/src/game/storyQuest.js` 의 `STORY_NPCS` (NPC 생김새, 손님에게 보여 줄 기본 자리)

퀘스트 내용은 서버 데이터다. 새 퀘스트는 `quest_definitions` · `quest_checkpoints` 행을 추가하는 Flyway 마이그레이션만으로 늘릴 수 있다. 새 NPC는 `npc_definitions` 행 + `STORY_NPCS` 생김새 한 줄이다.

## 조사 결과 (변경 전)

| 구분 | 수 | 상태 |
|---|---:|---|
| 서버 퀘스트 | 1 | `FRUIT_DELIVERY_001` 과일 10개 심부름 (반복 가능, 100벨) |
| 퀘스트 NPC | 1 | 청과상 보리 (경동시장) |
| 미니게임 안내 주민 | 23 | `npcs.js HOSTS` — 대화 후 미니게임 입장. 회원 보상은 서버 미연결 |
| 명소 안내판 | 약 45 | 읽기 전용 대화 |
| 도장 | 1 | 팔각정 야경 도장 — **회원은 "아직 연결 중" 안내만 나오고 받을 수 없었음** |
| 꾸미기 | 옷·머리·얼굴·가구 상점 | 회원 구매는 서버 미연결 (기존 상태 유지) |

## 고친 문제

| 문제 | 수정 |
|---|---|
| 회원은 팔각정 야경 도장을 받을 수 없음 (진행 불가) | 서버 퀘스트 `SEOUL_FIRST_4 팔각정 야경` 으로 옮김. 밤 여부는 서버 섬 시계로 판정, 보상은 서버가 한 번만 지급. 손님 도장은 기존대로 |
| 퀘스트 수첩 "완료" 탭 날짜 공란·정렬 무효 | `GET /me/quest-runs` 에 `claimedAt` · `acceptedAt` 이 없었음 → 추가 |
| 수첩 "받을 수 있음"이 이미 끝낸 퀘스트도 보여 줄 수 있는 구조 | 한 번만 하는 퀘스트는 완료 후 숨김, 선행 미완료는 🔒 잠김으로 표시 |
| 과일 수집 API가 퀘스트 종류를 확인하지 않음 | 수집은 `COLLECT_AND_DELIVER` · `FRUIT` 퀘스트 실행에만 허용 (`WRONG_QUEST_TYPE`) |
| 보상 거절 문구가 "과일 10개" 고정 | 목표 종류·수에 맞춘 문구 |

## 추가한 NPC

| 코드 | 이름 | 자리 | 하는 일 |
|---|---|---|---|
| `SEOUL_GUIDE` | 해치 안내원 | 광화문광장 서쪽 (-4.6, -0.4) | 서울섬 첫걸음 체인 4단계 |
| `HANGANG_GUIDE` | 한강 지킴이 물결 | 여의도 국회의사당 남쪽 (-31, 28.5) | 한강 체인 2단계 |

받을 퀘스트나 받을 보상이 있으면 머리 위에 노란 표시가 뜬다.

## 추가한 퀘스트 (모두 한 번만, 목표 종류 VISIT)

| 코드 | 제목 | NPC | 선행 | 목표 장소 | 보상 |
|---|---|---|---|---|---:|
| `SEOUL_FIRST_1` | 광화문 첫 산책 | 해치 | 없음 | 경복궁 · 광화문광장 안내판 | 30 |
| `SEOUL_FIRST_2` | 한양도성 대문 찾기 | 해치 | SEOUL_FIRST_1 | 숭례문 · 흥인지문 · DDP 안내판 | 60 |
| `SEOUL_FIRST_3` | 남산 가는 길 | 해치 | SEOUL_FIRST_2 | 명동 · N서울타워 · 이태원 안내판 | 80 |
| `SEOUL_FIRST_4` | 남산타워 야경 (2026-10-30 팔각정에서 옮김 · 체크포인트 code `BUGAK_NIGHT` 그대로) | 해치 | SEOUL_FIRST_3 | 남산서울타워 입구 (밤에만) | 100 |
| `HANGANG_1` | 여의도 한 바퀴 | 물결 | SEOUL_FIRST_1 | 국회의사당 · 63빌딩 · 노량진수산시장 안내판 | 80 |
| `HANGANG_2` | 강남 나들이 | 물결 | HANGANG_1 | 강남역 · 봉은사 · 코엑스 · 롯데월드타워 안내판 | 150 |

전체 한 번 보상 합계 500벨. 과일 심부름(100벨, 반복)은 그대로다. `SEOUL_FIRST_2` 완료 대사가 경동시장 보리의 과일 심부름으로 안내한다.

## 진행 규칙 (서버)

- 받기 `POST /quests/{code}/accept`: 선행 퀘스트를 보상까지 받지 않았으면 `409 QUEST_LOCKED` (`details.prerequisiteCode`). 한 번만 하는 퀘스트를 다시 받으면 `409 QUEST_ALREADY_COMPLETED`.
- 도착 `POST /quest-runs/{id}/checkpoints/{code}` `{x, z}`: 거리는 본문 `x, z`가 아니라 서버가 섬 WebSocket 으로 받아 둔 위치로 잰다 (본문은 호환용). 섬에 접속해 바깥에 있지 않으면 `409 NOT_ON_ISLAND`, 지점 반경(+4) 밖이면 `422 CHECKPOINT_TOO_FAR`, 밤 전용 지점을 낮에 보내면 `422 CHECKPOINT_NOT_NIGHT`, 같은 지점 두 번이면 `409 CHECKPOINT_ALREADY_REACHED`. 같은 `Idempotency-Key` 재전송은 같은 응답.
- 보상 `POST /quest-runs/{id}/claim`: `READY_TO_CLAIM` 일 때만, player 행 잠금 + 실행 상태로 한 번만 지급. 원장 `coin_transactions(QUEST_REWARD)` 1행.
- 진행도는 `quest_runs` · `quest_run_checkpoints` 에 저장. 재접속하면 `GET /me/quest-runs` 의 `reachedCheckpoints` 로 복구.
- 밤 판정: 프론트 `net.islandMinutes` 와 같은 식(실제 7초 = 게임 10분, 서버 시각)으로 19.5시~5.5시. 화면의 밤(약 19.8시~5.1시)보다 조금 넓게 잡아 시계 차이를 흡수한다.

## 알려진 제한

- 도착 좌표는 클라이언트가 보고한다. 서버는 반경·순서·중복·밤을 검사하지만 순간이동 같은 위치 조작은 막지 못한다 (과일 수집과 같은 신뢰 수준).
- 서버 WebSocket 에 연결되지 않은 화면은 자체 시계를 쓴다. 이때 화면은 밤이어도 서버가 낮으로 판정하면 안내 메시지가 뜨고 기록되지 않는다.
- 손님(비회원)은 NPC 대화만 볼 수 있고 퀘스트는 회원 전용이다 (과일 심부름과 같음).
