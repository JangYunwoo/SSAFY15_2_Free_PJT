# 서울섬 건물 에셋

스타벅스 DT 3종, 한국은행 구 본관, 모던 미용실, 도심 코너 상가, AEKI 가구 매장, VOVOL 자동차 전시장, 카지노, 노량진 수산시장 외관·내부 맵, 광화문광장 동상 2종, 독립문, 서대문형무소 역사관, DDP, 서대문형무소 내부, DDP 내부 맵으로 구성한 게임용 에셋 총 18종.
사용자가 선택한 **깔끔한 반실사·미니어처** 스타일로 Blender 5.2.2 LTS에서 제작했다.

| 에셋 | 특징 | 게임 모델 | Blender 원본 |
|---|---|---|---|
| Curve DT | 곡면 2층, 코너 유리, 벽돌, 옥상 테라스 | [GLB](exports/starbucks_curve_dt.glb) | [BLEND](sources/starbucks_curve_dt.blend) |
| Timber DT | 목재 루버 3층, 접힌 지붕, 외부 계단 | [GLB](exports/starbucks_timber_dt.glb) | [BLEND](sources/starbucks_timber_dt.blend) |
| Garden DT | 단층 정원형, 야외 좌석, 녹색 캐노피, 태양광 패널 | [GLB](exports/starbucks_garden_dt.glb) | [BLEND](sources/starbucks_garden_dt.blend) |
| Bank of Korea | 석조 외벽, 중앙 현관, 네 모서리 돔, 경사지붕 | [GLB](exports/bank_of_korea.glb) | [BLEND](sources/bank_of_korea.blend) |
| White Frame Salon | 모던 미용실, 흰색 외장, 통유리, 검은 발코니 | [GLB](exports/modern_white_villa.glb) | [BLEND](sources/modern_white_villa.blend) |
| Urban Corner Clinic | 세로 간판, 통유리 로비, 유리 테라스, 옥상 철제 스크린 | [GLB](exports/urban_corner_clinic.glb) | [BLEND](sources/urban_corner_clinic.blend) |
| AEKI Furniture Store | 파란 외벽, 노란 입구, AEKI 간판, 카트와 주차 구획 | [GLB](exports/aeki_furniture_store.glb) | [BLEND](sources/aeki_furniture_store.blend) |
| VOVOL Showroom | 흰색 발광 패널, 파란 간판, 입체 자동차 전시창 4곳 | [GLB](exports/vovol_car_showroom.glb) | [BLEND](sources/vovol_car_showroom.blend) |
| Crimson Casino | 붉은 네온, 전구 간판, 금색 캐노피와 유리 로비 | [GLB](exports/crimson_casino.glb) | [BLEND](sources/crimson_casino.blend) |
| 노량진 수산시장 | 은색 곡선 외장, 유리 패널, 한글 간판과 판매대 | [GLB](exports/noryangjin_fish_market.glb) | [BLEND](sources/noryangjin_fish_market.blend) |
| 노량진 수산시장 내부 | 판매대 12곳, 수조·해산물, 복층과 계단, 별도 충돌·동선 데이터 | [GLB](exports/noryangjin_market_interior.glb) | [BLEND](sources/noryangjin_market_interior.blend) |
| 충무공 이순신 동상 | 투구·갑옷과 장검, 높은 석조 받침대, 거북선과 북 | [GLB](exports/yi_sun_sin_statue.glb) | [BLEND](sources/yi_sun_sin_statue.blend) |
| 세종대왕 동상 | 앉은 자세, 펼친 손과 책, 청동 의자와 예복 | [GLB](exports/king_sejong_statue.glb) | [BLEND](sources/king_sejong_statue.blend) |
| 독립문 | 석조 아치 통로, 상단 돌난간, 앞쪽 돌기둥 2개와 보도 | [GLB](exports/dongnimmun_gate.glb) | [BLEND](sources/dongnimmun_gate.blend) |
| 서대문형무소 역사관 | 붉은 벽돌, 중앙 박공, 아치창, 현관 계단과 깃대 | [GLB](exports/seodaemun_prison.glb) | [BLEND](sources/seodaemun_prison.blend) |
| DDP | 은색 곡면 외피, 옥상 정원, 곡선 유리 하부와 진입로 | [GLB](exports/ddp.glb) | [BLEND](sources/ddp.blend) |
| 서대문형무소 내부 | 감방 28실, 복층 복도, 경첩 문 31개, 목재 독방 전시물 | [GLB](exports/seodaemun_prison_interior.glb) | [BLEND](sources/seodaemun_prison_interior.blend) |
| DDP 내부 | 지그재그 조명 로비, 전시홀, 곡선 난간과 목재 계단 아트리움 | [GLB](exports/ddp_interior.glb) | [BLEND](sources/ddp_interior.blend) |

## 파일 구성

```text
seoul-buildings/
├─ README.md          # 에셋 목록과 사용법
├─ viewer.html        # 전체 모델 3D 뷰어
├─ serve.mjs          # 로컬 뷰어 실행
├─ exports/           # 게임용 GLB 18종, 모델 정보와 내부 맵 동선 JSON
├─ sources/           # 편집 가능한 Blender 원본 18종
├─ renders/           # 모델 렌더와 브라우저 검수 이미지
├─ references/        # 제작 참고 원본 이미지
├─ scripts/           # 생성·마무리·검증 스크립트
├─ docs/              # 모델별 설명서, 제작 기준, 검수 기록
├─ reports/           # 전체 에셋 검증 결과
├─ packages/          # 기존 공유용 ZIP 묶음
└─ logs/              # 제작·렌더·검증·뷰어 실행 로그
```

