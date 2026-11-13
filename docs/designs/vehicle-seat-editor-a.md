# A: 차량 착석 위치 편집

## 단계와 지원 범위

A 구현·검증 작업이다. B 채팅 편집과 C 새 품질 경고는 미착수이며 A 사용자 합격 전 시작하지 않는다.

- 편집: 서버 `generated_assets → generation_jobs.generation_mode`가 `GAME_DESIGN` 또는 `REALISTIC_PHOTO`인 ACTIVE 소유 차량. 비활성 생성 자산은 제외한다.
- 기본 지급·카탈로그(PROCEDURAL)·LEGACY 생성·옛 브라우저 그린 탈것은 이번 편집 대상이 아니다. 기존 조회·탑승·조수석 동작을 유지한다.
- 외형 metadata는 `vehicle_instances`의 개별 `owned_asset_id`에 저장한다. 공유 artifact/GLB, 성능 템플릿, 충돌체, 무게중심은 수정하지 않는다. 원본 파일을 재생성하지 않는다.
- 카탈로그 customization preset은 `active_customization_id`로 연결되는 별도 계약이다. A는 이를 확장하지 않는다. 소유 차량별 저장이므로 같은 artifact를 사용하는 다른 인스턴스를 갱신하지 않는다.

## 기존 기능 조사

`SaveService`는 생성 artifact를 검사·저장하고 소유 차량/인스턴스를 만든다. 목록·활성 차량은 같은 외형을 읽는다. `myVehicle.fitBody`는 GLB bounds를 기본 차량의 길이·폭·높이에 맞는 균일 배율로 줄이고, 가로/세로 중심 및 바닥을 맞춘다. `driverSeat`는 자동 좌석과 엉덩이 높이에 따라 운전자·조수석 크기를 보정한다. 브라우저 그린 탈것의 `drawing3d/chassis`에는 별도의 실루엣 기반 자동 좌석 계산이 있다. A는 자동 계산 자체를 바꾸지 않으며 수동 설정이 있으면 운전자 시각적 배치만 마지막에 적용한다.

다른 주민 화면은 서버가 검증한 `IslandVehicles.Card`와 외형 revision을 사용한다. 기존 `vehicle-appearance` 알림에 착석값을 추가한다. 모델을 다시 다운로드할 필요가 없다. 소켓 전파 테스트와 실제 다중 사용자 화면 검증은 별개다.

기존 worker `vehicle_quality.py`에는 비율·연결 조각 등의 검사와 보정이 이미 있고 `glb_check`, backend `GlbValidator`가 기술 검사를 담당한다. 이번에는 수정하지 않는다. NPC는 로컬 direct Ollama 또는 EC2 큐를 PC relay가 poll하는 구조다. 운영 localhost는 PC를 뜻하지 않는다. A는 LLM·relay 연결을 추가하거나 시작하지 않는다.

## 저장 계약

기존 `vehicle_instances.appearance_config_json`에 선택적 `seat`를 추가한다. migration 없음.

```json
{
  "schemaVersion": 1,
  "paint": {"primary": null},
  "seat": {
    "schemaVersion": 1,
    "position": [0, 1.0, 0],
    "yawDegrees": 0,
    "avatarScale": 0.7
  }
}
```

- 원점: `fitBody` 후 차체 bounds의 X/Z 중심, Y 바닥. 차량 root local 좌표계이며 world 위치는 저장하지 않는다.
- `position`: `[x / 차체폭, (y - 바닥) / 차체높이, z / 차체길이]`. UI는 폭·높이·길이 배수로 표시한다. 실제 cm/m와 연결하지 않는다.
- 앞은 +Z, 위는 +Y. 운전자가 +Z를 볼 때 +X는 왼쪽, −X는 오른쪽이다. yaw 0은 전방, 양수는 왼쪽 회전이다.
- 범위: X/Z −2~2배, Y −1~3배, 방향 −180~180도, 크기 0.1~2배. 모델 bounds 기반 범위로 지붕·몸통 위 착석을 허용한다. 일반 자동차 운전석 밖이라는 이유로 거절하지 않는다.
- `avatarScale` 1배는 서 있는 캐릭터 전체 키가 정규화된 차체의 최대 치수의 절반인 기준이다. 0.1~2배이므로 키는 최대 치수의 5~100% 범위다. 실제 캐릭터 키(모자 포함)와 차량 root 배율도 반영한다. 작고 긴 모델·높고 얇은 모델 모두 차체 크기에 비례하도록 제한한다. 앉은 캐릭터 root가 아니라 엉덩이 기준점을 선택점에 맞춘다.
- 누락·null·미지원 버전·깨진 기존 값은 자동 착석이다. 새 쓰기는 유한 숫자·정확한 필드·버전·범위를 엄격하게 검사한다. 0 위치·0 방향은 유효하다.
- 미리보기·내 운전자·다른 주민 운전자는 `seatEdit.applySeat`와 같은 bounds 변환을 사용한다. 조수석에는 수동 운전자값을 적용하지 않는다.
- 네트워크 이동·재접속 위치 저장은 기존 템플릿 운전자 위치를 사용한다. 시각적 좌석을 멀리 옮겨도 이동 보안 거리 제한이나 물리 위치를 바꾸지 않는다. 빌린 차·면허시험 대여차·브라우저 그린 탈것을 띄운 동안 자기 차량 저장 결과를 그 임시 차체에 적용하지 않는다.

