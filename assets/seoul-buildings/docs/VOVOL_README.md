# VOVOL Showroom

> 파일 경로는 `assets/seoul-buildings/` 기준이며, 실행 명령은 프로젝트 루트에서 사용한다.

첨부 사진을 참고해 만든 반실사·미니어처 자동차 전시장.
정면·측면·입구의 상표는 모두 요청한 **VOVOL**로 제작했다.
사진이나 기존 상표 이미지를 텍스처로 사용하지 않았다.

## 구성 및 파일

흰색 발광 패널, 얇은 검은 격자, 파란 간판, 전시창 4곳,
입체 전시 자동차 4대, 유리 출입구, 입구 계단과 조경,
후면 서비스 문 및 옥상 설비를 포함한다.
전시 자동차는 단순화한 일반 차량이며 특정 차종의 정밀 복원이 아니다.

- `sources/vovol_car_showroom.blend`: 컬렉션·개별 부품을 유지한 편집 원본.
- `exports/vovol_car_showroom.glb`: 게임용 PBR 모델.
- `exports/vovol_car_showroom.json`: 실제 치수·삼각형·메시 수.
- `renders/vovol_car_showroom_hero.png`: 주간 전면 렌더.
- `renders/vovol_car_showroom_dusk.png`: 발광 패널을 강조한 야간 렌더.
- `renders/vovol_car_showroom_rear.png`: 후면 확인 렌더.

GLB는 3,194,976바이트(3.05MiB), 삼각형 49,576개, 메시 66개다.
Blender 재수입 삼각형 수 일치, 유한 좌표, 단위 스케일,
면적 0 삼각형 0개, 투명 유리·발광 패널 재질을 검사했다.
Three.js 뷰어에서 실제 표시를 확인했다.

## 적용

단위 1m. 건물 약 24×14m, 높이 약 18.5m, 부지 약 31×24m.
실측 복원이 아닌 게임용 비례다. 원점은 건물 중앙 지면이며
Blender Z-up/정면 -Y, GLB Y-up/정면 +Z. 부지 하단은 -0.42m.

`FACADE`는 발광 외벽, `BRANDING`은 간판, `DISPLAY_*`는
전시창과 차량, `LOBBY`는 현관, `SITE`는 부지다.
브랜드 글자는 메시이므로 파일을 여는 데 별도 폰트가 필요 없다.
유리 재질 메시에는 투명 그림자 처리가 필요하다.
Three.js의 기본 그림자에서는 해당 메시의 `castShadow=false`를 권장한다.

GLB의 발광 외벽은 기본 emission 0.28이다.
야간 렌더는 emission을 1.7로 높이고 조명을 낮춘 별도의 연출이다.
게임에서 같은 야간 효과를 내려면 발광 강도와 장면 조명을 조정해야 한다.
GLB 자체에 블룸이나 야간 조명은 포함하지 않는다.

실내와 차량은 외부에서 보이는 장식용이다. 차량 주행, 실내 동선,
작동하는 문, 물리 충돌체와 LOD는 GLB에 포함하지 않는다.

게임에서는 노원구 기존 자동차 매장 `(60, -65)`에 1개 배치했다.
`frontend/public/models/vovol_car_showroom.glb`를 0.19배로 불러오며,
게임 코드에서 건물 본체의 충돌과 왼쪽 현관의 입장·퇴장 위치를 연결한다.
기존 자동차 디자인 구매·판매 기능을 유지하고, 전시 차량은 모델에 포함된 4대를 사용한다.

## 재생성

`scripts/`에 있는 생성 스크립트를 실행한다.
재생성에는 Windows Georgia Bold 글꼴을 사용한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_vovol_showroom.py
```

`-- --draft`를 덧붙이면 확인 렌더만 생성한다.
컬렉션 뷰어는 `?asset=vovol_car_showroom`으로 바로 선택할 수 있다.
