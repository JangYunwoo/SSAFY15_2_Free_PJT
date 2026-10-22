# 서대문형무소 역사관 에셋

제공된 사진의 정면 건물을 기준으로 만든 반실사·미니어처 게임용 외관입니다. 붉은 벽돌, 중앙 삼각 박공, 아치창 세 개, 양옆 건물, 현관과 계단, 깃대와 안내판을 포함합니다. 전체 형무소 단지를 재현한 모델은 아닙니다.

## 파일

- `sources/seodaemun_prison.blend`: 부품과 컬렉션을 유지한 Blender 원본.
- `exports/seodaemun_prison.glb`: 텍스처를 내장한 glTF 2.0 게임 모델.
- `exports/seodaemun_prison.json`: 치수·삼각형·메시 수와 제작 범위.
- `renders/seodaemun_prison_hero.png`: 정면 렌더.
- `renders/seodaemun_prison_rear.png`: 후면 렌더.
- `renders/seodaemun_prison_viewer.png`: 실제 GLB 뷰어 화면.
- `scripts/build_seodaemun.py`: 재생성 스크립트. 같은 폴더의 `build_assets.py`를 사용합니다.

## 게임 배치

1 단위는 1m입니다. Blender에서는 Z가 위, -Y가 정면이며 GLB에서는 +Y가 위, +Z가 정면입니다. 원점은 건물 중심의 지면이며 부지는 지면 아래로 약 0.48m까지 내려갑니다. 치수는 사진을 참고한 게임용 비율이며 실측치가 아닙니다.

GLB 메시 이름의 그룹으로 필요한 부분을 선택할 수 있습니다.

| 그룹 | 구성 |
|---|---|
| BUILDING | 건물, 지붕, 창문, 배수관 |
| ENTRANCE | 현관 기둥, 계단, 난간, 벽등 |
| SIGNAGE | 서대문형무소역사관 글자 |
| FLAGS | 깃대, 정적 깃발 |
| SITE | 부지, 포장, 잔디 |
| SITE_DETAILS | 울타리, 안내판 |

`GEO-SITE*` 메시를 숨기면 주변 부지가 빠집니다. 원본의 스튜디오 배경·카메라·조명은 GLB에 들어가지 않습니다. 벽돌 및 태극기 텍스처는 직접 생성해 내장했으며 사진 워터마크나 배경은 사용하지 않았습니다.

유리는 불투명 PBR 표현이고 실내, 출입 애니메이션, 충돌체와 실제 게임 배치는 포함하지 않습니다. 측면·후면은 참고 사진에 보이지 않아 같은 재료와 창문 패턴으로 보완했습니다. 현관 글자는 재현했으며 작은 안내판은 읽을 수 있는 실제 안내 문구 대신 단순화한 패널입니다. 오른쪽 깃발 역시 단순화한 역사관 표시입니다.

## 재생성

Blender 5.2에서 `--background --python scripts/build_seodaemun.py`로 실행합니다. 빠른 미리보기는 끝에 `-- --draft`를 추가합니다. Windows의 Malgun Gothic Bold 글꼴을 사용하고, 배포 모델에는 글자를 메시로 변환해 글꼴 설치가 필요하지 않습니다.
