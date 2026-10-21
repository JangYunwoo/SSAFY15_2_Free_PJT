# 노량진 수산시장 내부 맵

첨부 사진의 황토색 바닥, 파란 수조와 판매대, 보라색 매장 간판,
스티로폼 상자, 노출 배관과 복층 유리 난간을 반영한 게임용 내부 맵이다.
사진에 없는 배치와 점포명은 새로 디자인했다. 사람·전화번호·워터마크는 사용하지 않았다.

## 구성

- 32×30m 실내, 지상 판매대 12곳과 후면 서비스 카운터.
- 중앙 약 5.6m 통로, 점포 열 사이 약 1.7m, 행 사이 약 2.2m 통로.
- 파란 유리 수조, 생선·꽃게 진열, 얼음 트레이, 세척 대야와 작업 의자.
- 지면 높이 0m, 후면 복층 통로 4.23m, 우측 계단 폭 1.8m.
- 벽 일부와 천장을 덜어내 위에서 내부를 볼 수 있는 구조.
- GLB는 시각 메시이며 충돌·상호작용 데이터는 별도 JSON으로 제공한다.

## 파일

GLB는 5,573,584바이트(5.32 MiB), 삼각형 95,024개, 메시 223개다.
판매대별 편집·표시 제어를 위해 그룹을 유지했다. 외부 이미지·폰트 의존성이 없다.
Blender 재수입 검사에서 삼각형 수 일치, 유한 좌표, 단위 스케일, 면적 0 삼각형 0개를 확인했다.

- `sources/noryangjin_market_interior.blend`: 편집 가능한 원본과 렌더 조명.
- `exports/noryangjin_market_interior.glb`: 게임용 시각 모델.
- `exports/noryangjin_market_interior.json`: 실제 크기·삼각형 수.
- `exports/noryangjin_market_interior.navigation.json`: 충돌 AABB, 입구, 출구,
  점포 접근 좌표 12곳, 바닥·복층 범위, 계단 경사 충돌 영역.
- `renders/noryangjin_market_interior_hero.png`: 전체 사선 뷰.
- `renders/noryangjin_market_interior_aisle.png`: 중앙 통로 뷰.
- `renders/noryangjin_market_interior_plan.png`: 위에서 본 배치도.
- `reports/market-interior-navigation.json`: 지상 동선 검증 결과.

## 게임 적용

단위 1m, Blender Z-up이며 GLB와 navigation JSON은 Y-up이다.
좌표 변환은 `(Blender x,y,z) → (GLB x,z,-y)`이다.
GLB 원점은 바닥 중심, 스폰 좌표는 `[0,0,13.5]`이다.
navigation JSON의 `center`와 `size`는 `[X,Y,Z]`, 범위의 `min_xz`와 `max_xz`는 `[X,Z]`다.

충돌체는 엔진에서 JSON을 읽어 생성해야 한다. 점포 12곳의 충돌 영역은
작업 공간까지 막는 보수적인 직육면체다. 출구는 트리거로 연결하고,
`interaction_points`는 상점 대화·구매 기능의 접근 위치로 쓸 수 있다.
상점 기능과 NPC, 기존 게임의 입장 연결은 이 패키지에 포함하지 않았다.

계단은 `stair_ramp` 범위에서 Z 방향으로 높이를 보간해 이동시키거나 엔진의
경사 충돌체로 구현한다. `stair-footprint`는 지상 길찾기에서 계단 밑으로 진입하지
않도록 하는 영역이므로 경사 충돌을 사용할 때 중복해서 고체 박스로 만들지 않는다.
`blocks_ground_navigation`은 지상 2D 탐색용 표시이며 3D 충돌 여부의 스위치가 아니다.
복층 바닥·난간은 높이를 고려한 별도 충돌 처리가 필요하다.

반지름 0.35m 캐릭터 기준 0.2m 격자에서 스폰 → 점포 접근점 12곳과 계단 앞까지
장애물 회피 경로를 검사했다. 복층 물리와 게임 런타임 이동은 별도 엔진 검증 대상이다.

`STALL_01`~`STALL_12`는 개별 판매대, `STRUCTURE`는 구조물,
`STAIRS`는 계단, `OVERHEAD`는 배관·조명, `FLOOR`는 바닥이다.
간판 글자는 메시로 변환해 사용 시 폰트가 필요 없다.
수조·난간 유리는 알파 블렌딩 재질이며 물과 생선은 장식 메시다.

## 재생성

폴더 구조를 유지한 상태에서 프로젝트 루트에서 실행한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_market_interior.py
```

재생성에는 Windows 맑은 고딕 Bold가 필요하다. `-- --draft`는 상세 초안,
`-- --blockout`은 비례와 통로 배치 확인 렌더다.
