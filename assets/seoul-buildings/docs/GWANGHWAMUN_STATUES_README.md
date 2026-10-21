# 광화문광장 동상 2종

첨부 사진을 참고해 제작한 반실사·미니어처 정적 에셋이다.
기존 건축 에셋과 같은 미터 단위·PBR GLB 형식을 사용한다.
실제 조각의 정밀 복제나 실측 모델이 아닌 게임용 해석형 조각이다.

## 이순신 동상

짙은 녹청색 청동, 정면을 향한 입상, 칼을 짚은 손과 허리에 둔 손,
투구·목가리개, 판형 어깨 갑옷, 겹친 갑옷 조각, 길게 떨어지는 옷자락을 포함한다.
높은 석조 받침대, 작은 거북선 장식과 두 개의 북, 단을 이룬 광장 바닥을 함께 제작했다.
정면 문구는 원본 한자 비문을 복원한 것이 아닌 게임용 한글 `충무공이순신`이다.

## 세종대왕 동상

금빛 청동, 앉은 자세, 들어 펼친 손, 펼쳐진 책과 받치는 손,
관모와 수염, 예복 주름과 가슴 문양, 조각 장식을 넣은 의자를 포함한다.
경사진 석조 받침대 정면에 `세 종 대 왕`을 입체 글자로 넣었다.

## 파일과 편집

| 모델 | 삼각형 | GLB 메시 | GLB 크기 |
|---|---:|---:|---:|
| 이순신 | 30,418 | 14 | 1,101,760바이트 / 1.05 MiB |
| 세종대왕 | 15,970 | 12 | 530,644바이트 / 0.51 MiB |

두 GLB 모두 Blender 재수입 검증을 통과했다. 삼각형 수가 일치하고,
면적 0 삼각형은 0개이며 외부 이미지 의존성이 없다.

각 모델 ID는 `yi_sun_sin_statue`, `king_sejong_statue`다.

- `sources/<ID>.blend`: 부품·컬렉션·재질·렌더 조명을 유지한 원본.
- `exports/<ID>.glb`: 외부 텍스처와 폰트가 필요 없는 게임용 정적 메시.
- `exports/<ID>.json`: 실제 삼각형 수, 파일 크기와 치수.
- `renders/<ID>_hero.png`: 전면 렌더.
- `renders/<ID>_rear.png`: 후면 검수 렌더.
- `scripts/build_gwanghwamun_statues.py`: 두 동상의 재생성 코드.

`FIGURE`는 인물, `PEDESTAL`은 석조 받침대, `SITE`는 바닥 단,
`BRANDING`은 명문이다. 이순신은 `SWORD`·`ORNAMENTS`,
세종대왕은 `THRONE`·`BOOK`을 별도 컬렉션으로 제공한다.
GLB에서도 컬렉션·재질별로 메시를 구분한다.

## 광장 배치

단위 1m, 원점은 광장 지면의 받침대 중앙이다. 바닥 기초 하단은 -0.42m다.
Blender Z-up/정면 -Y, GLB Y-up/정면 +Z다.
게임 크기에 맞게 모델 전체를 균일하게 축소하면 된다.
인물만 사용할 때는 `FIGURE`와 해당 소품 컬렉션을 함께 사용한다.

두 동상을 광장에 별도로 배치할 수 있도록 각각 내보냈다.
물리 충돌체·리깅·애니메이션·기존 광장 코드 교체는 포함하지 않는다.
충돌은 받침대 footprint를 기준으로 단순 박스 또는 원통으로 추가하면 된다.

## 재생성

프로젝트 루트에서 실행한다. 재생성에는 Windows 맑은 고딕 Bold가 필요하다.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_gwanghwamun_statues.py -- yi_sun_sin_statue
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --threads 4 --python-exit-code 1 --python assets/seoul-buildings/scripts/build_gwanghwamun_statues.py -- king_sejong_statue
```

모델 ID 뒤에 `--draft`를 붙이면 빠른 확인 렌더를 만든다.
