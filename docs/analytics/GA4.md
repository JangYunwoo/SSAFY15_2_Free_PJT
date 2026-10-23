# Google Analytics 4 (GA4)

방문자 · 신규/재방문 · 참여 시간 · 기기 · 유입 경로는 GA4 가, 섬 안 동시 접속 · 체류 · 콘텐츠별 머문 시간은
우리 DB(`play_sessions` · `place_visits`, docs/designs/admin-console.md §1)가 맡는다.
GA4 는 광고 차단기에 막힐 수 있어 숫자가 실제보다 적게 나올 수 있다. 섬 접속자 수는 DB 값을 기준으로 본다.

## 1. 수집 (프론트)

- 코드: `frontend/src/lib/ga.js` (`initGa` · `gaEvent`). 게임 화면(`main.jsx`)에서만 켜고 관리자 화면(`/admin/`)은 수집하지 않는다.
- 측정 ID: `VITE_GA_MEASUREMENT_ID`. **운영 빌드에만** 들어가도록 `frontend/.env.production` 에 둔다.
  `npm run dev` 는 이 파일을 읽지 않아 개발 데이터가 운영 통계에 섞이지 않는다. 측정 ID 는 공개 값이라 저장소에 둬도 된다.
- 광고 개인화 · Google 신호(교차 기기)는 끈다 (`allow_google_signals: false`, `allow_ad_personalization_signals: false`).
- 개인정보(닉네임 · 로그인 id · 플레이어 id · 이메일)는 보내지 않는다. 콘텐츠 코드만 보낸다.

### 이벤트

같은 경기 · 작업 · 퀘스트는 탭 하나에서 한 번만 보낸다 (재시도 · 재전송으로 부풀지 않게). 모두 서버가 성공을 돌려준 뒤에 보낸다.

| 이벤트 | 보내는 곳 | 속성 |
|---|---|---|
| `game_start` | 섬 접속 성공(welcome), 탭마다 한 번 (`game/net.js`) | – |
| `car_generation_start` | 자동차 3D 생성 작업 접수 (`api/generationApi.js` `createJob`) | – |
| `car_generation_success` | 생성 작업이 SUCCEEDED 로 끝남 (`watchJob`) | – |
| `car_generation_fail` | FAILED · TIMEOUT · CANCELLED 로 끝남 | `result` |
| `race_start` | 카트 · 도로 레이스 출발 기록 (`kartRaceApi.start` · `roadRaceApi.start`) | `race_type`, `track_id`/`course_id`, `mode` |
| `race_complete` | 완주 기록 저장 (미완주 dnf 는 보내지 않음) | 같음 |
| `quest_start` | 퀘스트 수락 (`questApi.acceptQuest`) | `quest_code` |
| `quest_complete` | 퀘스트 보상 받기 (`questApi.claim`) | – |
| `npc_interaction` | LLM NPC 와 첫 대화 (NPC 마다 탭에서 한 번, `npcApi.chat`) | `npc_code` |

GA4 맞춤 측정기준으로 보려면 GA4 관리 → 맞춤 정의 → 이벤트 범위로 `race_type` · `track_id` · `course_id` · `mode` · `quest_code` · `npc_code` · `result` 를 등록한다.

### 확인

1. 배포 뒤 https://k15b206.p.ssafy.io 에 접속한다 (광고 차단기 끄기).
2. GA4 → 보고서 → 실시간: 사용자 1명 · `page_view` · `game_start` 가 보이면 정상.
3. 개발자 도구 Network 에서 `googletagmanager.com/gtag/js?id=G-…` 와 `collect?…` 요청이 보이는지 확인.
4. 일반 보고서는 24~48시간 늦게 채워진다. 실시간 보고서는 30분 안의 데이터만 보여 준다.

## 2. 사람이 직접 할 일

- [x] GA4 속성 · 웹 데이터 스트림 만들기 → 측정 ID `G-CDF7DL0KJF`
- [ ] 데이터 스트림 URL 을 `https://k15b206.p.ssafy.io` 로 고치기 (처음에 오타로 만들어짐)
- [ ] 개인정보처리방침에 "Google Analytics 로 이용 통계를 수집하며 IP · 쿠키 식별자가 Google 에 전송됨" 문구 넣기
- [ ] (대시보드 단계) Google Cloud 서비스 계정 + GA4 속성 뷰어 권한 + 속성 ID → 서버 환경변수. 키 파일은 서버에만 둔다.

## 3. 환경변수

| 이름 | 어디 | 값 |
|---|---|---|
| `VITE_GA_MEASUREMENT_ID` | 프론트 빌드 (`frontend/.env.production`) | `G-CDF7DL0KJF` |
| `GA4_PROPERTY_ID` | 백엔드 (대시보드 단계에서 추가) | GA4 속성 ID (숫자) |
| `GA4_CREDENTIALS_FILE` | 백엔드 (대시보드 단계에서 추가) | 서버의 서비스 계정 JSON 경로 |
