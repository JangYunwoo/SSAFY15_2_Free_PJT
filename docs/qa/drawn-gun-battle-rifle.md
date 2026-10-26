# 기본 라이플과 전투 피드백 개선

후속 실제 서버 검수: [4계정·6개 기본/그림 총기 케이스 다중 접속 통과](drawn-gun-battle-multiplayer.md).

대상: Three.js 배틀로얄의 기본 라이플 1정. 저장한 그림 총의 픽셀, 손잡이, 총구, 스코프와 계정 저장 규격은 유지한다.

## 무료 원본

- Kenney [Blaster Kit 2.1](https://kenney.nl/assets/blaster-kit), `blaster-a`, CC0-1.0.
- 실제 원본 GLB SHA-256: `d6d6fe0ec5baf21d7717449220799d45b95d2d663ace7b22612b255dc1a8b308`.
- 원본 라이선스와 출처는 `assets/battle-royale/models/rifle/` 및 런타임 배포 폴더의 `LICENSE.txt`, `source.json`에 포함한다.
- 보라색 팔레트를 짙은 금속색으로 변경하고, 런타임에서 금속 재질·리시버 홈·핀·손잡이/총구 정렬·독립 탄창 애니메이션을 적용했다. 실사 밀리터리 모델이 아닌 기존 주민과 맞는 스타일의 라이플이다.
- 재현: `node tools/battle-assets/import-free-rifle.mjs <Blaster Kit 압축을 푼 폴더>`. 이미지 처리는 설치된 `sharp`를 사용하고 필요하면 `SHARP_MODULE`에 해당 모듈 경로를 지정한다.

## 적용 범위

- 라이플에 저장된 그림이 없을 때만 기본 모델을 사용한다. 저장한 그림이 있으면 기존 입체화와 스코프를 그대로 사용한다. 권총과 샷건의 모델은 변경하지 않는다.
- 작업실의 **기본 라이플 체험**은 저장한 그림을 덮어쓰지 않고 기본 라이플을 로컬 사격장에서 보여준다. **사격 연습 · 기록 없음**은 기존처럼 내 그림을 적용한다.
- 기본 라이플은 1/3인칭, 상대 플레이어, 바닥 픽업에 같은 원본을 사용한다. GLB와 팔레트는 로컬 파일로 배포하며 외부 CDN에 의존하지 않는다.
- 발사: 기존 발사음/플립북과 동기화한 짧은 총구 조명, 연기, 탄피, 복귀하는 총 반동. 장전 시 탄창이 내려갔다 복귀한다.
- 명중: 실제 충돌 좌표에 입자와 플립북을 표시하고, 캐릭터에 짧은 피격 모션을 더한다. 자신이 맞으면 화면 피드백과 공격 방향을 표시한다. 방향을 알 수 없는 자기장 피해에는 이전 공격 방향을 재사용하지 않는다.
- 사격 연습도 실제 경기와 같은 `shot`/`impact` 효과 이벤트와 `hit` 확인 이벤트를 내보낸다. 피해·탄수·연사 간격·발사 원점과 서버 판정은 바꾸지 않았다.
- 입자는 최대 80개이며 수명이 끝나거나 경기를 재시작할 때 제거한다. 움직임 줄이기 환경에서는 총구 조명·탄피·카메라 롤을 끄고 반동/피격 모션을 줄인다.

## 검증 방법

- 단위/회귀 검사: `node --test tests/battle-rifle.test.js tests/battle-royale.test.js tests/battle-controls.test.js tests/battle-lighting.test.js` (frontend 폴더).
- 브라우저 검사: Vite 실행 후 `node tests/battle-rifle-smoke.mjs`. 필요 시 `PLAYWRIGHT_MODULE`, `PLAYWRIGHT_BROWSERS_PATH`, `BATTLE_PREVIEW_URL`을 지정한다.
- 로컬 검수 화면: `/tests/fixtures/battle-rifle.html`. 로그인/서버 없이 실제 맵·렌더러·사격장·전투 프레젠테이션을 사용한다.
- 브라우저 결과와 스크린샷: `docs/evidence/battle-demo/rifle/`. 실제 서버 다중 접속 검증과 구별한다.

## 실행 결과

- 프론트엔드 전체 `npm test`: **777/777 통과**.
- `npm run build`: 성공. 기존 대형 청크 경고는 남아 있다.
- Chromium + 실제 WebGL 렌더링: 기본 라이플, 1/3인칭, 저장 그림 보존, 사격/명중, WebAudio 재생, 탄창 복귀, 피격 방향 이벤트 재생, 재시작 정리, 960×600 화면, 움직임 줄이기 통과. 페이지 오류와 400 이상 응답 없음.
- 자동 검수는 `?manual=1`의 고정 프레임 게임 업데이트와 캡처된 입력을 제공하는 픽스처를 사용한다. 실제 브라우저 포인터 잠금·서버 다중 접속 테스트로 주장하지 않는다. 일반 검수 URL에서는 실제 마우스 잠금과 키보드 조작을 사용한다.
