# shared/vehicle-customization — 차량 꾸미기 공통 계약 (정본)

프런트엔드·백엔드·Python worker 가 **같은 파일**을 읽는다. 각 언어는 adapter 와 conformance test 만 둔다.
이 폴더의 계약 파일은 통합 리드만 수정한다. 사람이 읽는 API 설명은 `docs/api/vehicle-customization-api.md`.

| 파일 | 내용 |
|---|---|
| `customization-v1.schema.json` | Customization v1 JSON Schema (draft 2020-12, schema subset 만 사용) |
| `templates/seoul-car.v1.json` | VehicleTemplate v1 manifest: projection, 마스크 정의, 합성 순서·식, 3D decal surface |
| `templates/seoul-car/v1/*.png` | body / secondary / protected 마스크와 편집기 바탕 그림 (raw RGBA SHA-256 은 manifest) |
| `stock-decals.v1.json`, `stock-decals/*.png` | stock decal allowlist (서버 검증·편집기 목록) |
| `contract.v1.json` | 한도, source 전이, 분석 job 상태 전이, 오류 코드 |
| `fixtures/schema-cases.v1.json` | schema conformance 46 케이스 |
| `fixtures/composite-cases.v1.json` | 합성 golden: Python 독립 구현이 계산한 pixel probe + frontend 가 기록한 raw RGBA SHA-256 |
| `fixtures/photo-cases.v1.json`, `fixtures/photos/` | 사진 분석 golden (합성 사진) |
| `fixtures/three-poses.v1.json` | 3D screenshot pose·renderer 고정값 |
| `templates/chassis-sides.v1.json` | 차종 박스 옆면 영역 · 마스크 해시 (예전 절차형 차체 · 실제 차 모델을 못 받은 화면) |
| `templates/chassis-sides.v2.json` | v1 박스 영역 + 실제 차 모델별 옆면 영역(`models`, 차체 GLB 를 옆에서 본 깊이 버퍼 · `runs` 모양) · 차종 기본 모델(`classDefault`). 백엔드 `ChassisFit` · worker `design.py` 가 판정에 쓴다 |
| `fixtures/chassis-fit-cases.v1.json`, `fixtures/chassis-fit-cases.v2.json` | 스티커 맞음 판정 golden: 프런트 `decalFit.js` 결과 (v1 차종 박스 · v2 실제 차 모델별) |

자산 다시 만들기 (결과 해시가 바뀌면 계약 변경이다):

```bash
node shared/vehicle-customization/tools/build-template-assets.mjs          # 마스크·stock PNG + manifest 해시
node shared/vehicle-customization/tools/build-template-assets.mjs --check  # 커밋된 PNG 가 manifest 와 같은지
python shared/vehicle-customization/tools/build_golden_fixtures.py         # 합성 probe (Pillow)
python shared/vehicle-customization/tools/build_photo_fixtures.py          # 사진 fixture (Pillow)
cd frontend && node scripts/build-chassis-sides.mjs                       # 차종 · 실제 차 모델 옆면 영역 + 맞음 판정 golden (--check)
```

백엔드는 `build.gradle` 의 `srcDir '../shared'` 로 classpath 루트에서 `vehicle-customization/...` 로 읽는다.
