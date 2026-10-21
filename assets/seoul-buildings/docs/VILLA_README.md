# White Frame Salon

> 파일 경로는 `assets/seoul-buildings/` 기준이며, 실행 명령은 프로젝트 루트에서 사용한다.

사용자가 제공한 모던 미용실 사진을 참고한 반실사·미니어처 게임 건물이다.
에셋 파일명은 기존 `modern_white_villa`를 유지한다.
동일한 사진 2장이므로 하나의 에셋으로 제작했다.

## 파일

- `sources/modern_white_villa.blend`: 개별 부품, 재질, 컬렉션, 렌더 카메라·조명을 유지한 편집 원본.
- `exports/modern_white_villa.glb`: 게임용 삼각화 메시와 PBR 재질. 외부 파일 의존성 없음.
- `exports/modern_white_villa.json`: 실제 치수, 삼각형 수, 메시 수.
- `renders/modern_white_villa_hero.png`: 전면 1400×1100 렌더.
- `renders/modern_white_villa_rear.png`: 후면 확인 렌더.
- `renders/modern_white_villa_viewer.png`: 실제 GLB 브라우저 검수 화면.

GLB는 삼각형 13,814개, 메시 36개, 884,208바이트다.
Blender 재수입, 좌표·스케일, 면적 0 삼각형 검사와 투명 유리 알파 검사를 통과했다.

## 구성과 적용

흰색 외장, 긴 슬릿 창, 통유리 코너, 검은 발코니, 지붕 프레임,
계단·소파·주방·식탁, 테라스 라운저, 잔디와 디딤돌을 포함한다.
사진에 보이지 않는 후면과 측면은 같은 스타일로 보완했다.

단위는 1m이며 부지 23×18.5m, 건물 외곽 약 14.8×9.8m다.
원점은 건물 중앙 지면, Blender는 Z-up/정면 -Y, GLB는 Y-up/정면 +Z다.
부지 하단은 지면 아래 -0.42m이다.

GLB의 메시 이름은 `GEO-` 다음에 컬렉션 이름이 온다.
`SITE`, `SITE_DETAILS`는 부지·조경, `INTERIOR`는 가구,
`GLAZING`은 투명 유리와 창틀이다. 게임에서 그룹별로 숨기거나 교체할 수 있다.
투명 유리는 일반적인 glTF 알파 블렌딩을 사용한다. Three.js에서는
투명 재질 메시의 `castShadow`를 끄면 불투명한 유리 그림자를 피할 수 있다.

실측 복원 모델이 아니며, 실내는 외부에서 보이는 장식용이다.
작동하는 문, 플레이 가능한 실내 동선, 충돌체, LOD는 포함하지 않는다.
게임에서는 마포구 홍대 미용실 위치에 1개 배치했으며 기존 미용실 내부 입장과 이발소 기둥을 유지한다.

## 재생성

`scripts/`에 있는 생성 스크립트를 실행한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_modern_house.py
```

`-- --draft`를 덧붙이면 저해상도 확인 렌더만 생성한다.
기존 전체 컬렉션 뷰어에서는 `?asset=modern_white_villa`로 바로 선택할 수 있다.
