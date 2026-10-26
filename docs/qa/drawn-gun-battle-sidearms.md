# 권총·샷건 무료 에셋과 전투 연출

후속 실제 서버 검수: [4계정·6개 기본/그림 총기 케이스 다중 접속 통과](drawn-gun-battle-multiplayer.md).

라이플에 적용했던 무료 에셋 경로를 권총·샷건으로 확장했다. 기존 주민과 어울리는 스타일의 3D 모델이며, 실사 밀리터리 에셋으로 스타일을 변경한 작업은 아니다.

## 원본과 배포

- 원본: [Kenney Blaster Kit 2.1](https://kenney.nl/assets/blaster-kit), **CC0-1.0**.
- 권총: `blaster-b`, 원본 GLB SHA-256 `7df4457ed864bc0714fc33059ac56d198304092093b1e78dc407b6c829945a4f`.
- 샷건: `blaster-g`, 원본 GLB SHA-256 `1798d7ff656116d04df516dffceceea3be174598a384a48d632b0ef1adf204cd`.
- 원본 메시를 유지하고 팔레트를 짙은 금속색과 차분한 청동색으로 변경했다. 런타임에서 금속 재질, 슬라이드·탄창 밑판·펌프·장전구·장전용 탄피를 더했다.
- `assets/battle-royale/models/{pistol,shotgun}/`과 `frontend/public/battle-assets/models/{pistol,shotgun}/`에 GLB, 외부 팔레트, 원본 `LICENSE.txt`, 다운로드 출처와 해시가 있는 `source.json`을 함께 보관한다. 실행 시 외부 CDN이나 유료 계정이 필요하지 않다.
- 재현: `node tools/battle-assets/import-free-sidearms.mjs <압축을 푼 Kenney 폴더>`. `sharp`가 필요하며, 별도 런타임에 설치되어 있으면 `SHARP_MODULE`로 경로를 지정한다.

## 동작

- 각 카테고리에 저장한 그림이 **없을 때만** 기본 모델을 사용한다. 그림이 있으면 픽셀·손잡이·총구·스코프를 기존 입체화 경로로 표시한다. 저장 규격과 계정 데이터는 변경하지 않는다.
- 작업실의 **기본 권총 체험 / 기본 샷건 체험**은 그림을 덮어쓰지 않고 기본 모델을 사격장에서 보여준다. 기존 **사격 연습 · 기록 없음**은 내 그림을 우선한다.
- 기본 외형은 1/3인칭, 상대 플레이어와 바닥 픽업에 적용된다. 모델 로딩에 실패하면 기존 그림 외형으로 돌아간다.
- 권총: 짧고 빠르게 복귀하는 반동, 움직이는 슬라이드, 작은 황동 탄피, 짧은 총구 빛과 연기. 장전 시 탄창 밑판이 내려갔다 복귀한다.
- 샷건: 더 크고 천천히 복귀하는 반동, 총구 빛·연기, 발사 뒤 펌프와 받치는 손의 움직임. 붉은 탄피는 발사당 하나만 지연 배출하며, 산탄 수만큼 복제하지 않는다. 장전구에는 부족한 탄수에 맞춘 탄피 삽입 연출을 표시한다.
- 명중은 실제 충돌 좌표를 사용한다. 권총은 작은 입자, 샷건은 산탄별 작은 타격 효과를 겹치고 캐릭터 반응을 더한다. 산탄 6발당 화면 전체를 덮는 큰 효과 6개를 만들지 않는다.
- 총구·배출구는 시각 좌표이며 기존 서버의 발사 원점, 피해, 탄수, 연사 간격, 산탄 수, 확대율은 변경하지 않는다.
- 효과는 활성 입자 80개, 지연 배출 16개로 제한한다. 재시작 시 지연 탄피도 취소한다. 움직임 줄이기 설정에서는 빛·탄피를 끄고 시각 반동·슬라이드·펌프 움직임을 줄인다.

## 검증과 재현

- 단위/회귀: frontend에서 `node --test tests/battle-sidearms.test.js tests/battle-rifle.test.js tests/battle-royale.test.js`.
- 브라우저: Vite 실행 후 `node tests/battle-sidearms-smoke.mjs`. 필요 시 `PLAYWRIGHT_MODULE`, `PLAYWRIGHT_BROWSERS_PATH`, `BATTLE_PREVIEW_URL` 지정.
- 검수 화면: `/tests/fixtures/battle-rifle.html?category=pistol` 또는 `?category=shotgun`.
- 자동 검수는 실제 WebGL 렌더러와 게임 업데이트/사격장/프레젠테이션을 사용한다. `manual=1`에서는 입력 캡처와 난수를 고정하고, 기계 부품과 탄피의 시간은 명시적으로 진행해 재현한다. 실제 포인터 잠금이나 서버 다중 접속 검증과 구별한다.
- 화면과 기계 검증 결과: `docs/evidence/battle-demo/sidearms/`. 라이플 회귀 검수는 기존 `tests/battle-rifle-smoke.mjs`로 별도 실행한다.

## 실행 결과

- 프론트엔드 전체 `npm test`: **795개 통과, 실패 0**. `unit-tests.log` 참조.
- `npm run build`: 성공. 기존 대형 청크 경고는 남아 있다. `build.log` 참조.
- Chromium 실제 렌더 검수: 권총·샷건의 1/3인칭, 상대와 바닥 픽업, 저장 그림과 스코프, 탄수·피해, 기계 부품 움직임, 장전 복귀, 피격 방향, 재시작 정리, 작은 화면과 움직임 줄이기 통과. 페이지 오류 및 400 이상 에셋 응답 없음.
- 고정 난수 사격: 권총 1발 소비 / 1회 명중 / 피해 20. 샷건 1발 소비 / 산탄 6회 명중 / 피해 42 / 지연 탄피 1개. 실제 밸런스 값과 일치한다.