모델별 파일은 같은 이름으로 찾을 수 있다. 예: `exports/aeki_furniture_store.glb`,
`sources/aeki_furniture_store.blend`, `renders/aeki_furniture_store_hero.png`.
`exports/`의 JSON은 해당 GLB의 치수·삼각형 수 정보이며, 전체 검증 결과는
[reports/validation.json](reports/validation.json)에 있다.
공유용 ZIP은 기존 묶음을 보관한 것으로, 개별 파일의 최신 상태는 위 폴더에서 확인한다.
기존 뷰어가 사용 중인 루트의 `viewer-server.log`, `viewer-server-error.log`는
서버 종료 후 `logs/`로 옮길 수 있다. 실행 로그를 파일로 남길 때는 `logs/`를 사용한다.

세부 설명: [미용실](docs/VILLA_README.md), [병원](docs/CLINIC_README.md),
[AEKI](docs/AEKI_README.md), [VOVOL](docs/VOVOL_README.md), [카지노](docs/CASINO_README.md).
[독립문](docs/DONGNIMMUN_README.md), [서대문형무소 역사관](docs/SEODAEMUN_README.md), [DDP](docs/DDP_README.md), [서대문형무소 내부](docs/PRISON_INTERIOR_README.md).
[제작 기준](docs/DESIGN.md)과 [검수 기록](docs/QA.md)도 함께 보관한다.

## 바로 보기

각 Blender 원본을 열거나 `renders/`의 PNG를 보면 된다.
실시간 3D 뷰어는 프로젝트 루트에서 아래 명령으로 실행한다.

```powershell
node assets/seoul-buildings/serve.mjs
```

기본 주소: <http://127.0.0.1:4186>. `PORT` 환경 변수로 포트를 바꿀 수 있다.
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
외관 GLB에는 작동하는 문, 이동용 물리 충돌체, LOD 전환을 포함하지 않았다.
VOVOL의 전시 자동차와 다른 외관의 장식 실내는 이동·주행용 게임 기능이 아니다.
수산시장 내부 맵은 별도 GLB와 동선 JSON을 제공한다.
게임의 배치·입장·이동·충돌 처리는 프론트엔드 연동 코드가 담당한다.
AEKI·카지노·광화문 동상은 에셋과 뷰어만 제공하며 게임 월드에 자동 배치하지 않았다.

## 재생성 및 검증

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_assets.py -- starbucks_curve_dt
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --python-exit-code 1 --python assets/seoul-buildings/scripts/validate_assets.py
```

카페 3종과 한국은행은 모델 ID를 표의 파일명에 맞게 바꾸면 다시 생성한다.
아래 별도 스크립트는 `assets/seoul-buildings/` 기준 경로다.
프로젝트 루트에서 실행할 때는 `--python assets/seoul-buildings/scripts/스크립트명.py`로 지정한다.
주택은 별도 스크립트 `scripts/build_modern_house.py`를 같은 Blender 명령의 `--python` 뒤에 지정한다.
코너 상가는 `scripts/build_corner_clinic.py`를 지정한다. 자세한 구성은 [CLINIC_README.md](docs/CLINIC_README.md)를 참고한다.
AEKI 매장은 `scripts/build_aeki_store.py`를 지정한다. 자세한 구성은 [AEKI_README.md](docs/AEKI_README.md)를 참고한다.
VOVOL 전시장은 `scripts/build_vovol_showroom.py`를 지정한다. 주·야간 렌더와 발광 설정은 [VOVOL_README.md](docs/VOVOL_README.md)를 참고한다.
카지노는 `scripts/build_casino.py`를 지정한다. 구성과 발광 설정은 [CASINO_README.md](docs/CASINO_README.md)를 참고한다.
노량진 수산시장은 `scripts/build_noryangjin_market.py`를 지정한다. 구성은 [MARKET_README.md](docs/MARKET_README.md)를 참고한다.
수산시장 내부는 `scripts/build_market_interior.py`를 지정한다. 충돌·복층 처리와 스폰 정보는 [MARKET_INTERIOR_README.md](docs/MARKET_INTERIOR_README.md)를 참고한다.
DDP 내부는 `scripts/build_ddp_interior.py`를 지정한다. 공간 구성·발광·동선 정보는 [DDP_INTERIOR_README.md](docs/DDP_INTERIOR_README.md)를 참고한다.
광화문광장 동상은 `scripts/build_gwanghwamun_statues.py -- yi_sun_sin_statue` 또는 `-- king_sejong_statue`를 사용한다. [동상 사용 안내](docs/GWANGHWAMUN_STATUES_README.md)를 참고한다.
각 `exports/*.json`에는 실제 삼각형 수, 파일 크기, 치수가 기록된다.
`reports/validation.json`에는 내보낸 GLB를 Blender로 다시 불러와 검사한 결과가 기록된다.

검사 범위: GLB 헤더, 외부 파일 의존성, 재수입, 삼각형 수 일치, 유한 좌표, 단위 스케일, 면적 0 삼각형.
브라우저의 Three.js 뷰어에서 모델 전환과 재질 표시도 확인한다. 실제 게임의 이동·충돌·모바일 성능은 별도 통합 검증 대상이다.

## 제작 중 확인한 재사용 가능한 사항

- 이 프로젝트의 Blender 경로는 위 명령과 같으며 기본 PATH에는 등록되지 않았다.
- 빈 시작 장면에는 World가 없으므로 렌더 전에 생성해야 한다.
- 반복 건축 부품을 만들 때 직접 Mesh 데이터 생성이 `primitive_cube_add` 반복보다 빠르다.
- 셸 샌드박스의 로컬 서버는 앱 브라우저에서 접근하지 못해 로컬 전용 뷰어 서버를 별도로 실행했다.
