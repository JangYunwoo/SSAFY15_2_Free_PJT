# 서울섬 건물 에셋

스타벅스 DT 3종, 한국은행 구 본관, 모던 주택, 도심 코너 상가를 참고한 게임용 건물 총 6종.
사용자가 선택한 **깔끔한 반실사·미니어처** 스타일로 Blender 5.2.2 LTS에서 제작했다.

| 에셋 | 특징 | 게임 모델 | Blender 원본 |
|---|---|---|---|
| Curve DT | 곡면 2층, 코너 유리, 벽돌, 옥상 테라스 | [GLB](exports/starbucks_curve_dt.glb) | [BLEND](exports/starbucks_curve_dt.blend) |
| Timber DT | 목재 루버 3층, 접힌 지붕, 외부 계단 | [GLB](exports/starbucks_timber_dt.glb) | [BLEND](exports/starbucks_timber_dt.blend) |
| Garden DT | 단층 정원형, 야외 좌석, 녹색 캐노피, 태양광 패널 | [GLB](exports/starbucks_garden_dt.glb) | [BLEND](exports/starbucks_garden_dt.blend) |
| Bank of Korea | 석조 외벽, 중앙 현관, 네 모서리 돔, 경사지붕 | [GLB](exports/bank_of_korea.glb) | [BLEND](exports/bank_of_korea.blend) |
| White Frame Villa | 흰색 박스 외장, 통유리, 검은 발코니, 실내 가구 | [GLB](exports/modern_white_villa.glb) | [BLEND](exports/modern_white_villa.blend) |
| Urban Corner Clinic | 세로 간판, 통유리 로비, 유리 테라스, 옥상 철제 스크린 | [GLB](exports/urban_corner_clinic.glb) | [BLEND](exports/urban_corner_clinic.blend) |

## 바로 보기

각 Blender 원본을 열거나 `renders/`의 PNG를 보면 된다.
실시간 3D 뷰어는 프로젝트 루트에서 아래 명령으로 실행한다.

```powershell
node assets/seoul-buildings/serve.mjs
```

기본 주소: <http://127.0.0.1:4186>. 이번 작업에서 열어 둔 뷰어는 <http://127.0.0.1:4187>.
뷰어는 프로젝트에 이미 설치된 `frontend/node_modules/three`를 사용한다.
회전·확대, 건물 전환, 부지/DT 시설/브랜드 표시 전환과 다운로드를 제공한다.
별도로 공유할 때에는 `exports/`의 GLB 파일만으로 모델과 재질을 전달할 수 있다.

## 게임에 넣기

- `.glb`: 표준 glTF 2.0 PBR, 텍스처 내장, 압축 디코더 불필요.
- 단위: 1m. Blender Z-up에서 GLB Y-up으로 변환했다. GLB 정면은 +Z.
- 원점: 건물 중심의 지면. 부지 하단은 -0.42m이며, 카페 부지 중심은 건물보다 X +1.5m 이동했다.
- `.blend`: 편집하기 쉽도록 개별 부품과 컬렉션을 유지한다.
- GLB: 같은 컬렉션·재질의 부품을 합쳐 메시 수를 줄였다. `STUDIO` 카메라·조명·배경 바닥은 제외했다.
- `BUILDING`, `BRANDING`, `SITE`, `SITE_DETAILS`, `DT_PROPS`를 메시 이름으로 구분할 수 있다.
- `GEO-SITE*` 메시를 숨기면 부지와 조경이 빠진다. `GEO-DT_PROPS*`는 게이트·키오스크·수령창구 등이다.
- 브랜드 재질 `logo`와 `BRANDING` 그룹은 별도로 바꿀 수 있다.
- DT 차로 폭은 3.3m, 게이트 하부 높이는 2.4m다.

Three.js 적용 예시:

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const { scene: building } = await new GLTFLoader().loadAsync('/models/starbucks_curve_dt.glb');
building.traverse(object => {
  if (!object.isMesh) return;
  object.castShadow = ![object.material].flat().some(material => material.transparent);
  object.receiveShadow = true;
});
scene.add(building);
```

유리의 반사를 보려면 게임 장면에 환경맵이나 적절한 조명을 설정한다.

## 표현 범위

사진 기반의 게임용 외관이다. 실측 복원이나 실제 지점의 정확한 평면도는 아니다.
보이지 않는 측면·후면은 같은 건축 언어로 보완했다. 로고는 사용자가 제공한 사진의 로고 부분을 UV 좌표로 참조하며, 원본 사진을 GLB와 BLEND 안에 내장했다.
간판 해상도는 제공된 사진의 로고 크기에 따른다.

카페와 은행의 유리는 불투명한 청록색 반사 재질이다. 주택과 코너 상가는 알파 투명 유리와 장식용 실내를 포함하며, `GLAZING`과 `INTERIOR` 그룹으로 구분한다.
실내 이동 공간, 작동하는 문, 물리 충돌체, 자동차, LOD 전환은 포함하지 않았다.
건물 외관 에셋이며 현재 게임 월드에 자동 배치하지 않았다.

## 재생성 및 검증

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/build_assets.py -- starbucks_curve_dt
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --python-exit-code 1 --python assets/seoul-buildings/validate_assets.py
```

모델 ID를 표의 파일명에 맞게 바꾸면 각 에셋을 다시 생성한다.
주택은 별도 스크립트 `build_modern_house.py`를 같은 Blender 명령의 `--python` 뒤에 지정한다.
코너 상가는 `build_corner_clinic.py`를 지정한다. 자세한 구성은 `CLINIC_README.md`를 참고한다.
각 `exports/*.json`에는 실제 삼각형 수, 파일 크기, 치수가 기록된다.
`validation.json`에는 내보낸 GLB를 Blender로 다시 불러와 검사한 결과가 기록된다.

검사 범위: GLB 헤더, 외부 파일 의존성, 재수입, 삼각형 수 일치, 유한 좌표, 단위 스케일, 면적 0 삼각형.
브라우저의 Three.js 뷰어에서 모델 전환과 재질 표시도 확인한다. 실제 게임의 이동·충돌·모바일 성능은 별도 통합 검증 대상이다.

## 제작 중 확인한 재사용 가능한 사항

- 이 프로젝트의 Blender 경로는 위 명령과 같으며 기본 PATH에는 등록되지 않았다.
- 빈 시작 장면에는 World가 없으므로 렌더 전에 생성해야 한다.
- 반복 건축 부품을 만들 때 직접 Mesh 데이터 생성이 `primitive_cube_add` 반복보다 빠르다.
- 셸 샌드박스의 로컬 서버는 앱 브라우저에서 접근하지 못해 로컬 전용 뷰어 서버를 별도로 실행했다.
