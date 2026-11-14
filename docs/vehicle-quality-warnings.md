# 차량 품질 경고 v1

## 기존 검사와 새 관찰의 구분

기존 `GlbValidator`의 컨테이너·외부 참조·수치·scene/mesh/texture budget·바닥/원점/치수·파일/폴리곤 검사와 worker의 필수 검사는 변경하지 않는다. 기존 실패는 그대로 생성 실패와 저장 차단 대상이다. 정산·환불·취소·재시도·템플릿 대체 정책은 변경하지 않는다.

새 `VehicleQualityWarnings`는 서버가 이미 실제 GLB에서 측정한 `GlbValidator.Report.measured`를 재사용한다. GLB 재다운로드·재파싱·후보 생성·유료 재생성이 없다. 추가 형태 계산은 세 치수의 min/max와 나눗셈만 수행하는 일정한 작업이며 파일/mesh 크기에 따라 커지지 않는다. 별도 네트워크나 장시간 모델 검사가 없다. 기존 GLB 읽기 절대 상한 128MiB와 작업에 고정된 profile/template 예산은 그대로다. 기본 seoul-car 규격은 파일 20MiB, node256/mesh64/material16/texture8/2048px 등이며, 실제 작업 기준은 profile/template에 고정된 값이다.

이것은 미관 합격 검사나 원본 유사도 점수가 아니다. 분리된 조각·실루엣/색상 유사도·재질 정확도·좌석 표면 관통·사람의 만족도는 새 검사에서 측정하지 않는다. UI도 이 한계를 표시한다. 기존 worker의 `vehicle-quality-v2` 결과와 새 경고 v1을 혼동하지 않는다. GAME_DESIGN/REALISTIC_PHOTO의 기존 native 모델 경로와 LEGACY의 기존 템플릿 대체 처리는 그대로다.

## 정책과 근거

버전: `schemaVersion=1`, `policyVersion=vehicle-warnings-v1`. 상태는 OK(측정 항목 경고 없음), WARNING, UNAVAILABLE, NOT_APPLICABLE, NOT_RUN이다. `passed`나 미관 점수는 만들지 않는다. UNAVAILABLE는 통과가 아니다. 필수 검사 실패면 NOT_RUN이며 기술적 차단 상태를 그대로 전달한다.

- **VERY_THIN_BOUNDS**: 서버 측정 min(width,height,length)/max(...) < 0.1. 절대 길이·특정 차축·바퀴 유무·일반 자동차 외형을 요구하지 않는다. 1:10보다 얇은 치수가 있는지 확인하도록 하는 파일럿 경고다. 경계 부동소수점 오차 1e-9는 경고로 올리지 않는다. 기존 seoul-car 허용 범위의 6.5×1.8×0.6 모델(비율 약 .0923)은 필수 검사를 통과하면서 이 경고만 표시할 수 있다. 기본 fixture 4.3×1.8×1.45는 경고가 없다. 실제 사용자 만족도와의 상관을 검증해 보정한 기준은 아니다.
- GAME_DESIGN과 REALISTIC_PHOTO 모두 자유로운 모양을 허용하는 동일한 치수 관찰만 한다. 화면에서는 전자의 스타일 자유와 후자의 원본·재질 평가 미포함을 구분한다. 고양이 버스/물고기/로봇/바퀴 없는 모델을 분류하거나 차단하지 않는다. 의도적으로 얇은 모양도 저장·탑승할 수 있다.
- LEGACY는 새 형태/좌석 경고 NOT_APPLICABLE이다. 기존 기술 검사와 조회·탑승은 유지한다.
- **SEAT_FAR_FROM_BOUNDS**: 마지막 저장된 A 좌석의 정규화된 엉덩이 기준점과 차체 local bbox의 거리만 본다. bbox x/z=[-.5,.5], y=[0,1]에서 축 방향으로 추가 0.5차체치수보다 크게 벗어나면 경고한다. 지붕 y=1.2 같은 점을 일반 운전석 밖이라는 이유로 차단하지 않는다. 실제 표면·내부 관통 검사가 아니다. A의 허용 범위와 물리·주행은 변경하지 않는다.
- 자동 좌석은 수동 좌석 관찰 N/A. 누락·잘못된/미지원 좌석 metadata는 기존 A 읽기 fallback을 유지하고 새 경고 결과만 UNAVAILABLE로 표시한다. 새 저장 요청의 엄격한 A 검증은 유지한다.

