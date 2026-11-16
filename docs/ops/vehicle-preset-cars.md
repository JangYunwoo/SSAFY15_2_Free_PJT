# 그림 모드 미리 만든 차 + 부위별 색 (1116)

그림 모드(GAME_DESIGN)에서 그림을 넣으면 AI(2D · 3D)를 쓰지 않는다.
서버가 작업을 맡아 약 5초 뒤 미리 넣어 둔 차 8대 중 하나로 끝낸다. 같은 그림(입력 파일)이면 늘 같은 차다.
결과 화면 · 내 차 편집에서 부위(차체 · 보조색 · 장식 · 앞등 · 뒷등)를 눌러 색만 바꿀 수 있다. 유리 · 바퀴는 그대로다.

## 설정

| 환경 변수 | 기본 | 뜻 |
|---|---|---|
| `VEHICLE_PRESET_ENABLED` | `true` | 끄면 예전처럼 GPU worker 가 만든다. 새 부위 색 변경만 막고, 저장된 색은 그대로 보인다. 이미 서버가 맡은 작업은 끝까지 마친다 |
| `VEHICLE_PRESET_DELAY_MS` | `5000` | 기다리는 시간 |

부위 색 저장은 기존 외형 편집과 같이 `VEHICLE_APPEARANCE_CHAT_ENABLED` 도 켜져 있어야 한다.

## 차 파일 바꾸기

원본: `assets/agent-cars/3d/0X_*.preview.glb` (바퀴 붙은 보기용, 바닥 y=0) + `renders/0X_*_q34.png` (썸네일)

```
python scripts/build-vehicle-presets.py assets/agent-cars/3d
```

결과: `backend/src/main/resources/vehicle-presets/{id}.glb · {id}.png · catalog.json`.
재질 이름이 곧 부위다 (`body · secondary · trim · light-head · light-tail`). 장면 extras 에 `seoulislandVehicle.body = 'preset'` 을 적는다.

## 저장 모양

- 외형: `paint.primary` = 차체, `paint.parts = { secondary | trim | light-head | light-tail : "#RRGGBB" }`
- 능력: `{ "primaryPaint": "material-slot-v1", "slots": [...] }` (검사 보고서 → 저장 때 vehicle_instances 로)
- 섬 소켓 짧은 외형: `c` = parts

## 동작 확인

- 작업: `generation_jobs.leased_by = 'server-vehicle-preset'` 이면 서버가 맡은 작업
- 결과: `generation_artifacts.validation_report_json->'generation'->>'preset'` 이 고른 차

## 되돌리기

`VEHICLE_PRESET_ENABLED=false` 로 재기동. 이미 만든 차와 부위 색은 그대로 남고 보인다.
