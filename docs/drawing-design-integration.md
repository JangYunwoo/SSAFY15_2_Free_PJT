# 그림 기반 헤어·의상·가구 연결

## 현재 동작

편집샵·옷장·미용실·가구점·가구 배치 화면의 `직접 그려서 만들기`에서 그림을 그리고 이름을 정해 보관한다.
PNG 그림은 회원이면 `player_creations`에, 손님이면 현재 브라우저 접속에 종류별 최대 20개 저장된다. 서버 인벤토리·구매·거래소와는 별개다.
헤어는 외부 생성 서비스 없이 현재 3D 머리 표면을 직접 칠한다. Raycaster로 고른 표면의 UV에 브러시를 찍어 결과를 즉시 미리 보고, 회원이 적용하면 텍스처 UUID와 헤어 템플릿을 customization에 저장해 다른 주민 화면에서도 동일하게 렌더링한다. 기존 앞모습 그림은 호환을 위해 계속 표시한다.
의상·가구는 AI 미연결 상태에서 `연결 대기`를 표시하고 생성·적용을 성공 처리하지 않는다.
그림을 수정한 뒤에는 `그림 보관`을 다시 눌러 새로운 시안을 만들고 선택한다.

## 연결 지점

의상·가구의 생성형 연결은 `frontend/src/api/designApi.js`의 provider에 다음 함수를 구현하거나,
아래 HTTP API 구현 후 `VITE_DESIGN_API_ENABLED=true`를 설정한다. 기본값은 미연결이다.
이 문서의 API는 미래 계약이며 현재 Spring 서버에는 구현되어 있지 않다.

| 함수 | HTTP | 내용 |
|---|---|---|
| create(input,key) | POST `/api/v1/design-jobs` | 생성 접수, Idempotency-Key 필요 |
| get(jobId) | GET `/api/v1/design-jobs/{jobId}` | 상태·진행률·검증된 GLB URL |
| apply(jobId,key) | POST `/api/v1/me/designs/{jobId}/apply` | 계정 소유권·모델 검사·장착/가구 등록, Idempotency-Key 필요 |

입력: `{kind:'top'|'furniture',name,image:PNG_data_url,target:{slot,characterType,upAxis:'Y',forwardAxis:'+Z'}}`.
실제 연결 시 큰 이미지는 차 만들기처럼 presign 업로드로 바꾸고 파일 ID를 전달하는 것을 권장한다.
상태 응답: `{jobId,status,progressPercent,errorMessage?,artifact?:{modelUrl}}`.
종료 상태: `SUCCEEDED`, `FAILED`, `CANCELLED`, `TIMEOUT`.

적용 응답은 `playerId`와 MVP6 customization의 `look,inventory,house,coins,revision,configured`를 포함한다.
현재 계정과 playerId가 다르면 엔진이 적용하지 않는다. 서버는 세션에서 소유자를 결정하고 결과를 영구 저장해야 한다.
그린 헤어는 사람 전용이다. 의상은 사람·동물 모두를 지원하는 템플릿에 맞춰야 한다.
가구는 보관함에 추가한 뒤 기존 집 배치 규칙으로 배치한다.

**생성된 임의 GLB를 반환하는 것만으로 착용이 완성되지는 않는다.**
서버/작업자는 캐릭터의 크기·머리 앵커·의상의 몸통/팔 리깅과 가구 footprint를 검사해야 한다.
현재 렌더러는 기존 catalog 아이템을 그리므로 신규 생성 모델용 카탈로그와 슬롯별 GLB 장착 어댑터도 실제 연결 단계에서 추가해야 한다.
헤어 경로는 절차형 곡면 메시와 서버 저장 API까지 구현한다. 그림의 선과 색을 머리에 입히는 방식이며 AI로 새로운 GLB를 생성하거나 머리카락 가닥을 리깅하지는 않는다. 의상·가구 경로는 그림 보관 UI·작업 상태·미리보기·적용 응답의 연결 경계만 제공한다.

## OSS 후보

- Hunyuan3D-2: https://github.com/Tencent-Hunyuan/Hunyuan3D-2 — 기존 자동차 작업자 재사용 후보. 자체 라이선스 확인 필요.
- TripoSR: https://github.com/VAST-AI-Research/TripoSR — 단일 이미지 기반 3D 재구성 후보, MIT.
- TRELLIS: https://github.com/microsoft/TRELLIS — 이미지 기반 3D 자산 생성 비교 후보.
- Three.js GLTFLoader: https://threejs.org/docs/pages/GLTFLoader.html — GLB 로딩.
- Blender: https://github.com/blender/blender — 착용 모델 크기·앵커·리깅·UV 보정.

모델 라이브러리와 학습 가중치의 이용 조건은 각각 확인한다. 현재 커스텀 캐릭터는 VRM이 아니므로 three-vrm을 바로 도입하지 않는다.
