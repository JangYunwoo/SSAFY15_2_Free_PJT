# 멀티플레이 대기실 UI 검수 — 2026-10-26

독립 view는 `BattleMultiplayerView`이며 생성·참가·준비·시작·퇴장은 callback을 통해 기존 게임/네트워크에 연결한다. 서버 요청과 게임 판정은 view가 수행하지 않는다.

## 레이싱센터 참조

사용자가 지정한 기존 레이싱센터는 현재 작업 트리에 없으므로 `origin/HEAD:frontend/src/racing/center/RacingCenter.ts`와 `center.css`를 읽기 전용으로 참조했다. 기존 파일을 복원하지 않았다.

- 크림 패널 `#fffaea`, 갈색 글씨 `#6b4f2e`, Jua, 흰색 방 목록, 둥근 행과 빨간 primary 버튼을 따른다.
- 레이싱센터의 방 목록 → 코드 참가 / 방 생성 → 대기실 → 준비 → 방장 시작 흐름을 배틀로얄에 맞춘다.
- 키보드·컨트롤러 초점은 색상 외에 굵은 외곽선으로 표시한다. 준비·접속 상태는 텍스트로 표시한다.
- 이 모듈의 CSS는 `.battle-multiplayer`와 `.battle-multi-dialog`에 한정했다. 인게임 연결 상태용 `.battle-session-status`도 포함한다.

## 상태·입력

- entry와 방별 lobby를 screen identity로 관리한다. native modal dialog는 상위 입력 계층이며 Escape는 가장 위 dialog 하나만 닫는다.
- 같은 방의 snapshot은 기존 DOM을 유지하고 참가자 행을 ID로 대조한다. 버튼과 초점을 매 snapshot마다 교체하지 않는다.
- 중복 요청은 pending 상태로 막고, 서버 오류는 열린 dialog와 현재 화면에 표시한다.
- create/join 요청 중에는 취소와 Escape 닫기를 잠시 막고 처리 중 안내를 표시한다. 성공한 화면 전환과 dispose는 dialog를 정리한다.
- modal을 닫으면 호출한 버튼에 초점을 복원한다. entry의 기본 초점은 빠른 매칭이며 custom lobby에서는 준비 버튼이다.
- Tab·방향키·가상 gamepad 방향 입력을 지원한다. gamepad input만 polling하며, 서버 UI 상태를 매 프레임 읽지 않는다.
- 초대 코드는 서버와 같은 `[A-HJ-NP-Z2-9]{6}` 규칙이며 I/O/0/1은 사용하지 않는다. NFKC로 전각 문자를 정규화하고 붙여넣은 공백·하이픈을 제거한다. 방 이름 입력은 UTF-16 32자로 보수적으로 제한해 서버의 32 codepoint 상한을 넘지 않는다. clipboard 권한이 없으면 코드를 선택해 수동 복사할 수 있다.
- 비공개 방은 목록에서 제외한다. 참가자 전용 snapshot의 `joinCode`만 초대 코드 영역에 표시한다.

## 검증

`node --test tests/battle-multiplayer-ui.test.js`: **8/8 통과**.

`node tests/battle-multiplayer-ui-smoke.mjs`: **42개 브라우저 검사 통과**, 브라우저 예외 0건. 기존 독립 UI 34개에 standalone launcher 통합 검사 7개와 메인 로딩 중 방 생성/코드 참가 버튼 비활성화 검사 1개를 추가했다.

검사 항목은 잘못된 코드, 전각 코드 정규화, 방 이름 제한, private 생성 payload, duplicate request 방지, 요청 중 취소/Escape 차단과 안내, 100회 snapshot 뒤 버튼 identity와 초점 유지, 준비/시작 조건, offline action 차단, 재접속 동작 노출, modal Tab/Escape/초점 복원, 빈 목록 안내, 가상 gamepad focus 이동이다.

다음 화면마다 글자 배율 100%와 200%를 검사했다. 패널이 안전 여백 안에 있고 가로 overflow는 모두 0이었다. 작은 화면·큰 글자에서는 패널 내부 세로 스크롤을 사용한다.

| 해상도 | 100% | 200% |
|---|---|---|
| 1280×720 | 통과 | 통과 |
| 1920×1080 | 통과 | 통과 |
| 2560×1080 | 통과 | 통과 |
| 3440×1440 | 통과 | 통과 |
| 3840×2160 | 통과 | 통과 |
| 640×480 | 통과 | 통과 |
| 375×812 | 통과 | 통과 |

처음 브라우저 검사에서 기존 `miniOverlay`의 `pointer-events:none`이 native dialog에 상속돼 클릭을 막는 문제를 재현했다. dialog에 `pointer-events:auto`를 명시해 해결했다. 1920px 이상에서 roster를 4열로 바꾸면 200% 글자가 가로로 넘치는 문제도 확인하여 2열/작은 화면 1열로 유지했다.

실제 standalone 화면의 42px launcher가 패널 상단을 덮는 문제도 확인했다. `battle-play.css`에서 launcher와 멀티플레이 메뉴가 함께 있는 경우만 overlay를 42px 내리고 패널 최대 높이에서 같은 높이를 공제한다. PC 크기의 메뉴 header는 sticky로 유지하여 준비 버튼 클릭에 따라 내부 스크롤이 내려가도 제목을 읽을 수 있게 했다. 인게임 HUD와 섬 내부의 메뉴에는 이 조건이 적용되지 않는다.

