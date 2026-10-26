# 멀티플레이 총성·공간음향 검증 — 2026-10-26

## 결과

**PASS.** 실제 서버의 내 총성·다른 사람 총성, 거리별 감쇠, 좌우·앞뒤 방향과 리스너 회전, 장애물 차폐를 검증했다. 증거는 아래 세 층으로 구분한다.

1. **실제 계정 4개 E2E:** 별도 PostgreSQL DB, REST 로그인·CSRF, 실제 WebSocket, 정상 이동 입력·총 줍기·사격, 실제 브라우저 Web Audio 출력. 위치·시간·체력·탄약·DB 상태를 검사 코드에서 바꾸지 않았다.
2. **실제 WebSocket 통합 fixture:** Tomcat WebSocket shot 입력 → 권한 시뮬레이션 → 수신 JSON 18케이스. 신원과 배치는 테스트 fixture다. 이 수신 JSON을 Chrome HRTF에 그대로 넣어 36개 리스너 출력을 검사했다.
3. **브라우저 통제 fixture·단위 회귀:** 회전·중복·연결 종료 등의 정확한 경계 검사. 14개 추가 Web Audio 렌더와 관련 Node 검사 26개가 통과했다.

## 실제 계정 4개 E2E

검증 전용 서버 `127.0.0.1:18093`, 프록시 프런트 `127.0.0.1:5209`, 별도 DB `seoulisland_battle_multiplayer_20261026`을 사용했다. 브라우저 컨텍스트 4개에 각자 다른 실제 회원가입·로그인 세션을 만들었다. 비공개 방을 생성하고 참가 코드로 입장한 뒤, 전원 준비와 정상 카운트다운을 거쳤다.

정상 입력을 80ms 간격으로 보내 A* 경로를 따라 시작 총까지 걸어가서 주웠다. 이후 실제 맵의 열린 장소와 엄폐물 양쪽으로 이동했다. `BattleClient`, `BattleSoundStream`, `BattleWeaponAudio`, `ReviewAudio`를 사용하며 네트워크 응답이나 소리 노드를 mock하지 않았다.

| 실제 서버 시나리오 | 결과 |
|---|---|
| 권총 근거리 발사 | 본인 효과음 1회, 상대 3명 각 1회 |
| 라이플 근거리 발사 | 본인 효과음 1회, 상대 3명 각 1회 |
| 샷건 근거리 발사 | 본인 효과음 1회, 상대 3명 각 1회 |
| 라이플 2.6초 이상 유지 | 서버 확정 16발, 본인 단발·버스트·자동 반복 전환, 상대 3명 각 확정 단발 16회 |
| 라이플 원거리 | 약 47.87m 리스너 gain 0.4, 약 12.35m 리스너 gain 0.8 |
| 실제 엄폐물 뒤 라이플 | 약 5.09m, source의 `visible=false`, 익명 hearing cue gain 0.55, 1400Hz low-pass |

각 클라이언트에서 제공받은 사용자 MP3 6개의 실제 응답 바이트 SHA-256을 소스와 비교했다. 총 24개 파일 대조가 일치했다. 실제 재생된 source에도 파일 해시를 연결하여 예전 합성 WAV를 새 녹음으로 오인하지 않도록 했다. 라이플의 버스트·자동 파일은 각각 서로 다른 원본 해시를 사용한다.

모든 필수 리스너에서 실제 AudioContext 상태는 `running`이고 출력 경로의 AnalyserNode RMS가 0보다 컸다. 최종 실행의 실제 게임 WebSocket 수신 프레임은 클라이언트별 487·483·481·476개였다. 페이지 오류와 클라이언트 오류는 0건이다.

동일 sound ID가 여러 상태 프레임에 반복되어도 실제 remote source는 한 번만 시작했다. 본인의 shot은 `room.audio`에 섞이지 않고 자신의 확정 effects 경로에서만 소리를 낸다. 원격 사격은 익명 청취 이벤트를 확정 단발로 재생하며, 외형이나 원격 actor ID를 요구하지 않는다.

