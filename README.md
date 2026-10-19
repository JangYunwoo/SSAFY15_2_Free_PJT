# 두근두근 서울섬

실제 서울 모양(25개 구)의 섬을 동글동글한 주민 캐릭터로 걸어 다니며 명소를 구경하고, 주민들이 준비한 미니게임 23종을 즐기는 3D 웹 게임이에요.

- **frontend/** — React 19 + Vite, three.js 게임 엔진 (JavaScript)
- **backend/** — Spring Boot 4 (Java 21) REST API: 주민 저장 · 미니게임 최고 기록 · 랭킹

## 실행 (로컬)

필요한 것: Java 21, Node.js 20 이상

```bash
# 1) 백엔드 (http://localhost:8080) — 설치 없이 H2 파일 DB(backend/data/) 사용
cd backend
./gradlew bootRun

# 2) 프론트 (http://localhost:5173) — /api 요청은 vite가 8080으로 넘김
cd frontend
npm install
npm run dev
```

백엔드가 꺼져 있어도 게임은 돌아가요. 이때는 벨·기록을 그 브라우저(localStorage)에만 저장하고, 랭킹은 볼 수 없어요 (화면에 "오프라인" 표시).

테스트: `cd backend && ./gradlew test`

## 게임

| 키 | 동작 |
|---|---|
| WASD / 방향키 | 이동 (Shift 달리기) · 땅 클릭으로도 걷기 |
| Space | 점프 |
| E | 말 걸기 · 안내판 읽기 · 지하철/수상택시 타기 |
| 드래그 / 휠 | 시점 회전 / 확대·축소 (R 시점 초기화) |
| M | 큰 지도 |
| T | 택시 |

- **주민 등록:** 이름 + 사람·토끼·고양이·곰·강아지·다람쥐·양·사슴 + 색. 같은 이름으로 다시 들어오면 이어서 해요.
- **맵:** 서울 구 경계를 따라 만든 섬, 한강과 다리 6개(양화·마포·한강·반포·성수·잠실), 지천과 석촌호수, 반포 달빛무지개분수, 명소 안내판 43곳.
- **미니게임 23종:** 노란 별 옆 주민에게 말을 걸면 시작해요. 점수만큼 벨을 받고, 결과 화면과 🏆 랭킹 창에서 순위를 볼 수 있어요.
- **교통:** 지하철 2호선 6개 역, 한강 수상택시 직접 운전, 벨을 내는 택시.
- **하루의 흐름:** 실제 7초 = 게임 10분. 해가 지면 노을 테마로 바뀌고 가로등이 켜져요. 팔각정 망원경 야경 도장 +50벨.
- **웹캠(선택):** 손 인식 10종 · 몸 인식 2종 게임 (MediaPipe, 영상은 브라우저 밖으로 나가지 않음).

## 구조

```
frontend/
  src/
    main.jsx, App.jsx        캔버스 + React 화면 조립
    components/              주민 등록 · HUD · 대화 · 택시 · 지하철 · 미니게임 표시줄 · 결과 · 랭킹
    game/
      engine.js              게임 루프 · 입력 · 카메라 · 교통 · 결과 처리 (React와는 ui.js로 연결)
      ui.js                  엔진 ↔ React 상태 저장소 (useSyncExternalStore)
      save.js                저장: 서버 우선, 안 되면 localStorage
      world.js, seoulMap.js  서울 모양 섬 · 타일맵
      toon.js                그림체 (툰 셰이딩 · 색 보정 · 둥근 상자 · 휘는 지평선 · 노을 색)
      character.js, npcs.js  주민 캐릭터 · 미니게임 주민
      minigames/             미니게임 23종 (base.js 공통 뼈대)
    api/client.js            백엔드 API 호출
    styles/style.css         서울섬 테마 (낮: Jua, 노을: Gowun Batang)
backend/
  src/main/java/com/ssafy/seoulisland/
    player/                  주민 (등록·조회·생김새/도감 저장·벨 쓰기·도장)
    record/                  미니게임 최고 기록 · 랭킹
    game/GameCatalog.java    미니게임 23종 id (프론트와 같아야 함)
    global/                  CORS · 예외 처리
  src/main/resources/application.yml   local(H2) / prod(MySQL) 프로필
```

## API

| 메서드 | 주소 | 설명 |
|---|---|---|
| POST | `/api/players` | 주민 등록 `{ nickname, look }` — 같은 이름이면 그 주민으로 이어서 |
| GET | `/api/players/{id}` | 주민 정보 (벨 · 게임별 최고 기록 · 도감 · 도장) |
| PATCH | `/api/players/{id}` | 생김새 · 낚시 도감 저장 `{ look?, dex? }` |
| POST | `/api/players/{id}/records` | 미니게임 결과 `{ gameId, score, coins }` → 최고 기록 · 새 기록 여부 · 내 순위 |
| POST | `/api/players/{id}/spend` | 벨 쓰기 `{ amount, reason }` (모자라면 400) |
| POST | `/api/players/{id}/stamps/{stampId}` | 도장 (처음 한 번만 보상, `nightView` = 50벨) |
| GET | `/api/rankings/{gameId}?size=10` | 미니게임 랭킹 |
| GET | `/api/games` | 미니게임 목록 |

에러는 `{ status, message }` 모양이고 message는 화면에 그대로 보여 줄 수 있는 한국어예요.

## 배포

- 백엔드: `SPRING_PROFILES_ACTIVE=prod` + `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `APP_CORS_ORIGINS`(프론트 주소) 환경 변수로 MySQL에 연결
- 프론트: `VITE_API_BASE=https://백엔드주소 npm run build` → `frontend/dist/`를 정적 호스팅

> 지금은 비밀번호 없이 이름으로만 구분하는 데모 방식이라, 같은 이름을 쓰면 누구나 그 주민으로 이어서 할 수 있어요.

## 출처

서울 맵 데이터·명소 배치·미니게임은 [openworld-seoul---demo](https://github.com/ekdudzkd/openworld-seoul---demo)(도트 서울)에서 가져와 서울섬 그림체로 바꿨어요.
