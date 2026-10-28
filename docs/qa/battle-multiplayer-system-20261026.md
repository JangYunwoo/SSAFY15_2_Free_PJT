# 배틀 멀티플레이 구현·통합 검증 — 2026-10-26

기존 레이싱센터의 화면 언어를 따라 멀티플레이 방 찾기·방 생성·코드 참가·대기실·준비·방장 시작을 구현했다. 서버가 참가 자격과 시작 조건을 판정하며, 연결 중단·방장 이동·시작 취소·재접속·결과 화면을 게임과 연결했다. 현재 로컬 사용 주소는 **http://127.0.0.1:5173/battle-play.html**이다. 최신 정적 빌드와 백엔드 JAR가 이 주소에 반영됐음을 확인했다.

추가 요청에 따라 **멀티플레이를 배틀로얄의 기본 메인 화면**으로 바꿨다. 첫 진입부터 방 목록을 보여 주고 로딩 중 참가 동작을 비활성화한다. 메인에서 총 제작·연습, BOT 경기, 조작 설정으로 이동하며, 경기에서 나가거나 custom 결과의 다음 판을 누르면 메인으로 돌아간다. 메인의 Escape는 화면을 벗어나지 않고 모달만 닫는다. 이전 방 퇴장 완료를 기다린 뒤 참가를 다시 활성화해 예약이 남는 경합도 방지했다.

## 구현과 수정

- 레이싱센터의 Jua, 크림 패널, 갈색 글자, 빨간 주요 버튼, 제한적인 체크무늬를 참조했다. 기준 파일은 현재 작업 트리에 없는 `origin/HEAD:frontend/src/racing/center/RacingCenter.ts`와 `center.css`다.
- 공개 방 목록, 공개/비공개 생성, 6자리 코드 참가, 기존 방 재개, 준비 인원과 시작 불가 이유, 방장 표시, 퇴장을 제공한다. 비공개 방과 초대 코드는 공개 목록에 노출하지 않는다.
- custom 방은 4~8인, 전원 연결·준비 후 방장 요청으로 시작한다. 기존 빠른 매칭과 BOT 연습 흐름은 유지한다.
- 연결 중단은 준비 해제와 방장 승계를 일으킨다. 카운트다운 중 참가자 이탈은 시작을 취소한다. 이때 클라이언트도 HUD·카운트다운·무기 뷰·입력 의도·마우스 잠금을 정리하고 대기실로 돌아간다.
- 경기 중 단절은 발사 입력과 재생 중/디코딩 중 음향을 중단하고 재접속 상태를 표시한다. 동일 사용자로 재접속하고 사용자의 계속하기 동작으로 조작을 재개한다. 이미 들은 원격 음향은 반복하지 않는다.
- 실제 UI 검사에서 발견한 잘못된 참가 코드의 HTTP 500을 수정했다. survival 컨트롤러의 `ApiProblem`을 적절한 상태·코드·한국어 메시지로 응답하며, 다른 컨트롤러의 예외 정책을 넓히지 않았다. 수정 전 실패/수정 후 통과 MVC 증거는 `backend/.runtime/multiplayer-check/controller-errors-{before,after}.xml`이다.
- standalone 경기장의 상태 표시는 서버 스냅샷 변경에 반응하며, 대기실에서 경기 시간·생존 인원으로 잘못 표시하지 않는다. Jua 폰트 stylesheet도 실제 진입 HTML에 연결했다.

설계·API·상태 흐름은 설계 문서 (개발 작업 폴더의 로컬 기록, MR 미포함), UI 검수는 [UI 보고서](battle-multiplayer-ui-20261026.md)를 따른다.

## 검증 결과

서로 다른 범위의 검사이므로 아래 수를 하나의 총합으로 더하지 않는다.

