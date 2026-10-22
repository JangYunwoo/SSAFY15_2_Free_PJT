from pathlib import Path
import json
ROOT=Path(__file__).resolve().parents[1]
catalog=json.loads((ROOT/'exports/catalog.json').read_text(encoding='utf-8'))
listing='\n'.join(f"| {a['category']} | {a['title']} | `{a['id']}` | {'외관 + 내부' if a['interior'] else '야외'} | {'기존 사진 리뉴얼 재사용' if a['id']=='ddp' else '신규 제작'} |" for a in catalog['assets'])
readme='''# Seoul Photo Renewal V2

기존 도감의 현대 건축·대형 시설 17곳, 상점·거리·주택 9곳, 공원·야외 시설 9곳을 포함한다. 평화의문을 추가하여 **36개 장소 / 외관·야외 36개 + 내부 30개 = 모델 66개**다.

64개 모델은 이번에 새로 제작했다. DDP 외관·내부 2개는 앞서 제작한 사진 기반 리뉴얼 모델을 새 Google 검색과 대조하고 원본 그대로 포함했다. 따라서 66개 전부를 이번에 새로 모델링한 것은 아니다.

## 포함 파일
- `sources/`: Blender 원본 66개. 개별 부품과 컬렉션 보존.
- `exports/`: GLB 66개, 모델별 삼각형·크기 JSON, `catalog.json` 교체 대상 ID와 축척 제안.
- `renders/`: 모델별 미리보기 66개와 분류별 외관·실내 모음 6장.
- `docs/REFERENCES.md`: 실제 Google 이미지 검색 46건의 검색어와 링크.
- `references/search-log.json`: 검색 URL 기록. 원본 작업 폴더에는 46개 PNG와 접근성 텍스트도 보관.
- `docs/DECISIONS.md`: 자동으로 결정한 선택과 이유.
- `reports/validation.json`: 실제 GLB 재수입 검증 결과.

## 보기
프로젝트에서 `node assets/seoul-renewal-v2/serve.mjs` 실행 후 http://127.0.0.1:4194 를 연다. Three.js는 기존 `frontend/node_modules/three`를 사용한다. ZIP을 단독 위치에 풀면 `serve.mjs`의 vendor 경로를 설치된 Three.js 경로로 맞춘다. GLB는 일반 glTF 뷰어에서도 열 수 있다.

## 축척 및 게임 연결
Blender 미터, Z-up, 정면 -Y. GLB Y-up, 정면 +Z. 지면 높이 0, 받침 하단 약 -0.32m. 치수는 실제 건물의 실측 치수가 아닌 게임 모델 치수다. `catalog.json`의 외관 uniform scale은 기존 map footprint에 부지가 들어가도록 산출한 출발점이다. 실제 캐릭터 높이, 출입구, 충돌체는 별도로 맞춰야 한다.

실내는 독립 GLB의 컷어웨이이며 외관의 정확한 건축 평면이 아니다. 경기장 내부는 지붕을 제거한 관람석·필드 버전이다. 공원 중 화랑대(객차), 암사동(움집), 노들섬(공연장), 운전면허시험장(민원실)은 별도 내부가 있다. 실내가 없는 공원은 경로와 야외 시설 전체를 제공한다.

기존 게임 런타임은 자동 교체하지 않았다. 충돌·NavMesh·실시간 광원·문 개폐·게임 입장 연결·애니메이션은 이 묶음에 구현된 기능이 아니다. 일부 이전 DDP 부가 내비게이션 파일은 이번 패키지에 포함하지 않는다.

## 재생성
Blender 5.2에서 `blender --background --python scripts/build_renewal.py -- all`로 최초 20개, `--python scripts/build_extended.py -- all`로 추가 44개를 생성한다. 지정 모델 ID 하나만 실행할 수도 있다. `kit_base.py`가 함께 필요하다. DDP 2개는 기존 원본 재사용이므로 ZIP의 Blender 파일에서 편집·내보낸다.

Blender에서 `scripts/validate.py`로 66개를 검사한다. Pillow가 설치된 Python에서 `scripts/package.py`를 실행하면 카탈로그·모음·ZIP을 다시 생성한다. 원본 Google 화면과 사진은 ZIP에 넣지 않는다.

## 전체 장소
| 분류 | 장소 | 기존 ID | 구성 | 제작 이력 |
|---|---|---|---|---|
'''+listing+'\n'
(ROOT/'README.md').write_text(readme,encoding='utf-8')
design='''# 서울 사진 기반 에셋 리뉴얼 V2 — 최종 설계

2026-10-21 · office-hours / Builder mode

## 목적
기존 도감에서 사용자가 지정한 세 분류 전체를 실제 Google 사진 검색으로 관찰하고, 게임용 메시로 리뉴얼한다. 사용자가 이전에 선택한 깔끔한 반실사·미니어처 스타일을 유지한다.

## 최종 범위
현대 시설 17곳, 상점·거리·주택 9곳, 공원·야외 시설 9곳. 추가 평화의문 1곳. 총 36개 장소와 외관 36개·실내 30개를 제공한다. 전체 ID와 파일 매핑은 `../exports/catalog.json`, 전체 목록은 README에 기록한다.

64개는 이번 신규 모델이고, DDP 2개는 기존 사진 기반 리뉴얼 파일을 변경 없이 재사용한다. 이번 범위를 기존 도감 전체 48개나 모든 서울 랜드마크로 확대해 표현하지 않는다.

## 검토한 접근
1. 색만 바꾸기: 사진의 실루엣을 반영하지 못해 제외.
2. **핵심 외형을 새 메시로 만들고 실내를 분리: 채택.** 작은 게임 화면의 식별력과 필요 시 실내 로드를 지원한다.
3. 실측 복원: 도면과 측량 자료가 없으므로 채택하지 않음.

## 사진 관찰
실제 Google 이미지 검색 46건을 수행했다. 외관과 실내가 한 검색에서 함께 보이지 않는 장소는 외관 키워드로 보완했다. 검색 결과의 다른 장소 사진은 혼동하지 않도록 제목과 형태를 함께 확인했다. 웹 사진은 형태·재료를 읽는 참고 자료로만 쓰며 새 모델의 텍스처에 사진 픽셀을 넣지 않는다. `REFERENCES.md`와 로컬 PNG 기록에서 확인할 수 있다.

보조 확인 출처:
- https://www.starfield.co.kr/coexmall/starfieldLibrary/library.do — 높은 서가와 복층 공간.
- https://botanicpark.seoul.go.kr/front/wbook/upload/12_SBP.pdf — 일반 돔과 다른 오목한 접시형 온실.

## 제작 규칙
외관과 실내는 서로 다른 축척의 게임 재구성이다. 건축상 정확한 방 위치와 치수를 주장하지 않는다. 내부는 지붕 없는 컷어웨이로 만들고 대표 공간을 배치한다. 경기장은 지붕 없는 관중석·필드 버전, 공원은 보행로와 야외 시설을 중심으로 한다.

Blender 미터 Z-up / 정면 -Y, GLB Y-up / 정면 +Z. 원본 부품을 보존하고 GLB는 의미별 컬렉션·재질로 병합한다. 메시와 발광 재질을 제공하며 엔진 실시간 광원과 동작 로직은 별도다. 충돌과 NavMesh는 완료했다고 주장하지 않는다.

## 성공 기준
66개 GLB를 Blender로 재수입하고 좌표·삼각형·외부 의존성·미리보기 존재를 검사한다. 분류별 모음 이미지로 66개 구성을 검토하고 웹 뷰어에서 대표 외관·내부 전환을 검증한다. ZIP과 기존 ID별 권장 축척 manifest를 제공한다. 기존 게임의 상호작용 파일을 자동 변경하는 것은 이번 파일 제작 범위에 포함하지 않는다.

## Distribution / Assignment
로컬 읽기 전용 뷰어, ZIP, Blender 파일로 전달한다. 실제 게임에 연결할 때는 플레이어 카메라 크기에서 실루엣을 비교하고 출입구·충돌체·실내 통행을 확인한다. 이를 제작 전 사용자 승인 조건으로 요구하지 않는다.

## 사용자 기준에 대한 관찰
- “실제 구글에서 각각 키워드를 검색” 요청을 검색 캡처와 URL 기록으로 남긴다.
- “내부 사진 포함” 요청을 대표 공간의 별도 실내 모델로 구체화한다.
- “추천 방향으로 진행” 요청에 따라 범위·축척·생략 기능의 판단을 DECISIONS.md로 분리한다.

## Spec review 상태
office-hours 시작 도구와 독립 검토 prepare가 각각 exit 1, 출력 없이 종료했다. 준비 파일을 얻지 못했으므로 독립 Spec review는 미실행이며 PASS로 보고하지 않는다. 모델 QA는 별도로 수행한다.
'''
(ROOT/'docs/DESIGN.md').write_text(design,encoding='utf-8')
decisions='''# 추천 방향으로 결정한 사항

| 판단 항목 | 채택한 방향 | 이유 |
|---|---|---|
| 대상 범위 | 도감의 지정 3분류 전체 35곳 + 추가 평화의문 1곳 | 사용자가 지칭한 기존 에셋 분류를 빠뜨리지 않음 |
| 결과 수 | 외관 36 + 내부 30 = 모델 66개 | 실내가 있는 장소는 대표 내부를 별도로 제공 |
| DDP | 기존 사진 기반 리뉴얼 2개를 변경 없이 수록 | 이미 사진 특징을 구현한 원본을 보존하고 신규 제작 수와 구분 |
| 스타일 | 깔끔한 반실사·미니어처 | 앞서 선택한 게임 스타일 유지 |
| 사진 수집 | 실제 Google 검색 46건과 결과 캡처 | 각 장소의 외관·내부를 확인 가능한 근거로 보관 |
| 복원 수준 | 구조와 재료를 관찰한 게임용 재구성 | 실측 도면 없이 실제 평면·치수를 단정하지 않음 |
| 내부 표현 | 별도 GLB 컷어웨이 | 지붕에 가리지 않고 내부 가구와 동선을 볼 수 있음 |
| 경기장 내부 | 지붕 없는 관람석·필드 버전 | 외관의 돔·막 지붕 때문에 가려지는 공간을 확인 가능 |
| 공원 내부 | 객차·움집·공연장·민원실 4개, 나머지는 야외 경로 | 사진에 없는 실내를 임의로 추가하지 않음 |
| 상점 상표 | 가상 매장명, 논현 쇼룸에는 이전 요청을 따라 AEKI | 입점 업체와 무관하게 재사용 가능한 게임 에셋 |
| 충돌·조명·동작 | 메시 및 발광 재질까지만 제공 | 엔진의 NavMesh·충돌·실제 광원·애니메이션은 별도 구현 |
| 게임 적용 | 기존 파일 보존, ID와 축척 제안 제공 | 게임의 이동·상호작용 구조를 모델 교체와 혼동하지 않음 |

## 수정한 시각 문제
도서관 계단과 서가의 겹침, 온실 지붕 중앙의 빈 부분, 공원 길 교차면의 겹침, 경기장 관중석의 경사를 확인하고 해당 모델을 다시 생성했다. 이 검토는 정적 메시와 렌더를 대상으로 하며 게임 캐릭터의 충돌 테스트를 대신하지 않는다.

## 제작·검토 한계
기존 게임 런타임의 모델 자동 교체와 실내 입장 연결은 수행하지 않았다. 계단·문·뽑기 기계·회전목마는 정적 메시다. 외관과 실내는 정확히 겹치는 실측 평면이 아니다.

`C:/Users/SSAFY/.codex/skills/gstack/office-hours/SKILL.md`의 시작 도구와 독립 Spec review prepare가 exit 1, 출력 없이 종료했다. 독립 검토 미실행 상태를 모델 검증 PASS와 구분한다.

## 사진 배포
작업 폴더 references에는 검색 결과 PNG와 텍스트를 보관한다. ZIP에는 검색어·URL 기록만 포함하고 타인의 원본 사진이나 검색 화면은 넣지 않는다. 신규 모델은 직접 생성한 메시와 상수 PBR 재질, 재사용 DDP는 자체 제작한 내장 패널 텍스처를 쓴다.
'''
(ROOT/'docs/DECISIONS.md').write_text(decisions,encoding='utf-8')
viewer=ROOT/'viewer.html';s=viewer.read_text(encoding='utf-8').replace('new THREE.PlaneGeometry(250,250)','new THREE.PlaneGeometry(1000,1000)');viewer.write_text(s,encoding='utf-8')
server=ROOT/'serve.mjs';s=server.read_text().replace('||4190','||4194');server.write_text(s)
# Retain initial catalog creation, then compose the full inventory and bundle.
p=ROOT/'scripts/package.py';s=p.read_text(encoding='utf-8');s=s.split("if len(list((ROOT/'renders')")[0];s+="\nimport runpy\nrunpy.run_path(str(ROOT/'scripts/extend_catalog.py'))\nrunpy.run_path(str(ROOT/'scripts/finalize.py'))\n";p.write_text(s,encoding='utf-8')
(ROOT/'reports/spec-review-status.json').write_text(json.dumps({'status':'UNREVIEWED','cause':'gstack-skill-start and gstack-office-hours-review prepare returned exit 1 with empty stdout','model_validation':'separate report validation.json'},indent=2))
print('DOCS_UPDATED')