이 통합 상황은 동일한 `battle-play.css`와 42px launcher를 추가하는 fixture에서 1280×720·1920×1080·375×812 각각 100%·200%로 다시 검사했다. 6개 조합 모두 panel top이 launcher bottom보다 낮고, 하단은 화면 안이며 가로 overflow는 0이다. 추가로 1280×720에서 준비 버튼 클릭 후 제목이 패널과 launcher 아래 영역 안에 남는지 확인했다. 최종 42개 검사는 이 수정까지 반영한 결과다.

증거는 `frontend/.runtime/multiplayer-ui/report.json`, `test-log.txt`, `final.png`다. 위 42개 검사는 전용 fixture이며 실제 계정·경기 참가·서버 연결을 사용하지 않는다. 물리 gamepad 및 실제 모바일 장치 검사로 해석하지 않는다. 실제 서버와 연결한 후속 검증은 아래와 별도로 구분한다.

## 후속 실제 서버 통합 검증

최종 증거를 대조했다. `docs/evidence/battle-demo/multiplayer-system/checks.json`은 **14개 흐름 통과**, 브라우저 예외 0, 계약 실패 0으로 기록돼 있다. 서로 다른 실제 테스트 계정의 독립 브라우저 컨텍스트 4개에서 PostgreSQL·REST 인증·게임 WebSocket을 연결했다. 각 클라이언트의 수신 프레임은 145·113·99·105개다. 최종 테스트 origin은 격리 DB로 연결한 production preview `http://127.0.0.1:5209`이며, 사용자의 일반 5173 접속에서 수행한 검사로 바꿔 표현하지 않는다.

확인한 14개 흐름은 다음과 같다.

1. 실제 회원 인증을 거친 독립 UI 세션 4개.
2. 비공개 방 생성 및 공개 목록 비노출.
3. 없는 초대 코드의 HTTP 404와 dialog 오류 유지.
4. 참가자 4명 표시, 전원 준비 전 시작 차단, 전원 준비 후 시작 허용.
5. 대기실 재접속 시 같은 플레이어 유지 및 준비 초기화.
6. 카운트다운 중 연결이 끊기면 대기실로 복귀하고 게임 HUD 제거.
7. 방장 이전 및 서버 카운트다운을 통한 실제 경기 진입.
8. 경기 중 연결 복구 후 같은 플레이어로 남고, 계속하기 동작으로 입력 재개.
9. 다른 참가자들의 정상 퇴장 후 생존자에게 서버 확정 결과 표시.
10. 사용자 방의 결과 화면에서 다음 멀티플레이 입구로 복귀.
11. 로그인 후 멀티플레이 메인이 바로 열리고 작업실은 먼저 표시하지 않음.
12. 총 제작·연습으로 이동했다가 메인 복귀, Escape로 메인을 벗어나지 않음.
13. 메인에서 설정을 열고 닫아 같은 화면으로 복귀.
14. 메인의 BOT 연습을 실제 시작하고 퇴장 완료 후 메인에서 사용자 방 생성.

재현 스크립트는 `frontend/tests/battle-multiplayer-system.mjs`다. 실제 소켓 종료로 연결 장애를 만들며 REST/게임 소켓 응답을 mock하지 않는다. 결과 전환 검사는 전투로 모든 상대를 쓰러뜨린 시나리오가 아니라 정상 퇴장으로 서버가 종료 조건을 만족하게 한 시나리오다. 따라서 장시간 전투·물리 장치·인터넷 지연 품질까지 검증했다고 주장하지 않는다.

`entry.png`, `lobby-ready.png`, `match.png`, `result.png`가 같은 증거 폴더에 있다. `failure-*.png`는 이전 실패 시도에서 남은 진단 자료이며 최종 통과 화면으로 사용하지 않는다.

최종 전체 프런트엔드 실행 로그 `frontend/.runtime/multiplayer-system/frontend-tests.txt`도 대조했다. **965/965 통과**, 실패·생략 0건이다. 이 숫자는 전체 프런트엔드 검사이며 UI fixture나 실제 서버 14개 흐름과 합산한 값이 아니다. 메인의 로딩 중 참가 버튼 비활성화와 launcher 보완도 브라우저 검사로 검증했다.

## 통합 API

```js
import {BattleMultiplayerView} from './battleMultiplayerView.js';
const view=new BattleMultiplayerView({host,
  onQuickMatch,onCreateRoom,onJoinCode,onJoinRoom,onRefresh,onResume,
  onReady,onStart,onLeave,onReconnect,onBack,onPractice,onSettings,onEntryEscape,
});
view.showEntry({rooms,loading,error,busy,canResume,resumeRoom});
view.showLobby(room,{connection,error,busy});
view.handleEscape(); // modal을 닫았으면 true, 일반 entry/lobby는 false
view.dispose();
```

생성 callback은 `{name,visibility:'public'|'private'}`, 코드 참가는 정규화된 string, 방 참가는 id string, 준비는 boolean을 받는다. 비동기 callback은 Promise를 반환하면 요청 중 버튼을 비활성화한다. `battle-multiplayer.css` import와 `/fonts/game-fonts.css` stylesheet link가 필요하다. 공개 UI의 문자열은 `MULTIPLAYER_COPY` 및 model helper로 모았다.
