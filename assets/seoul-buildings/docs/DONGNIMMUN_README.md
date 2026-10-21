# 독립문 게임 에셋

사용자가 제공한 정면 사진을 참고해 새로 제작한 반실사·미니어처 모델이다. 실측 복원이나 문화재 보수 도면용 모델이 아닌 게임용 해석이다.

## 구성

- 큰 반원 아치와 실제로 앞뒤가 뚫린 통로
- 방사형 아치 돌, 내부 곡면 천장, 전후면·측면 석재 줄눈
- 상단 돌난간, 양끝 탑과 둥근 장식, 기둥과 층진 몰딩
- 정면 사진의 글자 순서를 따른 `문 립 독` 석판과 태극·괘 장식
- 앞쪽 돌기둥 2개와 받침대, 작은 표석
- 접근 보도, 낮은 연석, 잔디 부지와 낮은 줄 울타리

후면은 제공된 사진이 없어 정면의 구조를 바탕으로 구성했으며 후면 현판 문구는 넣지 않았다. 앞쪽 작은 표석의 글자도 임의로 복원하지 않았다. 조각 문양과 석재 풍화는 게임에서 읽히도록 단순화했다.

## 파일

| 용도 | 경로 |
|---|---|
| 편집 원본 | `sources/dongnimmun_gate.blend` |
| 게임 모델 | `exports/dongnimmun_gate.glb` |
| 치수·삼각형 정보 | `exports/dongnimmun_gate.json` |
| 정면·후면 렌더 | `renders/dongnimmun_gate_hero.png`, `renders/dongnimmun_gate_rear.png` |
| 제작 스크립트 | `scripts/build_dongnimmun.py` |
| 공유 패키지 | `packages/dongnimmun-gate-kit.zip` |

원점은 독립문 본체 중앙의 지면 높이이며 단위는 미터다. Blender 전방은 -Y, 위는 +Z. GLB 전방은 +Z, 위는 +Y다. 부지는 전방으로 확장되어 있으므로 전체 부지 중심과 본체 원점은 다르다.

원본 컬렉션과 GLB 이름에 의미별 그룹을 유지했다. `SITE`는 보도·잔디·울타리, `FORECOURT_PILLARS`는 앞쪽 돌기둥이다. 본체만 필요하면 이 두 그룹을 숨기거나 제외한다. `ARCH_STRUCTURE`, `ARCH_VOUSSOIRS`, `MASONRY`, `MOULDINGS`, `BALUSTRADE`, `INSCRIPTIONS`, `KEYSTONES`는 본체와 장식이다.

화강암 질감은 직접 생성한 작은 텍스처 5장이다. GLB에 내장되어 외부 텍스처 경로가 필요 없다. 사진 이미지를 잘라 붙이지 않았다. 원본 Blender 파일에도 텍스처를 패킹했다.

아치 통로에는 막힌 벽이나 보이지 않는 평면을 넣지 않았다. 내보낸 GLB를 다시 불러와 통로 10개 지점의 광선 검사로 관통을 확인한다. 별도 게임 충돌체·내비게이션이나 맵 배치는 포함하지 않았다. 게임에서 충돌을 설정할 때 문 전체를 하나의 박스 충돌체로 감싸면 통로가 막히므로 양쪽 교각과 상부를 나눠야 한다.

## 재생성

Blender 5.2로 `scripts/build_dongnimmun.py` 실행. 같은 폴더의 `build_assets.py`를 사용한다. `-- --draft` 옵션은 저해상도 검토 렌더만 만든다.

기존 뷰어에서 `?asset=dongnimmun_gate`로 열 수 있다. 공유 ZIP에는 모델·렌더·설명서·제작 스크립트가 포함된다.