| 범위 | 결과 | 증거 |
|---|---|---|
| 프런트엔드 전체 Node 검사 | **965/965**, 실패·취소·생략 0 | `frontend/.runtime/multiplayer-system/frontend-tests.txt` |
| 백엔드 Battle 검사 | **20개 클래스, 121/121**, 실패·생략 0 | `backend/build/test-results/multiplayer/TEST-*Battle*.xml` |
| 멀티플레이 UI 모델 | **8/8** | `frontend/tests/battle-multiplayer-ui.test.js` |
| Chrome UI fixture | **42개 검사**, 일반 화면 14행 + launcher 포함 6행, 가로 넘침 0, 예외 0 | `frontend/.runtime/multiplayer-ui/report.json` |
| 실제 앱 4계정 UI | **14개 흐름**, production preview, 브라우저 예외·계약 실패 0 | checks.json (개발 작업 폴더의 로컬 기록, MR 미포함) |
| 실제 Tomcat WS 공간 음향 | **18케이스**, 청취자 수신 36개 | `backend/build/reports/battle-spatial-audio.json` |
| Chrome 스테레오 PCM | **50개**: 수신 입력 36개 + 통제 조건 14개 | `frontend/.runtime/audio-qa/spatial-render.json` |
| 실제 4계정 음향 | **6시나리오**, 클라이언트별 수신 487·483·481·476프레임, 예외 0 | live.json (개발 작업 폴더의 로컬 기록, MR 미포함) |
| 현재 5173 제공 음원 | **39파일** SHA 일치, **45개** 음향 정의 디코딩·출력·루프 정지 검사 통과 | served-audio.json (개발 작업 폴더의 로컬 기록, MR 미포함) |
| production build | `npm run build` 성공 | `frontend/.runtime/multiplayer-system/build.txt` |
| 현재 5173/8080 반영 | HTML 및 참조 파일 9개 SHA 일치, CSRF 200, 실행 JAR SHA 일치 | delivery.json (개발 작업 폴더의 로컬 기록, MR 미포함) |

UI fixture는 100회 스냅샷에서도 버튼 identity·초점을 보존하고, 모달 Tab/Escape·호출 버튼 초점 복원·중복 요청 방지·오프라인 버튼·가상 gamepad 메뉴 탐색을 검사했다. standalone의 42px 상단 바 아래로 패널을 배치하며, PC 제목은 준비 버튼으로 스크롤한 뒤에도 보인다. 게임 HUD와 섬 내부 화면에는 이 공간 공제를 적용하지 않는다.

실제 앱 UI 검사는 mock REST/게임 WS를 사용하지 않았다. 별도 PostgreSQL DB와 독립 쿠키를 가진 Chrome context 4개에서 회원가입·로그인·CSRF·private 방 생성·코드 참가·전원 준비·시작·재접속을 수행했다. 기본 메인 진입, 작업실 왕복, 메인의 Escape, 설정 열기/닫기, BOT 경기 실제 시작 후 메인 복귀도 검사했다. 잘못된 코드에서도 모달과 오류가 유지되는지, 방장 승계, 카운트다운 취소 뒤 대기실 복원, 경기 중 재접속 뒤 사용자 동작으로 조작 재개, 서버 결과와 다음 경기 화면을 확인했다. 클라이언트별 실제 게임 프레임은 145·113·99·105개였다. 결과 검사는 세 참가자의 정상 퇴장으로 생존자 종료를 유도했다. 전투 완주 전체를 검사한 것으로 해석하지 않는다.

최종 UI 검증은 `frontend/dist`를 제공하는 production preview 5209 → backend 18093, DB `seoulisland_battle_multiplayer_20261026`를 사용했다. 기존 DB에 테스트 계정을 생성하지 않았다. `failure-*.png`는 작업 중 진단 자료이며 최종 통과 화면은 `entry.png`, `lobby-ready.png`, `match.png`, `result.png`다. 실행 환경이 managed sandbox로 바뀐 직후의 재검사는 로컬 접속 제한으로 실패했으며, 로컬 검증 서버/Chrome 실행 허용 후 42개 UI 검사와 14개 실제 흐름을 통과했다. 앱 실패 결과와 구분했다.

## 내 총성과 상대 총성

로컬 소리는 본인에게 확정된 발사 효과에서 재생하고, 원격 소리는 서버의 청취 이벤트만 사용한다. 본인의 원격 목록 제외, 중복 ID 제거, 같은 방 재접속 커서 유지, 방 이동 초기화, 무음/끊김 중 늦은 디코드 취소를 검사했다.

실제 네 계정은 정상 이동과 줍기로 무기를 획득했다. 권총·샷건·라이플 각각 본인 1회, 다른 세 명 각각 1회를 확인했다. 지속 라이플 입력은 확정 16발, 본인 단발 6회·버스트 1회·자동 1회, 다른 세 명 각각 개별 총성 16회를 수신했다. 여섯 MP3를 네 클라이언트에서 받은 24개 SHA가 원본과 일치하고, 실행 중 AudioContext와 양의 출력 RMS도 확인했다.

