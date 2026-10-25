# 두근두근 서울섬

실제 서울 모양(25개 구)의 섬을 동글동글한 주민 캐릭터로 걸어 다니며 명소를 구경하고, 주민들이 준비한 미니게임 23종을 즐기는 3D 웹 게임이에요.
접속한 사람 모두가 **같은 서울섬 하나**에 들어와서 서로 보고, 채팅하고, 인사할 수 있어요 (멀티플레이).

- **frontend/** — React 19 + Vite, three.js 게임 엔진 (JavaScript)
- **backend/** — Spring Boot 4 (Java 21) REST API: 주민 저장 · 미니게임 최고 기록 · 랭킹 + WebSocket(`/ws/island`) 멀티플레이
- **docs/mvp.md** — MVP 1~8 로드맵 · 전체 논리 ERD · API·보안·동시성 설계
- **docs/MVP_STATUS.md** — 현재 MVP·알파·베타 완료율 · 검증 증거 · 남은 작업 1~12
- **docs/mvp설계방법.md** — 새 컨텍스트에서도 이전 결정을 확인하고 같은 8단계로 MVP를 설계하는 인계 가이드
- **[인프라 학습 안내](docs/infra/README.md)** — 현재 구조 이해부터 EC2, 테스트·운영 분리, 배포·복구, 향후 서버 분리까지 단계별 학습·설계
- **[로컬 LLM NPC 아키텍처](docs/designs/local-llm-npc-architecture.md)** — NPC 역할, 로컬 GPU 실험, 일반 봇 부하 테스트와 서버 분리 기준
- **[관리자 콘솔](docs/designs/admin-console.md)** — `/admin/` 유저 조회 · 벨 지급/회수 · 공지 · 점검 · 감사 로그 · **[GA4 통계](docs/analytics/GA4.md)**

## 실행 (로컬)

별도 실험용 **[몽글몽글 동물 합성 연구소](prototypes/animal-fusion/README.md)**: `cd prototypes/animal-fusion` → `npm start` → `http://localhost:4177`. Node.js 22 이상이 필요한 독립형 2D 동물 합성 프로토타입이며, 무료 데모와 API 키 설정 후 실제 AI 이미지 생성을 지원해요.

필요한 것: Java 21, Node.js 20 이상, Docker

```bash
# 0) 로컬 인프라 (PostgreSQL + MinIO) — 처음 한 번만 .env 만들기
cp .env.example .env    # DB_PASSWORD · STORAGE_ACCESS_KEY · STORAGE_SECRET_KEY 를 본인 값으로
docker compose up -d
docker compose ps       # postgres 가 (healthy), minio-init 이 완료되면 준비 끝

# 1) 백엔드 (http://localhost:8080) — 기동할 때 Flyway 가 스키마를 만들어요
cd backend
./gradlew bootRun

# 2) 프론트 (http://localhost:5173) — /api 요청은 vite가 8080으로 넘김
cd frontend
npm install
npm run dev
```

로컬·운영 프로필 모두 카지노 777이 기본으로 켜집니다. 로컬에서 끄려면 `backend/.env`에 `CASINO_DEMO_ENABLED=false`, 운영에서 끄려면 백엔드 실행 환경에 `CASINO_ENABLED=false`를 설정하세요. 현재 100벨 판돈·10,000벨 당첨금은 임시 수치이므로 정식 공개 전에 다시 확정해야 합니다.

### AI Worker (로컬 GPU 필수)

알파테스트에서는 **로컬 서버를 켜면 차량 3D 생성이 반드시 내 PC 의 NVIDIA GPU 에서 돌아야 해요.** 그래서 local 프로필로 백엔드를 켜면(`./gradlew bootRun` 이든 IntelliJ 실행 버튼이든) AI Worker(그림 → 3D 차, Hunyuan3D-2mv)를 같이 켜고, 백엔드를 끄면 같이 꺼요. 끄는 스위치는 없어요. Docker 와 백엔드를 한 번에: `./scripts/dev.sh`.

`.env` 에 `NPC_RELAY_SERVER=https://<배포 서버>` 가 있으면 [NPC 릴레이](npc-relay/README.md)도 같이 켜져서, 로컬 서버가 켜져 있는 동안 **배포 서버의 김싸피 · 몽실 사장도 이 PC 의 Ollama · npc-voice 로 대답해요.** 이쪽은 선택이라 못 떠도 로컬 서버는 그대로 돌아요.

서버는 웹 서버를 열기 전에 아래를 모두 확인하고, **하나라도 안 되면 fake(박스 차)로 대신하지 않고 한국어 오류와 해결 방법을 출력한 뒤 기동을 멈춰요.**

| 확인 | 준비 방법 |
|---|---|
| `ai-worker/` 폴더 | 프로젝트 루트나 `backend/` 에서 실행 (다른 곳이면 `app.worker.autostart-dir`) |
| `ai-worker/.venv` Python | `cd ai-worker` → `python -m venv .venv` → 가상환경 켜고 아래 두 줄 |
| CUDA PyTorch · GPU 패키지 | `pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124` → `pip install -r requirements-gpu.txt` |
| `WORKER_CREDENTIALS` | `.env` 에 `WORKER_CREDENTIALS=local-gpu:<본인이 정한 비밀값>` |
| `HUNYUAN_REPO` (실제 폴더) | `git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git C:/hunyuan/Hunyuan3D-2` → `.env` 에 `HUNYUAN_REPO=C:/hunyuan/Hunyuan3D-2` |
| `GENERATION_PROVIDER=hunyuan` | `.env` 에 그대로 (`fake` 면 기동 실패) |
| `torch.cuda.is_available()` 가 true, GPU 이름 확인 | NVIDIA 드라이버 최신으로. 직접 확인: `cd ai-worker` → `.venv\Scripts\python -m seoulisland_worker.gpu_check` (macOS/Linux: `.venv/bin/python …`) → `GPU_OK <GPU 이름>` |

모델 가중치 받기 등 전체 설치 순서는 [ai-worker/README.md](ai-worker/README.md) 의 "Installing the real Hunyuan3D-2mv path" 를 보세요.

- 통과하면 로그에 `AI Worker 실행 중: GPU=<GPU 이름> provider=hunyuan pid=<PID> workerId=<ID>` 가 찍혀요. secret 은 로그에 찍지 않아요.
- Worker 가 켜진 직후(기본 15초, `WORKER_STARTUP_GRACE`) 종료하면 기동 실패예요. 바로 위 Worker 로그의 ERROR 줄이 원인이에요.
- 서버가 도는 중에 Worker 가 죽어도 GPU 없이 서버만 남지 않도록 서버를 같이 꺼요.
- test 프로필(`./gradlew test`)은 Worker 를 켜지 않고, prod 프로필은 이 기능과 상관없이 GPU 서버의 외부 Worker 를 그대로 써요.

**저장은 전부 서버 DB(각자 로컬 Docker 의 PostgreSQL)에 해요.** 브라우저 저장소(localStorage)는 쓰지 않아요. 회원의 벨·퀘스트·생김새·최고 기록·도감·집 가구·마지막 위치·카메라 설정은 `player_profiles` · `players` 에 있어요. 손님(로그인 안 함)은 이번 판 메모리에만 있어서 새로고침하면 처음부터예요.

백엔드가 꺼져 있어도 게임은 돌아가요 (손님처럼 이번 판만). 랭킹은 볼 수 없어요 (화면에 "오프라인" 표시). 다른 주민도 안 보이고 "👥 혼자 노는 중"으로 나오며, 서버가 켜지면 알아서 다시 연결해요.

**혼자서 멀티플레이 확인하기:** 로그인 세션이 브라우저 쿠키라서 같은 브라우저 탭 두 개는 같은 주민이 돼요 (같은 주민으로 또 들어오면 예전 창은 연결이 끊김). 시크릿 창이나 다른 브라우저로 다른 계정에 로그인하면 다른 주민으로 들어갈 수 있어요.

같은 와이파이의 다른 컴퓨터·휴대폰으로 들어오려면 `npm run dev -- --host`로 띄우고 `http://내IP:5173`으로 접속하세요 (`APP_CORS_ORIGINS`에 그 주소도 넣어야 해요).

테스트: `cd backend && ./gradlew test`

### 로컬 인프라 (Docker PostgreSQL + MinIO)

백엔드는 PostgreSQL 16을 쓰고, 업로드 파일은 S3 호환 Object Storage(로컬은 MinIO)에 둬요.
둘 다 `compose.yml`로 띄워요. 스키마는 백엔드가 뜰 때 **Flyway**가 만들어요 (`ddl-auto`는 `validate`).

```bash
cp .env.example .env    # 처음 한 번: DB_PASSWORD · STORAGE_ACCESS_KEY · STORAGE_SECRET_KEY (.env 는 Git에 안 올라감)
docker compose up -d
docker compose ps       # postgres 가 (healthy) 면 준비 끝
```

| 할 일 | 명령 (프로젝트 루트) |
|---|---|
| 켜기 | `docker compose up -d` |
| 상태 확인 | `docker compose ps` · 로그 `docker compose logs -f postgres minio` |
| 끄기 (데이터 유지) | `docker compose stop` 또는 `docker compose down` |
| psql 접속 | `docker compose exec postgres psql -U seoulisland -d seoulisland` |
| MinIO 콘솔 | http://localhost:9001 (`.env` 의 STORAGE_ACCESS_KEY / STORAGE_SECRET_KEY 로 로그인) |
| **데이터까지 지우기** | `docker compose down -v` (볼륨 삭제 — 되돌릴 수 없음) |

- DB 접속 정보: `jdbc:postgresql://localhost:5432/seoulisland`, 사용자·DB 이름 `seoulisland`, 비밀번호는 `.env`의 `DB_PASSWORD`
- Object Storage: `http://localhost:9000`, 버킷은 `STORAGE_BUCKET`(기본 `seoulisland`). `minio-init` 컨테이너가 처음 한 번 버킷을 만들어요
- 데이터는 named volume `seoulisland-postgres-data` · `seoulisland-minio-data`에 저장돼요. `-v`를 붙일 때만 지워져요
- 5432·9000·9001 포트를 이미 쓰고 있으면 그 프로그램을 끄고 띄워 주세요
- 테스트는 Testcontainers가 빈 PostgreSQL을 따로 띄워서 돌아요. 위 개발용 DB는 건드리지 않아요

### 환경 변수

전체 목록과 기본값은 `.env.example`과 `backend/src/main/resources/application.yml`에 있어요.

| 변수 | 쓰임 | 필수 |
|---|---|---|
| `DB_URL` · `DB_USERNAME` · `DB_PASSWORD` | PostgreSQL 접속 | `DB_PASSWORD` 필수 |
| `STORAGE_ENDPOINT` · `STORAGE_PUBLIC_ENDPOINT` · `STORAGE_REGION` · `STORAGE_BUCKET` | Object Storage 주소·버킷 | 기본값 있음 |
| `STORAGE_ACCESS_KEY` · `STORAGE_SECRET_KEY` | Object Storage 자격 증명 (MinIO 루트 계정과 같은 값) | 필수 |
| `STORAGE_UPLOAD_URL_TTL` · `STORAGE_PREVIEW_URL_TTL` | presigned URL 유효 시간 | 기본 15분 / 5분 |
| `GENERATION_MAX_ACTIVE_JOBS` · `GENERATION_DAILY_LIMIT` | 사용자별 동시·일일 생성 제한 | 기본 1 / 20 |
| `GENERATION_MAX_SYSTEM_RETRIES` · `GENERATION_MAX_USER_RETRIES` | 시스템 자동 재시도 · 사용자 재생성 상한 | 기본 2 / 3 |
| `GENERATION_RETENTION` | 저장 안 한 원본·결과 보존 기간 | 기본 7일 |
| `WORKER_CREDENTIALS` | AI Worker 인증 `workerId:secret` (쉼표로 여러 개 = 무중단 회전) | local 필수 (prod 는 Worker 붙일 때) |
| `HUNYUAN_REPO` · `GENERATION_PROVIDER` | 로컬 GPU Worker 의 Hunyuan3D-2 경로 · provider (`hunyuan` 만 허용) | local 필수 |
| `LOW_VRAM` | 8GB 이하 GPU 에서 쉬는 모델을 CPU 로 내림 | 기본 true |
| `WORKER_GPU_CHECK_TIMEOUT` · `WORKER_STARTUP_GRACE` | 로컬 기동 전 GPU 확인 제한 시간 · Worker 즉시 종료 감시 시간 | 기본 3분 / 15초 |
| `WORKER_LEASE_DURATION` · `WORKER_HEARTBEAT_TIMEOUT` | 작업 임대·heartbeat 만료 | 기본 5분 / 2분 |
| `APP_CORS_ORIGINS` | 프론트 주소 허용 목록 (쿠키를 쓰므로 `*` 금지) | 기본 Vite 주소 |
| `ISLAND_MAX_PLAYERS` | 섬 최대 인원 | 기본 100 (2026-10-25 S12 부하 측정 뒤 50 → 100) |
| `ISLAND_RESUME_SECRET` | 섬 공개 번호 · 손님 다시 붙기 표 서명 비밀. blue/green 두 프로세스가 같은 값 | 운영 필수 (없으면 프로세스마다 무작위 · 경고). 로컬 프로필은 개발용 기본값 |
| `VOICE_ENABLED` | 🎙️ 근접 보이스 켜기 (끄면 secret 없이 기동, 토큰 API 503 `VOICE_DISABLED`) | 기본 false |
| `LIVEKIT_URL` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | LiveKit 주소(프런트에 응답으로 전달) · 토큰 서명 키(백엔드 전용) | 보이스를 켜면 필수 |

비밀값은 `.env`와 배포 환경 변수로만 전달하고 Git에 올리지 않아요.

## 게임

| 키 | 동작 |
|---|---|
| WASD / 방향키 | 이동 · 땅 클릭으로도 걷기 |
| Space | 점프 |
| E | 말 걸기 · 안내판 읽기 · 지하철/수상택시 타기 |
| 드래그 / 휠 | 시점 회전 / 확대·축소 (R 시점 초기화) |
| M | 큰 지도 |
| T | 택시 |
| Enter | 채팅 (섬 주민 모두에게) |
| B (누르고 있기) | 🎙️ 근접 보이스로 말하기 (회원 · 보이스를 켰을 때) |

- **시작 화면:** 섬 위를 천천히 나는 카메라 + 제목. 저장된 주민이 있으면 **이어하기** 카드(얼굴·이름·벨), 없으면 **서울섬에 이사 가기**. 지금 섬에 몇 명 있는지도 보여 줘요. 섬에서 Esc를 누르면 여기로 돌아와요.
- **처음 온 주민 소개:** 냥시장이 말풍선으로 서울섬을 소개하고, 장면마다 카메라가 광화문 → 남산 → 한강 → 미니게임 → 광장으로 날아가요 (Enter 다음 · Esc 건너뛰기).
- **주민 만들기 (5단계, 주민은 사람만):** 이름 → 색(피부·머리) → 얼굴(눈·입·눈썹·볼·머리 모양) → 옷(윗옷·바지 색 · 밀짚모자) → 완성. 🎲 아무거나 버튼, 캐릭터 드래그로 돌려 보기, 색·얼굴 단계는 얼굴을 가까이. 같은 이름으로 다시 들어오면 그 주민으로 이어서 해요.
- **멀티플레이 (모두 같은 섬 하나):**
  - 다른 주민이 머리 위 이름표와 함께 걸어 다니는 게 보여요 (수상택시를 타면 배째로). 미니맵에는 보라색 점.
  - **Enter** 채팅 → 머리 위 말풍선 + 왼쪽 아래 채팅 줄. 나중에 들어온 사람도 최근 채팅 30개를 볼 수 있어요.
  - 감정 표현 버튼 👋(손 흔들기) ❤️ 😆 ❗
  - 🎙️ **근접 보이스 (회원):** 왼쪽 위 보이스 버튼으로 켜고 **B 를 누르는 동안** 말해요. 섬(밖)에서 가까운 주민(약 18m)만 들리고, 가게 · 미니게임 안에서는 꺼져요. 녹음하지 않고, 비밀 대화도 아니에요. 👥 목록에서 주민별 음소거. 음성은 LiveKit 서버로 따로 오가요 — [docs/voice-proximity-mvp.md](docs/voice-proximity-mvp.md)
  - 👥 주민 목록: 누가 어디 있는지 (📍 명소 · 🛍️ 가게 안 · 🎮 미니게임 중 · 🚃 열차 · 🚤 수상택시). 가게 안·미니게임·열차 안에 있는 주민은 섬에서는 안 보여요.
  - 섬 시계도 모두 같아요 (서버 시각 기준, 해 지는 때가 같음). 그래서 서버에 연결돼 있으면 택시·지하철을 타도 시간이 건너뛰지 않아요.
  - 한 섬 최대 인원은 `ISLAND_MAX_PLAYERS`(기본 100명). 가게 안 · 미니게임은 아직 각자 따로예요.
- **맵:** 서울 구 경계를 따라 만든 섬, 한강과 다리 6개(양화·마포·한강·반포·성수·잠실), 지천과 석촌호수, 반포 달빛무지개분수, 명소 안내판 43곳.
- **미니게임 23종:** 노란 별 옆 주민에게 말을 걸면 시작해요. 점수만큼 벨을 받고, 결과 화면과 🏆 랭킹 창에서 순위를 볼 수 있어요.
- **교통:** 땅 위로 다니는 초록 순환열차(2호선 6개 역, 길 위로 깔린 선로 · 한강은 당산·잠실 철교 자리에서 고가로 건넘), 한강 수상택시 직접 운전, 벨을 내는 택시.
- **상점 (가게 안으로 들어가서 주인에게 말 걸기):**
  - 성수동 **편집샵** — 옷(윗옷·아래옷·모자·소품) 사기 · 입어 보기 · 주민 작품(윗옷) 사고팔기
  - 압구정 **성형외과** — 눈·입·눈썹·볼 바꾸기 (300벨)
  - 홍대 **미용실** — 머리 모양 7가지(150벨) · 머리/털 색(80벨)
  - 논현동 **가구점** — 가구 12종 사기 · 주민 작품(가구) 사고팔기
- **🎨 차량 꾸미기 (차고 G → 꾸미기 탭):** 무료 기준 차를 받아 차체색·보조색·마감·스티커(이동·크기·회전·뒤집기·투명도·순서)를 꾸미고, 실차 사진을 올리면 대표색·줄무늬를 뽑아 초안으로 채워 줘요. preset 여러 개 저장·복제·장착, 주행 화면에 같은 외형. 생성 GLB 차는 꾸밀 수 없어요(🔒). 구조·로컬 검증은 [docs/mvp3/VEHICLE_CUSTOMIZATION.md](docs/mvp3/VEHICLE_CUSTOMIZATION.md), API 는 [docs/api/vehicle-customization-api.md](docs/api/vehicle-customization-api.md)
- **창작물 판매 · MVP 4 창작 거래소 (편집샵 윗옷 · 가구점 가구 · 자동차 매장 자동차의 주민 작품 · 내 작품 · 판매 수익 탭):**
  - 노원구 도봉운전면허시험장 옆 **부릉부릉 자동차 매장**: 주민들이 그린 자동차 디자인만 사고팔아요 (매장이 직접 파는 차는 없음)
  - ✏️ 작업실에서 윗옷 앞판 · 가구 앞모습 · 자동차 옆모습을 그림 (붓·지우개·채우기·되돌리기, 윗옷은 바탕색) → ✨ 3D로 바꾸기
    (3D 변환은 변환 담당 몫. 화면은 `frontend/src/game/market.js` 의 `requestConversion` 하나만 부르고 변환 중·완료·실패를 보여 줌.
    지금은 연결 전이라 '🧊 3D 모델 자리'에 그린 그림이 보이고, 결과의 `modelUrl` 이 작품에 함께 저장됨)
  - 이름·가격(50~3000벨)을 정해 올리면 (**올리는 돈 없음**) **검수 중** → 통과하면 상점 '주민 작품'에 나옴 · 반려되면 '반려'와 이유 표시
    (검수는 서버 거래소 관리자 검수. 로컬에서는 몇 초 뒤 자동 통과)
  - 다른 주민이 사면 값에서 **상점 수수료 5%**를 떼고 나머지가 만든 주민 몫 → '판매 수익'에서 팔린 횟수·판매 금액·수수료·내 몫·누가 샀는지 확인
  - 산 사람은 개인 사용권만 받고, 같은 디자인을 여러 명이 살 수 있고, 판매를 그만둬도 이미 산 주민은 그대로 가짐 (docs/mvp4.md 와 같음)
  - 수수료·가격 범위는 `frontend/src/data/market.js` (임시 값 — docs/mvp4.md: 수수료율은 기준선 측정 후 확정)
  - 작품·판매 기록·벨 이동은 서버 거래소(`backend/docs/CREATION_MARKET.md`)에 있어요. 둘러보기·올리기·사기는 **로그인한 주민만** 할 수 있어요.
    올리면 그림을 붙인 자리 모델 GLB(`frontend/src/game/designGlb.js`)와 그림 미리보기를 서버에 올리고 검수를 요청해요. 검수를 통과하면 정해 둔 가격으로 판매 글이 생겨요.
    로컬(local 프로필)에서는 관리자 화면 대신 4초 뒤 자동 승인해요 (`MARKET_AUTO_APPROVE_AFTER_MS`, 끄려면 -1).
    수수료는 서버 `MARKET_FEE_BPS`(기본 5%)이고 만든 주민 몫은 팔릴 때 바로 벨로 들어와요. 산 작품을 입기·집에 놓기·내 차에 쓰기는 3D 변환이 연결되면 열려요.
  - 예전 '반값에 팔기' 탭은 뺐어요 (서버 API `/items/sell` 은 그대로 있음)
  - 종로 **내 집** — 옷장에서 갈아입기, 🛋 가구 배치로 산 가구 놓기 · 옮기기(E) · 돌리기(R)
- **하루의 흐름:** 실제 7초 = 게임 10분. 해가 지면 노을 테마로 바뀌고 가로등이 켜져요. 팔각정 망원경 야경 도장 +50벨.
- **웹캠(선택):** 손 인식 10종 · 몸 인식 2종 게임 (MediaPipe, 영상은 브라우저 밖으로 나가지 않음).

## 구조

```
frontend/
  src/
    main.jsx, App.jsx        캔버스 + React 화면 조립
    components/              시작 화면·소개 · 주민 만들기 · HUD · 대화 · 택시 · 지하철 · 미니게임 표시줄 · 결과 · 랭킹 · 상점 창 · 채팅 · 주민 목록
    game/
      engine.js              게임 루프 · 입력 · 카메라 · 교통 · 결과 처리 (React와는 ui.js로 연결)
      net.js                 멀티플레이 WebSocket (접속 · 다시 접속 · 내 위치 보내기 · 같은 섬 시계)
      others.js              다른 주민: 캐릭터 · 부드럽게 따라가기(보간) · 이름표 · 말풍선
      remoteCars.js          다른 주민의 차: 서버가 확인한 AI 차 GLB(차 id 당 한 번만 받음) · 못 쓰면 기본 차
      ui.js                  엔진 ↔ React 상태 저장소 (useSyncExternalStore)
      stage.js               주민 만들기 무대 (섬과 따로 있는 작은 광장 장면)
      save.js                저장: 회원은 서버 프로필(/api/v1/me/profile), 손님은 이번 판 메모리
      world.js, seoulMap.js  서울 모양 섬 · 타일맵
      toon.js                그림체 (툰 셰이딩 · 색 보정 · 둥근 상자 · 휘는 지평선 · 노을 색)
      character.js, npcs.js  주민 캐릭터(옷·얼굴·머리 모양) · 미니게임 주민
      shops.js, interior.js  상점·내 집 건물과 가게 안 장면
      railway.js             초록 순환열차: 역을 잇는 선로 길찾기 · 고가 · 승강장 · 열차 타기
      furniture.js           가구 모형
      minigames/             미니게임 23종 (base.js 공통 뼈대)
    api/client.js            백엔드 API 호출
    styles/style.css         서울섬 테마 (낮: Jua, 노을: Gowun Batang)
shared/items.json           상점 목록 (옷·가구·성형외과/미용실 요금) — 프론트와 백엔드가 같이 읽음
backend/
  src/main/java/com/ssafy/seoulisland/
    shop/                    상점 (사고팔기 · 모습 바꾸기 · 내 집 가구 배치)   ← 레거시 /api 데모
    player/                  주민 (등록·조회·생김새/도감 저장·벨 쓰기·도장)   ← 레거시 /api 데모
    record/                  미니게임 최고 기록 · 랭킹                        ← 레거시 /api 데모
    island/                  멀티플레이: 모두 같이 있는 섬 하나 (WebSocket /ws/island, 0.1초 틱)
    game/GameCatalog.java    미니게임 23종 id (프론트와 같아야 함)
    identity/                계정 · 로그인 · 플레이어 (/api/v1/auth, /api/v1/me)
    world/, catalog/         콘텐츠 버전 · 월드 · 아이템 정의
    economy/                 코인 원장 · 멱등성(business_operations)
    asset/                   고유 자산 · 소유권 이전 · 자산 파일
    generation/              MVP 3 업로드 · AI 생성 작업 · 검사 결과 · 차량 템플릿
    vehicle/                 차량 상세 · 월드별 활성 차량
    outbox/                  transactional outbox
    storage/                 S3 호환 Object Storage 포트 + MinIO/S3 구현
    global/                  CORS · requestId · 오류 형식 (/api 레거시와 /api/v1 분리)
  src/main/resources/
    application.yml          기본(local) / prod 프로필 · 스토리지·생성·Worker 설정
    db/migration/            Flyway 마이그레이션 (스키마 정본 — docs/db/README.md 참고)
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
| GET | `/api/shop/items` | 상점 물건 목록 |
| POST | `/api/players/{id}/items/buy` | 옷·가구 사기 `{ itemId, count }` |
| POST | `/api/players/{id}/items/sell` | 반값에 팔기 (입고 있는 옷 · 집에 놓인 가구는 안 됨) |
| POST | `/api/players/{id}/look` | 모습 바꾸기 `{ look, service }` — `wear`(가진 옷만, 무료) · `clinic`(얼굴) · `salon`(머리) |
| PUT | `/api/players/{id}/house` | 내 집 가구 배치 `{ items: [{ itemId, x, z, rot }] }` (가진 개수만큼, 방 안에만) |
| GET | `/api/players/{id}/properties` | 게임 주민의 집 소유권·집별 가구 배치·실제 벨/재고 조회. 첫 조회 시 시작 집 지급 |
| POST | `/api/players/{id}/properties/{propertyId}/buy` | 서버 가격으로 집 구매, 벨 차감·소유권 저장을 한 트랜잭션에서 처리 |
| POST | `/api/players/{id}/properties/furniture/{itemId}/buy` | 기존 상점 재고와 같은 가구를 실제 벨로 구매 |
| PUT | `/api/players/{id}/properties/{propertyId}/layout` | 집별 가구 배치 저장 `{ items: [{ itemId, x, z, rot }] }` — 수량·경계·문 앞·가구 겹침 검사 |
| GET | `/api/island` | 지금 섬에 있는 인원 `{ online, max }` |

에러는 `{ status, message }` 모양이고 message는 화면에 그대로 보여 줄 수 있는 한국어예요.

현재 게임의 집·가구 화면은 HUD·상점과 같은 레거시 주민 벨(`/api/players`)을 사용하며, 브라우저의 이전 체험 벨·구매 기록은 실제 구매로 이전하지 않습니다. 서버/PostgreSQL이 꺼져 있으면 집 구매·배치가 비활성화됩니다. 별도 `/api/v1/me/wallet` 계정 지갑과 통합하는 작업은 아직 포함되지 않습니다.

### 멀티플레이 WebSocket `/ws/island`

JSON 글자 메시지, `t`가 종류예요. 서버는 받은 위치를 모아 두었다가 **0.1초마다 움직인 주민만** 모두에게 보내요.

| 방향 | t | 내용 |
|---|---|---|
| → 서버 | `hello` | `{ name, look, x, y, z, yaw, a, pl, vehicle?, car?, gk?, rt?, resume?, v? }` 들어가기. `v:2` = 바이너리 v2 를 원함 (아래, S6). 로그인 세션 쿠키가 붙어 오면 이름은 세션 회원 기준. `rt`: 손님 다시 붙기 표(welcome 에서 받음) · `resume`: 이 탭에서 들어와 있다가 다시 붙음 → 같은 번호로 조용히 이어 붙음 (S1) |
| → 서버 | `away` · `bye` | `{ on }` 탭 숨김(💤) · 보임 / `{}` 직접 나감 (유예 없이 바로 퇴장) |
| → 서버 | `move` | `{ x, y, z, yaw, a, pl, car }` 0.1초마다(바뀌었을 때만, 아니면 2초마다) · `a`: idle·walk·run·air·sit · `pl`: world·boat·train·tour·shop:가게·mini:게임 · `car`: 내 차 자리 `{ x, z, h, d(타는 중) }` 또는 `null` |
| → 서버 | `vehicle` | `{ id }` 내 AI 차 자산 id (`null` = 기본 차). 서버가 로그인 회원 소유 · 서울섬 활성 차량 · ACTIVE 인지 DB로 확인. 아니면 보낸 사람에게만 `denied` |
| → 서버 | `chat` | `{ text }` 80자까지, 0.5초에 한 번 |
| → 서버 | `emote` | `{ e }` wave·heart·laugh·wow |
| → 서버 | `look` | 모습이 바뀜 (저장된 주민은 서버가 DB에서 다시 읽음) |
| ← 서버 | `welcome` | `{ you, name, now, max, players: [주민], chat: [최근 채팅], vehicle, rt?, v? }` (`v:2` = 이 접속은 바이너리 v2) · 주민 = `{ id, s, …위치, car, name, look, m, v, aw? }` (`s`: 섬 안 짧은 번호) (`id`: 공개 번호 — 회원은 늘 같고 손님은 `rt` 로 이어짐 · `aw`: 자리 비움) (`m`: 로그인 회원의 전체 닉네임, 손님이면 `null` → 폰에서 친구 신청 · 찾아가기) |
| ← 서버 | `join` · `leave` | `{ p: 주민, q? }` · `{ id, q? }` (leave 면 그 주민의 차도 지움 · `q`: 알림 없이 목록만 — 배포 전환 뒤 다시 붙음 · 자리 비움 정리) |
| ← 서버 | `away` · `reconnect` | `{ id, on }` 그 주민 💤 · `{ in }` 배포 전환: `in` ms 뒤 조용히 다시 붙기 |
| ← 서버 | `state` | `{ ps: [{ id, x, y, z, yaw, a, pl, car, hz? }] }` — 거리로 거르기: 80m 안은 0.1초마다, 200m 안은 0.5초마다(`hz:2`), 더 멀면 안 옴 · 같은 실내 장소끼리만 |
| ← 서버 | `pl` | `{ ps: [{ id, pl, on }] }` — v2 접속에만: 장소 · 동승이 바뀐 주민 (같은 tick 의 바이너리 state 보다 먼저) |
| ← 서버 | `roster` | `{ ps: [{ id, x, z, pl, c?: [x, z, h] }] }` — 5초마다, 나에게 먼 주민의 대강 자리 (화면은 사람을 숨기고 미니맵 · 목록만) |
| ← 서버 | `vehicle` | `{ id, v }` 주민이 탈 차가 바뀜 · `v` = `{ id, glb, tpl }` 또는 `null`(기본 차). `glb` 는 보낼 때마다 새로 서명한 주소, 검사 통과 모델이 아니면 `null`(기본 차 모양) |
| ← 서버 | `denied` | `{ what: vehicle, reason: not-owner·login·busy·invalid }` 차 바꿈 거절 (예전 차 유지) |
| ← 서버 | `chat` · `emote` · `look` | `{ id, name, text, at }` · `{ id, e }` · `{ id, look }` |
| ← 서버 | `bye` | `{ reason: duplicate·full·maintenance·banned·away, message }` 다음 연결 끊김 (`away`: 자리 비움이 길어 정리 — 탭이 보이면 다시 들어옴) |
| ← 서버 | `friend` | `{ kind: request·accept·remove, from: { playerId, nickname } }` 📱 친구 신청·수락·끊기 (그 회원에게만, 저장이 커밋된 뒤) |
| ← 서버 | `mail` | `{ mail: { id, kind, title, body, data, at, read } }` 📱 새 메일 (그 회원에게만, 저장이 커밋된 뒤). 목록·읽음은 REST `/api/v1/me/mail` |
| ← 서버 | `dm` | `{ from: { playerId, nickname }, msg: { id, mine, text, at } }` 📱 1:1 메시지 (받는 회원에게만). 친구·메시지 자체는 REST `/api/v1/me/friends` · `/api/v1/me/messages/{playerId}` |

바이너리 v2 (서버 다듬기 S6, [설계 B-2 · B-3](docs/designs/server-scale-and-admin.md)): `hello` 에 `v:2` 를 실은 접속에는 `state` 를 **바이너리 프레임**으로 보내요
(주민마다 짧은 번호 2B · 표시 1B · x·z int16 0.02m · y 1B 0.25m · yaw 1B · 상태 1B · 차 5B, 받는 사람이 이미 가진 값과 같은 칸은 뺌). 그 접속은 `move` 도 바이너리 9B(차 14B)로 보내고, 장소가 바뀐 한 번만 JSON `move`.
모양은 `backend/.../island/IslandWire.java` · `frontend/src/game/netWire.js` 머리말. JSON(v1) 접속과 한 섬에서 섞여도 서로 보여요. 끄기: 서버 `ISLAND_PROTO_V2=false`(모두 JSON) · 브라우저 하나만 `localStorage['seoulisland.proto']='1'`.

접속 안정 (서버 다듬기 S1, [설계 A장](docs/designs/server-scale-and-admin.md)): 서버가 15초마다 WS ping 을 보내고 pong 으로도 살아 있음을 봐요 (탭이 뒤에 있어도).
메시지도 pong 도 45초 없으면 소켓을 닫지만, 소켓이 끊겨도 **20초 동안은 그 자리에 남겨** 두고 그 안에 다시 붙으면 같은 번호로 이어 붙어요 (다른 사람에게 입장 · 퇴장 알림 없음).
탭을 숨긴 채 10분이 지나면 조용히 정리해요. 보내기는 접속마다의 줄로 따로 해서 받기가 느린 접속 하나가 섬 전체를 멈추지 않아요 (위치는 최신 하나만 남기고, 사건 메시지가 200개 넘게 밀리면 그 접속만 닫음).
브라우저는 끊기면 0.3초 뒤 한 번, 그다음 1·2·4…최대 15초 간격으로 다시 접속해요. 값은 `app.island.*` (`ISLAND_LEAVE_GRACE` · `ISLAND_AWAY_CLEANUP` · `ISLAND_PING_INTERVAL` · `ISLAND_TIMEOUT`), 공개 번호 서명 비밀은 `ISLAND_RESUME_SECRET` (blue/green 이 같은 값).

## 배포

- 백엔드: `SPRING_PROFILES_ACTIVE=prod` + `DB_URL`·`DB_USERNAME`·`DB_PASSWORD`(PostgreSQL), `STORAGE_*`(Object Storage), `APP_CORS_ORIGINS`(프론트 주소 — WebSocket 접속과 쿠키도 이 주소만 허용), `ISLAND_MAX_PLAYERS`. AI Worker 를 붙이면 `WORKER_CREDENTIALS` 도 필요해요. 전체 목록은 위 [환경 변수](#환경-변수) 표 참고
- 스키마는 배포할 때 Flyway 가 적용해요. 이미 적용된 마이그레이션 파일은 고치지 말고 새 파일을 추가하세요. 버전은 번호가 아니라 UTC 타임스탬프예요 — `./scripts/new-migration.sh <설명>` ([docs/db/README.md](docs/db/README.md#마이그레이션-버전-규칙))
- 프론트: `VITE_API_BASE=https://백엔드주소 npm run build` → `frontend/dist/`를 정적 호스팅. WebSocket은 같은 주소의 `/ws/island`로 가요 (따로 두려면 `VITE_WS_BASE`)
- nginx 같은 프록시 뒤에 두면 `/ws/` 경로에 WebSocket 업그레이드(`Upgrade`·`Connection` 헤더)를 넘기고 `proxy_read_timeout` · `proxy_send_timeout` 을 넉넉히 (견본: [deploy/nginx/seoulisland-ws.conf.sample](deploy/nginx/seoulisland-ws.conf.sample))
- 브라우저는 그림을 presigned URL 로 Object Storage 에 **직접** 올려요. 그래서 `STORAGE_PUBLIC_ENDPOINT` 는 브라우저가 닿는 **https** 주소여야 해요 (http 면 mixed content, 기본값 `localhost:9000` 이면 사용자 PC 로 감 → 저장이 "연결이 끊겼어요"로 실패). 운영은 nginx 가 `/storage/` 를 스토리지로 넘기고 `STORAGE_PUBLIC_ENDPOINT=https://<도메인>/storage` 로 둬요. 도메인을 추가하면 그 server 블록에도 같은 location 을 넣어 주세요

  ```nginx
  location /storage/ {
      proxy_pass http://127.0.0.1:9000/;   # Object Storage (s3mock)
      proxy_set_header Host $host;
      client_max_body_size 64m;
  }
  ```

  > 앞의 `/storage` 를 떼고 넘기므로 서명을 검사하지 않는 s3mock 에서만 맞아요. 진짜 S3·MinIO 로 바꾸면 스토리지 전용 서브도메인을 쓰세요
- LLM NPC(김싸피 · 몽실 사장)는 운영에서 GPU PC 의 [npc-relay](npc-relay/README.md) 가 `/api/internal/v1/npc-llm/` 로 질문을 가져가 답해요. nginx 가 이미 넘기는 `/api/` 아래라서 nginx 를 따로 고칠 필요가 없어요 (`/internal/` 은 운영 nginx 가 안 넘겨서 405 → NPC 가 "깜빡 졸았어" 고정 대사만 하던 문제, 2026-10-22). 인증은 worker 자격(`WORKER_CREDENTIALS`)만 통과해요
- 섬 상태는 서버 메모리에 있어서 백엔드는 **한 대**로 띄워야 해요 (여러 대면 서로 다른 섬이 됨)

> 레거시 `/api` 데모는 아직 비밀번호 없이 이름으로만 구분해요. 새 기능은 전부 세션 로그인을 쓰는 `/api/v1` 에 만들고, 프론트 전환이 끝나면 레거시 경로를 걷어내요.

## 출처

서울 맵 데이터·명소 배치·미니게임은 [openworld-seoul---demo](https://github.com/ekdudzkd/openworld-seoul---demo)(도트 서울)에서 가져와 서울섬 그림체로 바꿨어요.