## 저장·권한·화면

새 생성 결과는 기존 `generation_artifacts.validation_report_json.qualityWarnings`에 버전·상태·사유 코드·측정 항목·임계값·미측정 항목을 저장한다. 새 migration은 없다. 필수 보고서의 passed/failures/checked/measured는 변경하지 않는다. 선택적 검사 예외는 CHECK_ERROR/UNAVAILABLE로 기록하며 유효한 결과의 생성 성공을 실패로 바꾸지 않는다.

저장된 차량의 generated_asset→artifact 연결을 사용한다. 공용 GLB를 수정하지 않는다. 좌석 경고는 각 owned instance의 현재 저장된 appearance 좌석에서 계산하며 shared artifact에 다른 소유자의 좌석 값을 쓰지 않는다. 좌석 경고 이력 전체를 별도로 보관하지 않는다.

기능 전의 보고서는 **이미 보관된 서버 측정치**만 재사용할 수 있으며 source=ARCHIVED_SERVER_MEASUREMENTS로 표시한다. 새 GLB 검사나 과거 시점의 C 검사를 수행했다고 주장하지 않는다. 측정치/필수 기록 누락·초과 크기·미지원 새 보고서 버전·검사 오류는 UNAVAILABLE다. 새 조회용 보고서 파싱은 256Ki 문자로 제한한다.

`GET /api/v1/me/vehicles/{ownedAssetId}/quality`는 서버의 C UUID 허용 목록과 ACTIVE 차량 소유권·유형·generated_asset 상태를 검사한다. 꺼졌거나 대상 계정이 아니면 enabled=false만 반환한다. 저장된 새 경고 필드는 일반 generation detail에서도 해당 소유자의 C 게이트가 허용할 때만 노출한다. 원래 저장 자산의 generation metadata에는 artifact 식별자만 들어가므로 새 경고를 다른 소유자의 customization과 섞지 않는다. fish 등 다른 profile 작업에는 적용하지 않는다.

사용자 화면은 생성 결과의 추가 경고 영역과 **내 차→착석 편집 하단의 자동 검사 기록**이다. 저장 후 revision 변경 시 다시 조회하며 차량·계정·revision이 바뀐 이전 응답을 표시하지 않는다. API/검사 조회 실패에도 수동 편집·취소·저장을 잠그지 않는다. 경고와 오류는 저장 버튼·탑승 API를 차단하지 않는다.

## 설정·배포

- `VEHICLE_QUALITY_WARNINGS_ENABLED=false` 기본.
- `VEHICLE_QUALITY_PLAYER_IDS=` 기본 빈 값, 정확한 player UUID만 허용하며 관리자 자동 허용도 없다.
- C는 A enabled/chat/AI 생성 베타 플래그와 독립이다. 검사 오류나 flag OFF가 필수 검사를 끄지 않는다.
- 공용 worker 완료 경로에서도 서버에 저장된 job requester UUID로 대상을 고정한다. worker metadata의 사용자/모드/점수는 새 경고 판정의 권한 근거가 아니다.
- 처음에는 검증된 test1234 player UUID만 설정한다. 생성 베타를 켜거나 RunPod를 시작할 필요가 없다.
- 끄려면 C enabled=false 후 정규 운영 재활성화. A/B 설정과 저장값은 유지한다. 롤백은 정규 이전 태그 활성화 또는 revert MR 절차를 따른다.

## 검증 구분

격리된 Testcontainers/S3 fixture로 필수 GLB 검사→worker 완료→경고 기록→일반 저장→보유 차량 조회를 검증한다. 정상/경고만 발생/손상 모델/검사 예외/flag OFF/비소유/두 모드/LEGACY/비정상 좌석을 확인한다. 기존 생성·정산·취소·재시도·저장 회귀는 affected-tests가 선택한 generation/vehicle 테스트로 확인한다.

실제 Hunyuan 결과의 추가 생성·운영 가짜 데이터 삽입·AI 브라우저 조작은 하지 않는다. 실제 3D 형태·착석·주행·만족도는 사용자의 마지막 통합 검증 대상이다. fixture를 실제 AI 생성 결과로 보고하지 않는다.
