# Urban Corner Clinic

> 파일 경로는 `assets/seoul-buildings/` 기준이며, 실행 명령은 프로젝트 루트에서 사용한다.

첨부한 강남서연성형외과 건물 사진을 바탕으로 제작한 반실사·미니어처 건물이다.
흰색 층별 띠, 통유리 코너 로비, 세로 간판, 측면 간판, 유리 테라스,
높은 옥상 철제 스크린과 사선 지지대를 표현했다.
사진에 보이지 않는 후면은 같은 건축 스타일로 보완했다.

## 납품 파일

- `sources/urban_corner_clinic.blend`: 부품·컬렉션과 렌더 카메라를 유지한 편집 원본.
- `exports/urban_corner_clinic.glb`: 외부 파일 의존성이 없는 게임용 glTF 2.0.
- `exports/urban_corner_clinic.json`: 실제 삼각형 수, 치수, 메시 수와 파일 크기.
- `renders/urban_corner_clinic_hero.png`: 전면 렌더.
- `renders/urban_corner_clinic_rear.png`: 후면 확인 렌더.
- `scripts/build_corner_clinic.py`, `scripts/build_assets.py`: 재생성 스크립트.

GLB는 1,436,964바이트(1.37MiB), 삼각형 25,934개, 메시 36개다.
실제 Blender 재수입 후 삼각형 수 일치, 유한 좌표, 단위 스케일,
면적 0 삼각형 0개, 유리 2종의 알파 블렌딩을 확인했다.
Three.js 뷰어에서 모델과 한글 간판을 확인했으며, 높은 옥상 구조까지
전체가 들어오도록 초기 카메라를 맞췄다.

## 게임 적용

1 단위는 1m. 부지는 약 13.4×10.5m, 건물은 약 11×6.8m이며,
옥상 스크린까지 약 14.7m 높이다. 실측 치수가 아닌 게임용 비례다.
원점은 건물 중심 지면, Blender Z-up/정면 -Y, GLB Y-up/정면 +Z.
부지 하단은 -0.35m다.

GLB 메시 이름의 컬렉션 부분으로 구성요소를 구분할 수 있다.
`BRANDING`은 간판, `ROOF_SCREEN`은 옥상 철제 구조,
`GLAZING`은 유리와 창틀, `INTERIOR`는 장식 가구·식물,
`SITE`는 포장 부지다. 간판의 한글은 메시로 변환했으므로 별도 폰트 설치가 필요 없다.

유리는 알파 블렌딩 PBR 재질이다. Three.js에서 투명 재질 메시의
`castShadow`를 끄면 불투명한 그림자를 피할 수 있다.
실내는 외부에서 보이는 장식용이며, 플레이 가능한 실내 동선,
작동하는 문, 물리 충돌체, LOD는 포함하지 않는다.
게임에서는 강남구 기존 성형외과 위치에 1개 배치했으며 기존 성형외과 내부 입장을 유지한다.

## 재생성

`scripts/`에 있는 생성 스크립트를 실행한다.
재생성 시 한글 글자 생성을 위해 Windows 맑은 고딕 Bold를 사용한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_corner_clinic.py
```

`-- --draft`를 덧붙이면 확인용 저해상도 렌더만 생성한다.
컬렉션 뷰어에서 `?asset=urban_corner_clinic`으로 바로 선택할 수 있다.