지속 사격의 검사 입력도 실제 게임처럼 갱신해야 한다. `fire:true`를 한 번만 보내고 수 초 기다리면 서버의 정상 입력 유효시간 제한이 발사를 멈춘다. 검사 fixture는 이를 실제 게임의 입력 갱신 방식에 맞춰 수정했다. 서버의 안전장치를 우회하지 않았다.

## 거리·방향·차폐의 실제 수신 JSON

`backend/build/reports/battle-spatial-audio.json`은 백엔드 통합 테스트가 실제 WebSocket에서 수신한 내용이다. 18개 서버 케이스와 각 케이스의 리스너/발사자 자기 수신을 Chrome에 재생해 총 36개 실제 수신 출력을 검사했다.

| 총 | 서버 청취 범위 | 근거리 8m | 중간 25m | 원거리 | 범위 밖 |
|---|---:|---:|---:|---:|---|
| 권총 | 46m | gain 0.8 | 0.4 | 44m: 0.08 | 48m: 청취 이벤트 없음 |
| 라이플 | 70m | gain 0.8 | 0.6 | 68m: 0.08 | 72m: 청취 이벤트 없음 |
| 샷건 | 58m | gain 0.8 | 0.6 | 56m: 0.08 | 60m: 청취 이벤트 없음 |

실제 디코딩된 녹음과 Web Audio 그래프의 PCM RMS도 위 gain 순서대로 감소한다. Panner의 `rolloffFactor=0`이므로 서버 거리 감쇠를 다시 중복 적용하지 않는다. 범위 밖 이벤트 없음은 실제 디지털 무음으로 이어진다.

HRTF 렌더에서 동쪽 소리의 좌/우 RMS는 약 0.00943/0.01558, 서쪽은 반대였다. 같은 동쪽 소리를 향해 리스너 yaw를 90도로 돌리면 두 채널이 약 0.01249로 같아지고, 180도로 돌리면 좌우 우세가 반전됐다. 앞·뒤는 수평 중앙이며 HRTF 처리된 출력 에너지 특성이 다르다.

같은 1.6m 거리의 실제 서버 open/wall 케이스를 비교했다. 두 채널 RMS를 합친 값은 open 약 0.01610, wall 약 0.00823으로 약 0.511배였다. 차폐 상태는 실제 1400Hz Biquad low-pass로 연결된다. 같은 gain·같은 방향의 추가 통제 렌더에서도 고주파 에너지가 감소함을 확인했다.

익명 청취 이벤트에 `actor`, `x`, `y`, `z`, `playerId`가 없고 방향이 π/8 단위임을 검사했다. 숨은 상대의 정확한 좌표나 ID를 오디오 경로에서 새로 요구하거나 노출하지 않았다.

최종 백엔드 재실행 뒤 수신 JSON이 다시 생성되어 독립 대조했다. 최종 파일 SHA-256은 `98717dbc3028bfe8509dc1c389fb7093ab3c1a449760a5772ca38a9dbe29c000`이다. 18케이스·36개 리스너의 모든 수신 cue 필드가 저장된 렌더 결과의 입력 cue와 일치했고, 빈 목록은 voice 0·양 채널 무음이었다. 불일치는 0건이다. 렌더 실행 당시 입력 파일의 바이트 해시는 따로 기록하지 않았으므로, 이 대조를 최종 파일을 새로 렌더한 실행으로 표시하지 않는다. 실제 오디오 입력의 필드 동등성을 확인한 후속 검토다.

## 수정한 경계

- `audibleEvents()`는 한 프레임 내 중복 ID를 제거한다. 비정상 목록·알 수 없는 무기·유효하지 않은 숫자는 재생하지 않는다. 중복 및 잘못된 무기 회귀는 수정 전 실패, 수정 후 통과했다.
- `BattleSoundStream`은 리스너마다 방 ID·마지막 sound ID·자막 상태를 관리한다. 같은 방의 반복 snapshot과 같은 인스턴스 재연결은 이미 처리한 소리를 되풀이하지 않는다. 새 방은 ID 기준을 초기화한다.
- `BattlePresentation.connectionChanged(status)`는 연결이 online을 벗어나면 원격·장전·로컬 voice와 대기 중 디코딩을 취소한다. enabled 상태는 보존하며 online 자체가 소리를 재시작하지는 않는다. 새 상태 프레임과 확정 이벤트에서 재개한다.
- 본인 확정 효과와 원격 청취가 동시에 수신되는 경우 각각 한 경로만 재생하는 단위 경계를 검사했다.

