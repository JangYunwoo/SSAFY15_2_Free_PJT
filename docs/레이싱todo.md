# 레이싱 TODO — F1 처럼 사실적으로

> 한 줄: F1 레포(`C:\f1`, github.com/jngbnss/f1)의 엔진 소리 · 추격 카메라 · 타이어 자국 · 기어/RPM 계기판부터 넣고,
> 그다음 실사 트랙 → 진짜 타이어 물리 순서로 바꿔 "아케이드 느낌"을 없앤다.
>
> 대상: 카트 레이싱(`frontend/src/game/minigames/kart*.js`) · 도로 레이스(`frontend/src/game/roadRace*.js`, 섬 차 `car.js`)

## 지금 왜 아케이드 같은가

| 어디 | 지금 | F1 레포 |
|---|---|---|
| 카트 물리 (`kartPhysics.js`) | 핸들 = 바로 회전(요 각속도 직접), 타이어 · 무게 이동 없음, 드리프트는 정해진 동작 재생, 부스트 패드 · 아이템 | 바퀴마다 Pacejka 타이어 · 하중 이동 · 마찰 타원 · 출력 곡선 · 공기 저항 |
| 섬 차 (`car.js`) | 옆으로 미끄러짐 없음, 늘 앞으로만 감, Shift 터보 ×2.5 | 위와 같음 |
| 속도 표시 | 실제 속도 ×9 (`KMH_PER_MPS = 9`) | 실제 km/h · 기어 · RPM |
| 소리 | 엔진 소리 없음 (`sfx.js` 삐 소리뿐) | 회전수 따라 피치가 바뀌는 엔진 · 타이어 끽 · 바람 |
| 카메라 | 위치 스프링으로 따라감, 고정 FOV | 차 방향만 부드럽게 따라가는 추격 카메라 · 속도 따라 FOV · 운전석 시점 |
| 화면 | 툰 재질 · 꼭짓점 색 트랙 · 공 모양 연기 | PBR 아스팔트 · F1 연석 · 자갈 · HDRI 하늘 · 스키드 자국 · 타이어 연기 |

## 1단계 — 보이고 들리는 것 (서버 · 기록 영향 없음) ⭐ 먼저

- [ ] **엔진 소리**: F1 `audio/EngineSound.ts` → JS 포팅 (Web Audio, 샘플 `public/audio/engine_loop.wav` CC0 + 합성)
  - 입력 `{ rpmRatio, throttle, speed, slip, shifting }` · 다른 카트/주민 차는 가벼운 `EngineVoice`
  - `public/audio/b206/*` 는 재배포 불가 → 가져오지 않음
- [ ] **기어 · RPM**: `vehicle/Gearbox.ts` (자동 변속 · 소리와 HUD 용, 물리는 그대로)
- [ ] **추격 카메라**: `camera/FollowCamera.ts` — 차 방향만 따라가기(4.5/s) · 고정 거리 · 높이 스무딩 · FOV `62 + 8·r^1.5` · 충돌 흔들림
  - 카트 `CameraRig`(`kartPresentation.js`) · 섬 차 궤도 카메라(`engine.js`) 둘 다
- [ ] **스키드 자국 · 타이어 연기**: `render/SkidMarks.ts`(4000칸 링 버퍼 한 메시) · `render/TyreSmoke.ts`(InstancedMesh)
  - 지금 카트의 220개 판 · 공 40개를 바꿈. 미끄러짐 값은 당분간 `drift.slip·speed` 로
- [ ] **HUD**: 실제 km/h(×3.6, 표시만 · 서버 단위 그대로) · 기어 · RPM 막대 · 랩 CUR/LAST/BEST · 베스트 대비 델타(지금 게이트 구간 시간으로)
  - 카트 `KartHud` · 도로 레이스 `RoadRaceHud.jsx`

## 2단계 — 카트 트랙 실사화

- [ ] 트랙 리본에 UV(가로 m · 길이 방향 호 길이) → `MeshStandardMaterial` + Poly Haven CC0 텍스처(`asphalt_02` · `leafy_grass` · `gravelly_sand`)
- [ ] F1 식 연석(빨강 0xc8102e / 흰색 2.5m 간격 · 반지름 260m 미만 코너) · 바깥쪽 자갈
- [ ] 카트 씬에 들어갈 때만 ACES 톤매핑 · HDRI 환경광 · 안개 색, 나올 때 되돌림 (렌더러를 섬과 같이 씀)
- [ ] (고사양만) 후처리: `postprocessing` + `n8ao` 패키지 추가 필요
- 위험: 섬의 툰 그림체와 안 어울림 · 모바일 성능(픽셀 비율 ≤ 1.5) · 렌더러 상태가 섬으로 새는 것

## 3단계 — 카트 물리 교체 (확인받고 시작)

- [ ] 새 `kartDynamics.js`: 평면 3자유도(x, z, 요) — Pacejka `magicFormula`(B 10~15 정도로 낮춤) · 저속 안정 `cancel` 클램프 ·
      하중 이동(해석식) · 마찰 타원 · 정출력 구동 + `c·v²` 저항 · 브레이크 램프 · 속도 따라 줄어드는 조향각 · 요 = 앞뒤 타이어 토크
  - 카트 값: 약 160kg · 휠베이스 1.05m · 트레드 1.2m · 무게중심 0.25m · μ 1.2~1.4 · 다운포스 없음
- [ ] 드리프트 = 핸드브레이크로 뒷바퀴 그립 0.3 (자연스럽게 생기게) · 드리프트 부스트 · 패드는 제품 결정
- [ ] AI(`kartAI.js`) 다시 맞춤 (참고: F1 `race/AIDriver.ts`)
- **깨지는 것 · 지켜야 할 것**
  - `SIM_VERSION` 올림 → **예전 고스트 기록은 안 보임** · `kartPhysics` · `kartRace` · `kartAI` · `kartGhost` 테스트 기준 다시
  - 멀티 서버(`KartRoomMatch.java`) 속도 상한 **|v| ≤ 21 m/s** · 벽 안쪽 유지
  - 결과 검증(`KartRaceRules.java`): 최소 랩 시간 · 150초 안에 3랩
  - **보상 코인이 바뀜**: `ceil(150 − finishTime)` → 랩이 느려지면 코인이 줄어듦 (경제 확인 필요)

## 4단계 — 섬 차 · 도로 레이스에도 같은 물리

- [ ] `Car.update` 를 같은 모델로(60Hz 하위 스텝) · 타일 충돌(`fits()`) · 벽 미끄러짐은 그대로
- [ ] `vehicleModels` 성능 값(속도 · 가속 · 조향 · 제동) → 출력 · μ · 조향 · 브레이크로
- [ ] Shift 터보 ×2.5 → 출력 배수로
- [ ] `roadRaceCourse.js predictTime` · `roadRaceSession.courseAdvice` 다시 계산
- [ ] `shared/road-race-courses.json` 제한시간 · 구간 최저 시간(`maxWorldSpeed 45`) 다시 확인 (월드 단위 = m × 0.75)

## 출처 · 라이선스

- F1 레포 코드: jngbnss 레포 (라이선스 표기 없음 · 같은 작성자라 옮겨 씀)
- 엔진 샘플 · Poly Haven 텍스처 · HDRI(README 표에 있는 것): CC0 · `sky_2k.exr` · `syferfontein_6d_clear_puresky_2k.exr` 는 출처 확인 뒤 사용
- F1 차 GLB(Qvist_designs): CC-BY 4.0 · 트랙 중심선(TUMFTM): LGPL-3.0 · OSM: ODbL
