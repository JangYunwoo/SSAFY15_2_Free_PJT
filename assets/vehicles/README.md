# 무상표 컴팩트 해치백

사진 4장을 참고한 아이보리색 5도어 해치백입니다. 기존 서울섬 에셋과 같은 깔끔한 반실사·미니어처 방향으로 제작했습니다. 로고, 차명, 휠 중앙 상표, 실제 번호판 문자는 넣지 않았습니다. 제조사 CAD를 복제한 모델이 아니며 치수는 게임용 근사치입니다.

## 파일

- `sources/compact_hatchback.blend`: 수정 가능한 Blender 원본과 스튜디오
- `exports/compact_hatchback.glb`: 게임용 모델, 스튜디오·카메라 제외
- `exports/compact_hatchback.json`: 치수, 삼각형 수, 바퀴 및 라이트 노드 정보
- `renders/compact_hatchback_{hero,rear,side,lights}.png`: 검토 렌더
- `reports/validation.json`: 별도 Blender 프로세스에서 GLB를 다시 불러와 검사한 결과
- `packages/compact-hatchback-kit.zip`: 위 모델과 문서·제작 스크립트 패키지

## 미리보기

저장소 루트에서 `node assets/vehicles/serve.mjs` 실행 후 `http://127.0.0.1:4190`에 접속합니다. 프로젝트에 이미 설치된 `frontend/node_modules/three`를 사용합니다. 바퀴 회전·앞바퀴 조향·라이트·브레이크·후진등·좌우 방향지시등을 직접 확인할 수 있습니다. 모델 자체에는 애니메이션 클립이 없습니다.

## 바퀴 구조

```text
Vehicle_Root
├─ Body / Glazing / Fascia
├─ Steer_FL
│  └─ Wheel_FL
├─ Steer_FR
│  └─ Wheel_FR
├─ Wheel_RL
├─ Wheel_RR
└─ Light_* (각 조명 그룹)
```

각 `Wheel_*` 아래의 `GEO_Wheel_*`에는 타이어·휠·허브가 포함됩니다. `Wheel_*`를 회전시키면 타이어와 휠이 함께 굴러갑니다. 앞바퀴 조향은 `Steer_*`에, 바퀴 회전은 자식 `Wheel_*`에 적용합니다. 별도 아마추어는 필요 없습니다. L/R은 운전자 기준입니다.

| 항목 | Blender | GLB / Three.js |
|---|---|---|
| 전방 | -Y | +Z |
| 위 | +Z | +Y |
| 운전자 왼쪽 | +X | +X |
| 바퀴 회전축 | 로컬 X | 로컬 X |
| 조향축 | 로컬 Z | 로컬 Y |
| 바퀴 반지름 | 0.291 m | 0.291 m |

원점은 차량 중앙의 지면 높이입니다. 단위는 미터입니다. GLB 좌표계에서 +Z로 이동할 때 바퀴 각도를 +X 방향으로 누적합니다. 전진 거리 `d`에 대해 `angle += d / 0.291`로 계산할 수 있습니다. 차량을 전체 축소했다면 반지름에도 같은 배율을 적용합니다.

```js
const wheel = car.getObjectByName('Wheel_FL');
const steering = car.getObjectByName('Steer_FL');
wheel.rotation.x += speedMetersPerSecond * deltaSeconds / 0.291;
steering.rotation.y = steerRadians;
```

## 라이트

| 그룹 | 노드 / 재질 접미사 |
|---|---|
| 전조등 | `Headlight_L`, `Headlight_R` |
| 주간등 | `DRL_L`, `DRL_R` |
| 후미등 | `Tail_L`, `Tail_R`, `Tail_Center` |
| 브레이크등 | `Brake_L`, `Brake_R`, `Brake_Center` |
| 앞 방향지시등 | `Indicator_Front_L`, `Indicator_Front_R` |
| 뒤 방향지시등 | `Indicator_Rear_L`, `Indicator_Rear_R` |
| 후진등 | `Reverse_L`, `Reverse_R` |

예: 그룹 노드 `Light_Headlight_L`, 메시 `GEO_Light_Headlight_L`, 재질 `MAT-Headlight_L`. 총 16개 조명 그룹이 각각 독립된 재질을 갖습니다. 초기 emission은 0입니다. 런타임에서 재질의 발광색과 세기를 설정합니다.

```js
const node = car.getObjectByName('Light_Headlight_L');
node.traverse(o => {
  if (!o.isMesh) return;
  for (const mat of [o.material].flat()) {
    mat.emissive.copy(mat.color);
    mat.emissiveIntensity = headlightsOn ? 5 : 0;
  }
});
```

차량 인스턴스를 여러 개 생성하고 각각 다른 불빛을 켜려면 재질도 인스턴스별로 `clone()` 해야 합니다. 렌즈 발광은 도로를 비추는 조명과 다릅니다. 실제 야간 주행에는 게임 엔진의 SpotLight 또는 전용 조명 효과를 연결하세요. 빛 번짐은 엔진의 bloom 설정에 따릅니다.

## 포함 범위

문·창문은 차체 외형용이며 개폐하지 않습니다. 유리는 불투명 틴트 재질입니다. 물리·충돌체·서스펜션·주행 제어·실제 도로 조명은 이 에셋에 포함하지 않았습니다. 게임 맵이나 기존 차량 코드는 변경하지 않았습니다.

## 재생성

Blender 5.2에서 `scripts/build_compact_hatchback.py`를 실행합니다. 기존 `../seoul-buildings/scripts/build_assets.py`의 기본 모델링 유틸리티를 재사용합니다. 패키지에는 같은 상대 경로의 헬퍼 복사본도 포함됩니다. 건물용 메시 병합 내보내기를 쓰지 않고 차량 계층을 유지하는 별도 내보내기를 사용합니다.

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/vehicles/scripts/build_compact_hatchback.py
& 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/vehicles/scripts/validate_compact_hatchback.py
```
