# DDP 내부 게임 맵

제공된 사진 3장을 바탕으로 로비·전시홀·계단 아트리움을 연결한 반실사 미니어처 맵이다. 실제 DDP의 측량 도면을 재현한 것이 아니라, 사진에 나타난 공간 특징을 게임용 동선으로 구성했다. 기존 `ddp.glb` 외관과 독립적인 내부 맵이며, 외관 셸에 정확히 끼워 넣는 치수로 제작하지 않았다.

## 구성

- 로비: 넓은 지그재그 천장 발광 띠, 휘어진 메자닌, 사선 콘크리트 기둥, 타일 바닥, 안내 데스크와 벤치.
- 전시홀: 비어 있는 대형 행사 공간, 검은 조명 홈, 작은 발광 스폿, 사선 창틀, 천장 환기구와 바닥 서비스 해치.
- 아트리움: 흰 곡선 난간, 목재 계단 2개 구간과 둥근 연결참, 통유리 벽, 계단 하부 간접조명.
- 계단은 구간당 28단, 단높이 0.15m, 폭 2.5m. 층 높이는 0 / 4.2 / 8.4m다.

## 사용 파일

- `exports/ddp_interior.glb`: 자체 포함형 게임 모델. 별도 텍스처 파일이 필요 없다.
- `sources/ddp_interior.blend`: 부품과 컬렉션을 유지한 편집 원본. 카메라와 렌더용 조명이 포함된다.
- `exports/ddp_interior.navigation.json`: Y-up 스폰·구역·이동 경로·계단 규격·충돌 대상 그룹 안내.
- `exports/ddp_interior.json`: 최종 삼각형 수, 메시 수, 파일 크기와 치수.

Blender는 Z-up, GLB는 Y-up이며 1단위는 1m다. GLB의 X/Y/Z는 Blender의 X/Z/-Y와 대응한다. 정면은 GLB +Z다.

## 그룹과 게임 연동

`FLOORS`, `PARTITIONS`, `MEZZANINE`, `LOBBY_PIERS`, `STAIRS`, `STAIR_PARAPETS`, `UPPER_GALLERY`로 구조를 구분했다. `ROOF`와 `OUTER_WALLS`를 숨기면 단면을 볼 수 있다. 전체 단면에서는 `CEILING_LIGHTS`와 `HALL_LIGHTS`도 숨겨 위에서 공간이 보이게 한다.

`CEILING_LIGHTS`, `HALL_LIGHTS`, `STAIR_LIGHTS`는 구조와 별도 메시 그룹이며 `MAT-linear-light`, `MAT-warm-light` 발광 재질을 쓴다. 조명 그룹에는 검은 홈 등 비발광 재질도 있으므로 발광 재질만 제어한다. GLB에는 실제 광원이 들어 있지 않다. 엔진의 실내 조명과 Bloom은 별도로 설정한다. `.blend`에는 렌더용 Area Light가 있다.

충돌과 내비메시는 엔진에서 구성해야 한다. 건축 구조에는 정적 메시 콜라이더, 계단에는 이동용 경사 콜라이더 또는 계단 오르기 컨트롤러를 권장한다. 유리·난간도 충돌 대상에 포함한다. 참고 JSON은 완성된 물리/내비메시 파일이 아니다.

## 미리보기

컬렉션 뷰어에서 `DDP 내부`를 선택한다. `전체 단면`, `로비`, `계단 아트리움`, `전시홀` 시점을 전환할 수 있다. 드래그 회전·휠 확대·우클릭 이동을 지원한다. 실시간 뷰어 조명과 Cycles 렌더의 색·그림자는 다를 수 있다.

## 다시 생성

프로젝트 루트에서 Blender 5.2 CLI로 `assets/seoul-buildings/scripts/build_ddp_interior.py`를 실행한다. `-- --draft`는 초안 로비 렌더만, `-- --export-only`는 렌더 없이 원본과 GLB를 생성한다. 전체 생성 뒤 `scripts/validate_assets.py`로 GLB 재수입 검사를 수행한다.

렌더에는 로비(`hero`), 전시홀(`hall`), 계단 아트리움(`atrium`), 전체 단면(`overview`)이 포함된다. 모델에는 사진의 사람, 사진 워터마크 또는 광고 이미지를 넣지 않았다.
