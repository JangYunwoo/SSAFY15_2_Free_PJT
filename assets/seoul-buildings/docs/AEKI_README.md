# AEKI Furniture Store

> 파일 경로는 `assets/seoul-buildings/` 기준이며, 실행 명령은 프로젝트 루트에서 사용한다.

첨부한 대형 가구 매장 사진을 참고한 반실사·미니어처 건물이다.
모든 브랜드 글자는 요청한 **AEKI**로 제작했다.
정면·측면·캐노피·깃발 2개·안내 표지·로비 데스크의 7개 표기를 포함한다.
원본 사진의 로고나 사진 텍스처를 모델에 사용하지 않는다.

## 파일

- `sources/aeki_furniture_store.blend`: 개별 부품·컬렉션, 재질, 렌더 카메라와 조명을 유지한 원본.
- `exports/aeki_furniture_store.glb`: 표준 PBR, 외부 파일 의존성 없는 게임용 모델.
- `exports/aeki_furniture_store.json`: 실제 삼각형 수, 메시 수, 크기와 치수.
- `renders/aeki_furniture_store_hero.png`: 전면 1400×1100 렌더.
- `renders/aeki_furniture_store_rear.png`: 후면 확인 렌더.
- `scripts/build_aeki_store.py`, `scripts/build_assets.py`: 재생성 스크립트.

GLB는 1,109,744바이트(1.06MiB), 삼각형 18,590개, 메시 40개다.
Blender 재수입 후 삼각형 수 일치, 유한 좌표·단위 스케일,
면적 0 삼각형 0개, 내장 사진 텍스처 없음 및 투명 유리를 검사했다.
브라우저에서 실제 모델 표시도 확인했다.

## 구성

파란 골강판 외벽, 노란 입구, 유리 코너 현관, 긴 캐노피,
볼라드, 쇼핑카트, 깃발, 주차 구획, 횡단보도, 조경,
옥상 환기 설비와 후면 하역 셔터를 포함한다.
사진에 없는 면은 같은 건축 스타일로 보완했다.

단위는 1m. 부지 약 48×40m, 건물 약 36×20m, 높이 약 10.5m다.
실측 건물을 그대로 재현한 치수가 아닌 게임용 축약 비례다.
건물 중심 지면이 원점이며 부지는 Y=-4m에 중심을 둔다.
Blender Z-up/정면 -Y, GLB Y-up/정면 +Z, 부지 하단 -0.42m.

`BRANDING` 그룹은 외부 간판과 깃발, `SITE`는 부지·주차장,
`SITE_DETAILS`는 카트·볼라드·조명, `INTERIOR`는 장식 실내다.
실내 데스크의 AEKI 글자는 `INTERIOR`에 있다.
브랜드 글자는 메시로 변환했으므로 GLB 및 Blender 원본을 여는 데 폰트가 필요 없다.

현관은 알파 투명 유리다. Three.js에서는 투명 재질 메시의
`castShadow`를 끄면 불투명한 그림자를 피할 수 있다.
작동하는 문, 주행·이동 가능한 실내, 물리 충돌체, LOD는 포함하지 않는다.
이 AEKI 에셋은 게임 월드에 자동 배치하지 않았다.

## 재생성

두 Python 파일을 같은 폴더에 두고 실행한다.
스크립트 재생성에는 Windows Arial Bold가 필요하다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_aeki_store.py
```

`-- --draft`를 붙이면 확인용 렌더만 만든다.
컬렉션 뷰어에서는 `?asset=aeki_furniture_store`로 바로 선택한다.