- 실제 이동: 47.87m의 gain 0.4와 12.35m의 gain 0.8을 확인했다.
- 실제 벽 뒤 5.09m: 익명 청취 이벤트, gain 0.55, 1400Hz lowpass가 적용됐다. 시야 밖 적의 actor ID나 정확한 좌표를 음향으로 추가 공개하지 않는다.
- PCM 렌더: 동쪽/서쪽의 좌우 RMS가 뒤바뀌고, 시선 90도에서 중앙, 180도에서 반대 방향이 됐다. gain 0.8/0.4/0.08은 RMS 0.01249/0.006247/0.001249, 사거리 밖은 무음이었다.
- 벽/개방 통제 조건은 같은 1.6m에서 RMS 비율 0.511이며, 차폐 필터의 고주파 감소도 측정됐다.

음향 전용 E2E는 WebGL 없는 fixture로 실제 게임 클라이언트·서버·오디오 그래프를 사용했다. 게임 UI E2E와 분리된 검사다. 저장된 PCM 렌더 입력은 최종 WS receipt의 모든 청취 cue 필드와 재대조해 불일치 0건이었다. 최종 receipt를 새로 렌더했다고 소급 주장하지 않는다. 세부 내용과 재실행은 [음향 보고서](battle-multiplayer-audio-20261026.md)를 따른다.

## 기존 사용 주소 반영

5173은 Vite preview가 `frontend/dist`를 제공한다. 다른 outDir만 빌드하면 사용 화면은 바뀌지 않으므로 기본 `npm run build`를 실행했다. 기존 8080의 오래된 복사 JAR는 프로세스 경로를 확인하고 교체했다. **기존 DB `seoulisland_battle_demo`를 그대로 사용**했으며 Flyway는 60개 migration을 검증하고 추가 migration 없이 기동했다.

- 실행 backend PID: `57704`, 포트 8080.
- 실행 JAR: `backend/.runtime/multiplayer-primary-20261026/server-20261026063236922.jar`.
- 빌드/실행 JAR SHA256: `859383f248a5fc2005cad482960e101f5b7cc428f8c6382ce8c5894c6d0b6ab2`.
- 5173 제공 HTML·참조 JS/CSS/폰트 stylesheet·링크 문서 9개와 로컬 dist 바이트가 일치했다. 제공 음원 manifest SHA는 `43244036aa36f009bfef01f5a639ea3366d1a74e1e861501be040016a8fadc79`로 원본과 같았다.

검증용 서버는 종료하고 기존 사용 주소의 preview와 새 8080 서버는 유지한다. 원래 작업 트리의 다른 변경은 보존했고 이번 작업으로 commit·push·외부 서비스 배포는 수행하지 않았다.

## 재실행과 한계

```powershell
# frontend
npm.cmd test
npm.cmd run build
node --test tests/battle-multiplayer-session.test.js tests/battle-multiplayer-ui.test.js tests/battle-multiplayer-audio.test.js

# 독립 검증 DB/서버에서만 실제 계정 생성 허용
$env:BATTLE_MULTIPLAYER_ALLOW_LIVE='1'
$env:BATTLE_MULTIPLAYER_URL='http://127.0.0.1:5209'
node tests/battle-multiplayer-system.mjs

# 현재 사용 주소의 정적 음원만 읽는 검사
$env:BATTLE_AUDIO_REPORT='../docs/evidence/battle-demo/multiplayer-system/served-audio.json'
node tests/battle-weapon-audio-served.mjs
```

Playwright/Chrome 경로는 필요하면 `PLAYWRIGHT_MODULE`, `CHROME_PATH`로 지정한다. 백엔드 재검사는 Java 21에서 `gradlew.bat test --tests '*Battle*' --console=plain --init-script .runtime/multiplayer-check/tests.init.gradle`를 사용했다.

이 결과는 localhost 네트워크다. WAN 지연·패킷 손실·서로 다른 물리 PC의 헤드폰/스피커 청취를 직접 검증하지 않았다. 기술 음향 검사는 autoplay 허용 옵션을 사용하므로 오디오 권한 UX 자체의 검사로 간주하지 않는다. 메뉴의 gamepad 탐색을 검사했으며 전체 FPS gamepad 조작을 인증한 것은 아니다. 방 상태는 기존 단일 서버 메모리 구조이며 서버 재시작 후 경기 복원·여러 서버의 방 분산은 구현 범위에 포함하지 않는다.

사용자 장치의 다음 확인은 별도 브라우저/PC 네 개에서 같은 방에 모여, 한 명씩 준비·시작·재접속하고 헤드폰으로 좌우와 거리 차이를 들어 보는 것이다.