### API와 충돌

- `GET /api/v1/me/vehicles/seat-editor`: 서버 계정 허용 여부와 지원 소유 차량 ID 목록.
- `GET /api/v1/me/vehicles/{id}/seat`: 최신 전체 외형·revision 조회.
- `PUT /api/v1/me/vehicles/{id}/seat`: `{expectedRevision, seat}`. `seat:null`은 자동값 복원. 대상은 URL의 현재 차량으로 고정한다.
- 저장은 기존 `appearance_revision`과 소유자·ACTIVE 조건을 같은 SQL compare-and-set에서 검사한다. 오래된 저장은 409 `APPEARANCE_REVISION_CONFLICT`다.
- 기존 색/바퀴 API는 저장된 seat를 보존한다. 해당 API로 seat 변경을 우회할 수 없다.
- 저장 기준 상태 / 초안 / 저장 전 undo·redo를 분리한다. 초기화는 undo 가능한 초안 변경이다. 취소는 기준 상태로 돌아간다. 저장 성공 시 이력을 비운다.
- 충돌 시 초안을 유지하고 명시적 재조회 후 재검토·저장한다. 이전 revision의 재조회와 계정/차량 전환·unmount 후 응답을 무시한다. 재접속은 저장된 값만 복원하며 대화·undo 이력을 저장하지 않는다.

## 활성화·배포·복구

- `VEHICLE_SEAT_ENABLED=false`가 기본값이다. `true`와 정확한 `VEHICLE_SEAT_PLAYER_IDS` 목록이 모두 있어야 편집 UI·조회·저장이 허용된다. 관리자도 자동 허용하지 않는다.
- `VEHICLE_AI_V2_ENABLED` 등 생성 베타 설정은 변경하지 않는다. A 설정은 생성 접수·worker·Pod를 시작하지 않는다. B/C 활성화 설정은 아직 구현하지 않는다.
- 비활성화: 위 seat 플래그 false 후 정규 재시작. 새 진입·조회·저장이 차단되고 저장된 시각 설정은 남는다. 이미 열린 화면은 요청 시 거절될 수 있으며 자동으로 닫히지는 않는다. 설정 복원은 초기화 후 명시적 저장. 과거 바이너리로 롤백하면 seat를 읽지 않아 자동 착석한다. 롤백 중 과거 외형 쓰기는 새 metadata를 보존하지 않을 수 있으므로 원인 확인 전 외형 수정을 피한다.
- develop 전용 MR과 필수 CI 성공 후 검증된 `scripts/Enable-MrAutoMerge.ps1`을 사용한다. 운영은 `docs/release-branch-workflow.md`의 master 승격·배포를 따른다. 예약 외 수동 승격은 포함 변경·영향을 확인하고 사용자 승인을 받아야 한다.
- 정확한 본인 계정 UUID와 운영 버전·설정은 별도 확인해야 한다. 운영 DB에 시험 차량을 임의 삽입하지 않는다. 시험 차량이 없으면 기존 소유 차량 선택 또는 승인받은 실제 생성 절차가 필요하다.

## 검증과 사용자 절차

자동 테스트는 좌표·rotation/scale·여러 모델 크기·0값·기본값·상태 이력·저장 실패/충돌·소유권·입력 거부·로컬/원격 모델 metadata·소켓 전파를 검사한다. 격리 fixture는 실제 Hunyuan 생성 결과가 아니다.

실제 배포 후 본인 계정으로 자동차 메뉴(G 또는 휴대폰) → 내 차 → 지원 차량의 **착석 편집**:

1. GAME_DESIGN / REALISTIC_PHOTO 저장 차량 각각 선택.
2. 카메라 회전과 표면 선택 모드를 번갈아 사용, 차체 표면 선택점 확인.
3. 위치·방향·크기 조절, undo/redo, 초기화·취소·저장 확인. 모바일에서도 버튼·숫자·슬라이더 확인.
4. 새로고침·재접속 후 저장값 확인. 두 창 저장 충돌 시 초안 유지·재조회·재저장 확인.
5. 게임 탑승과 미리보기 비교, 다른 계정 화면에서 동일 착석 확인.
6. 기본/옛 차량과 조수석 회귀 확인.

브라우저·운영·멀티 사용자·모바일 미실행 항목은 자동 테스트 통과로 대체하지 않는다. A 사용자 합격을 확인한 다음에만 B를 시작한다.
