# 김싸피 차량 온보딩

`player_onboarding`은 시작·건너뛰기·완료 증거만 저장한다. 현재 단계는 생성 작업, 생성 자산, 서울섬 차량 선택 및 검증된 레이싱 결과에서 계산한다.

흐름은 `김싸피 시작 → AI 차량 생성/복구 → 저장 → seoul-island 장착 → 레이싱 센터 record 또는 ranked 완주`다. 레이싱 센터의 `default | drawn:<id>` 차량과 AI 생성 `owned_assets` 차량은 별도 자산이며, 같은 차량으로 안내하지 않는다.

API는 `GET|POST /api/v1/me/onboarding`, `/start`, `/skip`, `/restart`를 사용한다. 완료 전용 API는 없다. `RacingLeagueService`가 티켓·구간·시간을 검증하고 `racing_results`를 저장한 동일 트랜잭션 안에서 완료를 기록한다.

생성 대기는 기존 `garageJob` polling 및 `/generation-jobs/recoverable`만 사용한다. 온보딩 모듈은 로그인 계정 또는 김싸피 대화 시 snapshot을 읽고 생성 terminal, 저장, 장착, 레이스 저장 뒤 한 번 갱신하며 별도 polling을 만들지 않는다.

## 로컬 검증

PostgreSQL/Testcontainers와 Docker가 필요하다.

```text
cd backend
gradlew.bat test --tests "*OnboardingServiceTest"

cd frontend
node --test tests/npcOnboarding.test.js tests/tutorial.test.js tests/garageJob.test.js
npm.cmd run build
node scripts/smoke-npc-onboarding.mjs --headless
```

브라우저 E2E는 백엔드, 프런트엔드, QA PostgreSQL 및 fake generation worker를 함께 기동한 환경에서 실행한다. 실제 Hunyuan 호출은 CI에서 사용하지 않는다.
