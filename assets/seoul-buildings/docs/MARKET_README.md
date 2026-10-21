# 노량진 수산시장

첨부 사진을 참고한 깔끔한 반실사·미니어처 외관 에셋이다.
긴 은색 곡선 외장, 낮아졌다 다시 솟는 우측 날개, 반복 유리 패널,
노량진수산물도매시장 한글 간판, 파란 구역 표지, 입구 캐노피를 반영했다.
수산물 판매대와 생선, 후면 하역문과 옥상 설비도 포함한다.

## 파일

- `sources/noryangjin_fish_market.blend`: 개별 부품과 컬렉션을 유지한 Blender 원본.
- `exports/noryangjin_fish_market.glb`: 외부 파일 의존성이 없는 게임용 모델.
- `exports/noryangjin_fish_market.json`: 치수와 실제 삼각형 수.
- `renders/noryangjin_fish_market_hero.png`: 전면 렌더.
- `renders/noryangjin_fish_market_rear.png`: 후면 렌더.
- `scripts/build_noryangjin_market.py`: 재생성 코드.

## 적용

검증된 GLB: 1,255,724바이트(1.20 MiB), 삼각형 22,024개, 메시 37개.
Blender 재수입 검사 통과, 외부 텍스처 없음, 면적 0 삼각형 0개.

단위 1m, 부지 60×29m, 건물 본체 약 51×18m. 실제 건축물 실측 치수가 아닌
게임용으로 축소·재해석한 비례다. 사진에 없는 부분은 같은 디자인으로 보완했다.
원점은 건물 중앙 지면, Blender Z-up/정면 -Y, GLB Y-up/정면 +Z.
한글 간판은 메시이므로 사용 시 폰트 설치가 필요 없다.
유리는 불투명 반사 PBR 재질이며 사진 텍스처를 사용하지 않았다.

`BUILDING`은 본체, `FACADE`는 전면 패널, `BRANDING`은 간판,
`MARKET_DETAILS`는 입구·판매대, `BUILDING_DETAILS`는 설비,
`SITE`와 `SITE_DETAILS`는 바닥·조경이다.
GLB는 컬렉션과 재질별로 병합했고 렌더 카메라·조명은 제외했다.

외관 장식 에셋이며 플레이 가능한 실내, 충돌체, LOD, 게임 월드 배치는 포함하지 않는다.

## 재생성

폴더 구성을 유지하고 프로젝트 루트에서 실행한다. Windows 맑은 고딕 Bold를 사용한다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_noryangjin_market.py
```

`-- --draft`는 빠른 상세 미리보기, `-- --blockout`은 주요 비례 확인 렌더다.