## 재실행

기존 설치 Playwright는 `PLAYWRIGHT_MODULE`, Chrome은 `CHROME_PATH`로 지정할 수 있다.

```powershell
# 저장소 루트: 서버 통합 테스트는 백엔드 담당 검증 명령으로 먼저 실행한다.
# 생성 결과: backend/build/reports/battle-spatial-audio.json
cd frontend
node --test tests/battle-multiplayer-audio.test.js tests/battle-experience.test.js tests/battle-weapon-audio.test.js

# Vite 소스 서버를 열고 18개 실제 WS receipt + 통제 출력 렌더
$env:BATTLE_AUDIO_SOURCE_URL='http://127.0.0.1:5212'
node tests/battle-spatial-audio-smoke.mjs

# 실제 계정 생성/이동 검사: 반드시 검증 전용 DB/서버에서만 opt-in
$env:BATTLE_AUDIO_ALLOW_LIVE='1'
$env:BATTLE_AUDIO_LIVE_URL='http://127.0.0.1:5209'
node tests/battle-audio-live-multiplayer.mjs
```

증거:

- `docs/evidence/battle-demo/multiplayer-audio/live.json`: 실제 4계정의 6개 시나리오, 실제 파일 해시, voice 재생·Panner·필터·gain, 수신 프레임 수.
- `backend/build/reports/battle-spatial-audio.json`: 실제 Tomcat WS 수신 18케이스.
- `frontend/.runtime/audio-qa/spatial-render.json`: 실제 수신 36개 + 추가 통제 14개, 총 50개의 스테레오 PCM 측정.

## 검증의 한계

네 계정 E2E는 실제 서버와 실제 오디오 출력 그래프를 사용하지만 WebGL 없는 음향 전용 fixture다. 게임 UI 조작과 렌더링 검수는 별도 결과를 따른다. 기술 검사는 자동재생 허용 플래그를 쓰며 사용자가 클릭해서 오디오 권한을 여는 UX 자체를 검증하는 검사는 아니다.

이 결과는 로컬 호스트 네트워크다. WAN 지연·패킷 손실·오디오 장치별 청취감이나 사람의 헤드폰 방향 판별 정확도를 보증하지 않는다. 이전 939개 전체 검사 결과는 이번 추가 코드의 전체 검사 결과로 재사용하지 않았다. 이 문서의 관련 Node 검사는 최종 입력에서 26개 통과했다. 이후 상위 통합 실행의 `frontend/.runtime/multiplayer-system/frontend-tests.txt`를 독립 확인했으며 최종 전체 Node 검사는 965/965, 실패·생략 0이다.

production preview UI 통합 증거 `docs/evidence/battle-demo/multiplayer-system/checks.json`도 확인했다. 네 독립 인증 세션에서 비공개 생성·참가 오류 유지·준비 조건·대기실 재접속·카운트다운 취소·방장 이전·경기 중 재접속·결과·멀티플레이 복귀와 기본 메인·작업실·설정·BOT 왕복의 14개 흐름이 통과했고, 오류와 계약 실패는 0건이다. 이 UI 검사는 위 음향 전용 fixture 결과와 구분한다. 전체 시스템 설명은 [멀티플레이 시스템 검증](battle-multiplayer-system-20261026.md)을 따른다.

검사 종료 시 실제 leave API와 컨텍스트 close로 네 테스트 클라이언트를 정리했다. 생성된 테스트 계정은 별도 검증 DB에 남는다. 5173 기존 미리보기나 사용자 계정은 수정하지 않았다. 실제 화면 반영은 소스와 다른 `dist`를 제공하는 경우 기본 production build를 갱신한 뒤 확인해야 한다.
