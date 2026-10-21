# 그림 기반 헤어·의상·가구 연결 준비

## 현재 동작

편집샵·옷장·미용실·가구점·가구 배치 화면의 `직접 그려서 만들기`에서 그림을 그리고 이름을 정해 보관한다.
PNG 그림은 계정별 브라우저 보관함에 최대 20개 저장된다. 서버 인벤토리·구매·거래소와는 별개다.
AI 미연결 상태에서는 `연결 대기`를 표시하고 생성·적용은 성공 처리하지 않는다.
그림을 수정한 뒤에는 `그림 보관`을 다시 눌러 새로운 시안을 만들고 선택한다.

## 연결 지점

`frontend/src/api/designApi.js`의 provider에 다음 함수를 구현하거나,
아래 HTTP API 구현 후 `VITE_DESIGN_API_ENABLED=true`를 설정한다. 기본값은 미연결이다.
이 문서의 API는 미래 계약이며 현재 Spring 서버에는 구현되어 있지 않다.

| 함수 | HTTP | 내용 |
|---|---|---|
| create(input,key) | POST `/api/v1/design-jobs` | 생성 접수, Idempotency-Key 필요 |
| get(jobId) | GET `/api/v1/design-jobs/{jobId}` | 상태·진행률·검증된 GLB URL |
| apply(jobId,key) | POST `/api/v1/me/designs/{jobId}/apply` | 계정 소유권·모델 검사·장착/가구 등록, Idempotency-Key 필요 |

입력: `{kind:'top'|'hair'|'furniture',name,image:PNG_data_url,target:{slot,characterType,upAxis:'Y',forwardAxis:'+Z'}}`.
실제 연결 시 큰 이미지는 차 만들기처럼 presign 업로드로 바꾸고 파일 ID를 전달하는 것을 권장한다.
상태 응답: `{jobId,status,progressPercent,errorMessage?,artifact?:{modelUrl}}`.
종료 상태: `SUCCEEDED`, `FAILED`, `CANCELLED`, `TIMEOUT`.

적용 응답은 `playerId`와 MVP6 customization의 `look,inventory,house,coins,revision,configured`를 포함한다.
현재 계정과 playerId가 다르면 엔진이 적용하지 않는다. 서버는 세션에서 소유자를 결정하고 결과를 영구 저장해야 한다.
헤어는 사람 전용, 의상은 사람·동물 모두를 지원하는 템플릿에 맞춰야 한다.
가구는 보관함에 추가한 뒤 기존 집 배치 규칙으로 배치한다.

**생성된 임의 GLB를 반환하는 것만으로 착용이 완성되지는 않는다.**
서버/작업자는 캐릭터의 크기·머리 앵커·의상의 몸통/팔 리깅과 가구 footprint를 검사해야 한다.
현재 렌더러는 기존 catalog 아이템을 그리므로 신규 생성 모델용 카탈로그와 슬롯별 GLB 장착 어댑터도 실제 연결 단계에서 추가해야 한다.
이번 변경은 그림 보관 UI·작업 상태·미리보기·적용 응답 연결 경계를 제공하며, AI·신규 모델 리깅·서버 저장 API를 구현하지 않는다.

## OSS 후보

- Hunyuan3D-2: https://github.com/Tencent-Hunyuan/Hunyuan3D-2 — 기존 자동차 작업자 재사용 후보. 자체 라이선스 확인 필요.
- TripoSR: https://github.com/VAST-AI-Research/TripoSR — 단일 이미지 기반 3D 재구성 후보, MIT.
- TRELLIS: https://github.com/microsoft/TRELLIS — 이미지 기반 3D 자산 생성 비교 후보.
- Three.js GLTFLoader: https://threejs.org/docs/pages/GLTFLoader.html — GLB 로딩.
- Blender: https://github.com/blender/blender — 착용 모델 크기·앵커·리깅·UV 보정.

모델 라이브러리와 학습 가중치의 이용 조건은 각각 확인한다. 현재 커스텀 캐릭터는 VRM이 아니므로 three-vrm을 바로 도입하지 않는다.
