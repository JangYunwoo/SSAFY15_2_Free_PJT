# 서대문형무소 내부 맵

제공된 사진 세 장의 복도·복층 난간·목재 지붕 트러스·좁은 목재 독방 전시물을 바탕으로 만든 게임용 내부입니다. 실제 건물의 실측 평면이 아니라 게임용으로 보완한 배치입니다.

## 구성

- 1층과 2층에 각 14실, 총 28개 감방.
- 5m 폭 중앙 복도, 양쪽 1.3m 폭 2층 보행로, 전후 연결 통로.
- 24단 중앙 계단: 단높이 0.15m, 단너비 0.30m, 층고 3.6m.
- 철제 난간, 목재 트러스, 채광창, 매달린 조명.
- 좁은 목재 전시 칸 3개. 인물·잔혹한 장면 없이 구조물만 구성.
- 감방문 28개와 전시물 문 3개가 각각 경첩 피벗을 유지한 단일 메시입니다.

## 파일

`sources/seodaemun_prison_interior.blend`는 편집 가능한 원본입니다. `exports/seodaemun_prison_interior.glb`는 텍스처를 내장한 게임 모델이며 스튜디오 카메라와 조명은 제외했습니다.

`exports/seodaemun_prison_interior.navigation.json`에는 방·문·경첩 좌표, 문 개방 각도, 정적 박스 충돌체 제안, 층별 경유점과 계단 치수가 들어 있습니다. 이것은 실제 엔진에 설치된 물리나 구워진 내비게이션 메시가 아닙니다.

렌더는 같은 이름의 `_hero`(1층), `_upper`(2층), `_overview`(단면), `_exhibit`(목재 전시물), `_viewer`(실시간 화면) PNG입니다.

## 문 조작

GLB에서 문 이름은 `DOOR_CELL_1L01` 등이며 전시물 문은 `DOOR_EXHIBIT_1`~`3`입니다. JSON의 `doors[].id`와 정확히 대응합니다. 문 메시 원점이 경첩이고 GLB의 회전축은 로컬 Y입니다. `closed_angle`, `open_angle`, `initial_angle`은 라디안입니다.

```js
const leaf = model.getObjectByName(door.id);
leaf.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), door.open_angle);
```

문 피벗을 보존하려면 이 메시들을 건물 정적 메시와 합치지 마세요. 열린 문 상태의 감방은 층마다 양쪽 첫 번째·네 번째 방이며, 나머지는 닫혀 있습니다. 게임 런타임에서 문 콜라이더도 회전에 맞춰 갱신해야 합니다.

## 시점과 모듈

뷰어에서 **전체 단면 / 1층 복도 / 2층 보행로 / 목재 전시물** 시점을 전환하고 **문 모두 열기·닫기**를 시험할 수 있습니다. 전체 단면에서는 `ROOF`, `OUTER_WALLS`, `SKYLIGHTS`, `TRUSSES` 그룹을 숨깁니다. 내부 시점에서는 복원합니다.

나머지 그룹은 `FLOORS`, `CELL_WALLS`, `CELL_INTERIORS`, `WALKWAYS`, `RAILINGS`, `STAIRS`, `FIXTURES`, `EXHIBIT`입니다. GLB 정면은 +Z, 위는 +Y이며 1 단위는 1m입니다. Blender에서는 정면 -Y, 위 +Z입니다.

바닥 중심 좌표와 경유점은 캐릭터 발 위치입니다. 플레이어 높이를 추가해 사용하세요. 계단에는 경사면 충돌체 또는 계단 오르기 컨트롤러를 사용하고, 상층 보행은 높이를 고려해야 합니다. 검증된 정적 경유점 외의 임의 경로·문 회전 중 충돌·실제 게임 배치는 별도 통합 작업입니다.

## 재생성

Blender 5.2에서 `--background --python scripts/build_prison_interior.py`를 실행합니다. `build_assets.py`가 같은 폴더에 있어야 합니다. `-- --draft`를 붙이면 빠른 복도 렌더만 만듭니다. 벽·바닥·목재 텍스처는 직접 생성했으며 제공 사진을 텍스처로 붙이지 않았습니다.
