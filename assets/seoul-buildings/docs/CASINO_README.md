# Crimson Casino

> 파일 경로는 `assets/seoul-buildings/` 기준이며, 실행 명령은 프로젝트 루트에서 사용한다.

첨부 사진의 붉은 네온 외장과 금색 전구 간판을 참고한 반실사·미니어처 카지노 건물이다.
사진 자체를 텍스처로 사용하지 않았으며 워터마크·광고 문구도 넣지 않았다.

## 구성

입체 CASINO 글자와 글자 표면의 전구, 붉은 수평 네온,
금색 테두리의 청록색 장식 패널, 층층이 돌출된 입구 캐노피,
금색·검은색 기둥, 유리 현관, 안내 데스크와 장식용 기기,
벨벳 로프, 보도·조경, 후면 출입문과 옥상 설비를 포함한다.
사진에 없는 면은 같은 건축 스타일로 보완했다.

## 파일

- `sources/crimson_casino.blend`: 개별 부품·컬렉션·재질·렌더 조명이 있는 원본.
- `exports/crimson_casino.glb`: 외부 파일 의존성 없는 게임용 모델.
- `exports/crimson_casino.json`: 실제 치수·메시·삼각형 수.
- `renders/crimson_casino_hero.png`: 주간 렌더.
- `renders/crimson_casino_night.png`: 야간 렌더.
- `renders/crimson_casino_rear.png`: 후면 확인 렌더.

## 게임 적용

GLB는 2,372,640바이트(2.26 MiB), 삼각형 31,592개, 메시 38개다.
Blender 재수입 검증을 통과했으며 면적 0 삼각형은 0개다.

단위 1m, 부지 약 26×21m, 본체 약 20×13m, 높이 약 10.3m다.
실측 복원이 아닌 게임용 비례이며 원점은 건물 중심 지면이다.
Blender Z-up/정면 -Y, GLB Y-up/정면 +Z, 부지 하단 -0.42m.

`BRANDING`은 간판과 글자 전구, `NEON`은 외벽 네온·전구,
`MARQUEE_DETAILS`는 장식 패널, `GLAZING`은 유리·창틀,
`INTERIOR`는 장식용 로비, `SITE`는 부지다.
글자는 메시로 변환했으므로 파일을 열 때 별도 폰트가 필요 없다.

GLB에는 발광 PBR 재질이 포함된다. 야간 렌더에 사용한 실제 조명은
Blender 원본의 STUDIO에 있으며 GLB에는 포함하지 않는다.
게임에서 같은 분위기를 내려면 장면 조명과 블룸을 설정한다.
발광 재질만으로 주변 물체가 자동으로 밝아지는지는 게임 렌더러에 따라 다르다.
투명 유리 메시의 그림자 처리도 게임 엔진 설정에 맞춰야 한다.

건물과 내부 기기는 장식 에셋이다. 게임 기능, 플레이 가능한 실내 동선,
작동하는 문, 물리 충돌체, LOD, 게임 월드 자동 배치는 포함하지 않는다.

## 재생성

`scripts/`에 있는 생성 스크립트를 실행한다.
재생성 시 Windows Georgia Bold 글꼴을 사용한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_casino.py
```

`-- --draft`를 붙이면 확인 렌더만 생성한다.
컬렉션 뷰어에서 `?asset=crimson_casino`로 바로 선택한다.
