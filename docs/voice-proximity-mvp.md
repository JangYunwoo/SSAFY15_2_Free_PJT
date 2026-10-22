# 🎙️ 근접 인게임 보이스 MVP

로그인 주민끼리 섬(`world`)에서 **가까이 있는 사람의 목소리만** 듣는 Push-to-Talk 음성이다.
위치·채팅은 기존 `/ws/island` 그대로이고, 음성 미디어는 **LiveKit WebRTC SFU** 로 분리했다. 백엔드는 참가 토큰만 만든다.

## 사용자 흐름

1. 회원이 HUD 왼쪽 위 **🔇 보이스** 를 누른다. 이때 처음으로 LiveKit SDK 를 받고(별도 chunk) · 토큰을 받고 · 마이크 권한을 묻는다.
2. 마이크는 **음소거 상태로** 방에 올라간다. 상태: `듣는 중`.
3. **B** 를 누르는 동안(또는 🗣️ 말하기 버튼을 누르고 있는 동안)만 열린다. 상태: `말하는 중`. 떼면 바로 닫힌다.
4. 0.25초마다 주민 거리를 보고 22m 안 주민만 구독하고(24m 밖에서 해제), 4m 까지 최대 · 18m 에서 0 으로 소리를 줄인다.
5. 👥 주민 목록에서 말하는 주민에 🔊, 행마다 🔈/🔇 개별 음소거. 음소거 목록은 회원 settings(`voiceMuted`)에 저장된다.
6. 다시 누르면 끄기: 마이크 정지 · 방 나가기 · `<audio>` · 리스너 · 타이머 전부 정리.

손님은 `🎙️ 보이스 로그인 필요` 만 보이고 토큰 요청 · 마이크 권한 요청이 없다.

## 고정 계약

| 항목 | 값 |
|---|---|
| 대상 | 로그인 회원만 (`/api/v1/**` 인증). 손님 401 `AUTH_REQUIRED` |
| 연결 시작 | "보이스 켜기" 클릭 전에는 SDK 로드 · 토큰 · 마이크 권한 · LiveKit 연결 없음 |
| PTT 키 | `B` (`V` 는 차 부르기라 그대로) |
| 닫힘(fail-closed) | keyup · window blur · 탭 숨김 · 채팅 입력 · 대화창 · 폰 · `world` 이탈 · 재연결 중 · 마이크 장치 끊김 |
| 송수신 장소 | 나와 상대 모두 `place === 'world'` 일 때만 (가게 · 미니게임 · 열차 · 수상택시 · 망원경 제외) |
| 소리 크기 | 4m 이내 1.0 → 18m 0.0, smoothstep (`voiceGain`) |
| 구독 | 22m 이하 진입 시작, 24m 이상 이탈 해제 (`nextSubscribed`) — fixture 테스트 결과로 그대로 확정 |
| 판정 주기 | 250ms (`SPATIAL_TICK_MS`). 매 프레임 SDK 를 부르지 않고, 구독 값이 실제로 바뀔 때만 `setSubscribed` |
| 하지 않는 것 | 파티 채널 · 전역 음성 · 녹음 · STT/번역 · 음성 변조 · 손님 음성 |

> **보안 경계가 아니다.** 같은 방 참가자는 모두 subscribe 권한을 가진다. 거리 기반 selective subscription 은 정직한 클라이언트의
> 대역폭 · UX 최적화이고, 사적 채널을 보장하지 않는다. 화면 안내도 "가까이 있는 주민 누구나 들을 수 있어요 (비밀 대화가 아니에요)" 로 표시한다.

## 의존성 (2026-10-21 확인)

| 쪽 | 패키지 | 버전 | 쓰는 API |
|---|---|---|---|
| 프런트 | `livekit-client` (npm, exact pin + lockfile) | `2.23.0` | `new Room(opts)` · `room.connect(url, token, { autoSubscribe: false })` · `createLocalAudioTrack` · `localParticipant.publishTrack(track, { source: Track.Source.Microphone })` · `RemoteTrackPublication.setSubscribed` · `RemoteParticipant.setVolume` · `room.switchActiveDevice` · `room.startAudio` · `Room.getLocalDevices` · `RoomEvent.*` · `MediaDeviceFailure.getFailure` |
| 백엔드 | `io.livekit:livekit-server` (Maven Central 최신) | `0.10.0` | `AccessToken` · `RoomJoin` · `RoomName` · `CanPublish` · `CanPublishSources` · `CanSubscribe` · `CanPublishData` · `CanUpdateOwnMetadata` |

`livekit-client` 는 `voice.js` 가 `import('livekit-client')` 로 늦게 불러서 메인 번들과 따로 나간다 (`dist/assets/livekit-client.esm-*.js`).

## 백엔드

`POST /api/v1/me/voice/token` → `201 { serverUrl, participantToken, expiresAt }` (`Cache-Control: no-store`)

- 본문을 읽지 않는다. identity · 이름 · 방 · 권한을 보내도 무시한다.
- identity = `player:<playerUuid>` (로그인 세션 `PlayerPrincipal`), name = 세션 닉네임, room = `app.voice.room-name`.
- grant: `roomJoin` · `room` · `canPublish` + `canPublishSources=[microphone]` · `canSubscribe`. `canPublishData=false` · `canUpdateOwnMetadata=false`. 카메라 · 화면 공유 · roomAdmin/Create/List/Record · hidden 없음.
- TTL 기본 10분(1분~1시간만 허용). 접속 후 갱신은 LiveKit 서버가 한다.
- 회원별 발급 제한 기본 분당 10회 → 429 `RATE_LIMITED` (+ 전역 `/api/v1` 쓰기 제한).
- `VOICE_ENABLED=false`(기본): secret 없이 정상 기동, 503 `VOICE_DISABLED`. 켰는데 주소/키가 없으면 503 `VOICE_NOT_CONFIGURED`,
  prod(또는 `APP_OPS_STRICT_CONFIG=true`)에서는 `RequiredConfigValidator` 가 `LIVEKIT_URL` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` 누락으로 기동을 멈춘다.
- secret 은 백엔드에서만 쓴다. 응답 · 로그 · 예외 메시지 · `VoiceProperties.toString()` 에 secret/키를 싣지 않는다. 토큰도 로그에 남기지 않는다.

| 환경 변수 | 기본 | 쓰임 |
|---|---|---|
| `VOICE_ENABLED` | `false` | 기능 스위치 |
| `LIVEKIT_URL` | (없음) | 브라우저가 붙을 `ws://`/`wss://` 주소. 프런트에는 이 값만 응답으로 나간다 |
| `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | (없음) | 토큰 서명. 백엔드 전용 |
| `VOICE_ROOM_NAME` | `seoul-island-world` | 방 이름 (영문·숫자·`_`·`-` 1~64자) |
| `VOICE_TOKEN_TTL` | `10m` | 토큰 유효 시간 |
| `VOICE_TOKEN_LIMIT` · `VOICE_TOKEN_WINDOW` | `10` · `1m` | 회원별 발급 제한 |

### identity 매핑

`/ws/island` 의 resident id(`r12`)는 접속마다 바뀐다. 그래서 섬 profile(`welcome.players[]` · `join.p`)에 **`vk`** 를 추가했다.
로그인 회원이면 토큰 identity 와 같은 `player:<playerUuid>`, 손님이면 `null`. 프런트는 이름이 아니라 `vk` 로만 LiveKit 참가자와 주민을 잇는다.
같은 회원이 다시 접속하면 예전 resident 는 `leave` 로 지워지고 새 resident 가 같은 `vk` 로 들어온다 (`VoiceApiTest.안정_identity_매핑`).
`vk` 는 그 방의 모든 LiveKit 참가자가 어차피 보는 identity 라 새로 드러나는 정보가 아니다. 계정 id · 권한은 싣지 않는다.

## 프런트

| 파일 | 책임 |
|---|---|
| `src/game/voiceRules.js` | 순수 규칙: 상수 · `voiceGain` · `nextSubscribed` · `remotePlan` · `remotesByIdentity` · `talkAllowed` · 상태 글자 · 오류 분류 |
| `src/game/voice.js` | `VoiceChat`: SDK · 마이크 트랙 · `<audio>` · 250ms 타이머 · room/window/document/track 리스너를 혼자 소유. `enable` · `disable` · `dispose` · `setPushToTalk` · `setInputDevice` · `setParticipantMuted` · `updateSpatial` · `refreshGate` · `startAudio` |
| `src/api/voiceApi.js` | 기존 `call()`(쿠키 포함)로 토큰 요청 |
| `src/game/engine.js` | `VoiceChat` 생성 · snapshot(mode · place · 내 위치 · `others.voiceRemotes()` · 채팅/대화/폰) · B keydown/keyup · ui 바뀔 때 `refreshGate` · title/make/로그인 전환/로그아웃/세션 만료/dispose 에서 `disable`/`dispose` |
| `src/game/others.js` | 주민 `vk` 보관 · `voiceRemotes()` · 주민 목록 행에 `vk` |
| `src/game/ui.js` | `voice` 상태 (직렬화 가능한 값만) |
| `src/components/VoiceControls.jsx` | 켜기/끄기 · 상태 · 누르고 말하기 · 장치 선택 · 소리 켜기(자동재생 막힘) · 안내 |
| `src/components/ResidentsPanel.jsx` | 말하는 중 🔊 · 개별 음소거 버튼 (`aria-pressed`, 클릭 전파 막음) |

오류 처리: 권한 거부(듣기는 계속 · 다시 묻지 않음) · 장치 없음/사용 중/뽑힘 · 토큰 실패(401/503/429) · 연결 실패 · 재연결(`Reconnecting`→`Reconnected` 때 구독/볼륨 다시 맞춤) ·
같은 회원 다른 창(`DUPLICATE_IDENTITY`) · 자동 재생 막힘(`🔈 소리 켜기`). 오류 원문 · 장치 이름 · 토큰 · SDP/ICE 는 로그/화면 오류 문구에 쓰지 않는다.

MVP 는 mono 거리 감쇠(`RemoteParticipant.setVolume`)만 쓴다. Web Audio `PannerNode` 입체음은 좌표계 · listener 방향 테스트를 붙일 수 있을 때 추가한다.
개별 음소거한 주민은 구독 자체를 끊어서 소리가 0 이다 (말하는 중 표시는 서버 active speaker 로 계속 보인다).

## 로컬에서 켜 보기

```bash
# LiveKit 개발 서버 (키 devkey / secret)
docker run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server:v1.9.1 --dev --bind 0.0.0.0
# .env
VOICE_ENABLED=true
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

서로 다른 브라우저 프로필(또는 시크릿 창)로 두 계정에 로그인 → 둘 다 보이스 켜기 → 가까이 서서 한쪽이 B 를 누르는 동안만 다른 쪽이 듣는지 본다.

## 검증 현황

자동 검증과 현장 검증을 나눠 적는다. 실제 마이크 · 다른 네트워크로 하지 않은 항목은 PASS 로 적지 않는다.

| 항목 | 상태 | 근거 |
|---|---|---|
| G0/G1 백엔드 토큰 (최소 grant · TTL · 손님 · 꺼짐 · 설정 없음 · 조작 무시 · 발급 제한 · secret 비노출) | 자동 PASS | `VoiceTokenServiceTest`(5) · `VoiceApiTest`(3) · `OpsUnitTest.보이스_설정` |
| G2 수명주기 · 오류 상태 · 정리 | 자동 PASS | `tests/voice.test.js` (가짜 SDK, 18) |
| G3 거리 fixture 4/10/18/22/24m · 21.5↔22.5m 20회 churn 0 · world↔shop · 같은 이름 · 재접속 매핑 | 자동 PASS | `tests/voiceRules.test.js`(10) · `tests/voice.test.js` |
| G4 blur/hidden/채팅/대화/폰/장소 이탈 fail-closed | 자동 PASS | `tests/voice.test.js` |
| production build 에 secret 문자열 없음 | 자동 PASS | `dist/` 에서 `LIVEKIT_API` · `api-secret` · `apiSecret` 검색 0건 |
| 실제 LiveKit 서버 + Chromium 2개(가짜 마이크) WebRTC 스모크 | 로컬 PASS (11/11) | 아래 "로컬 WebRTC 스모크" |
| 서로 다른 브라우저 프로필 2개 **실제 마이크** | 현장 검증 대기 | 실제 마이크 장비 · 사람 필요 |
| 다른 네트워크 직접 UDP / TURN·TLS fallback | 현장 검증 대기 | 공개 LiveKit(또는 Cloud) + TURN 설정 필요 |
| 20명 synthetic publish/subscribe 부하 (WS state 주기 · long task · 수신 bitrate · reconnect · cleanup) | 현장 검증 대기 | 공개 LiveKit 배포 + 부하 클라이언트 필요 |

### 로컬 WebRTC 스모크 (2026-10-21)

`livekit/livekit-server:v1.9.1 --dev` 컨테이너 + headless Chromium 2개(`--use-fake-device-for-media-stream`, 440Hz 연속음 WAV 입력)에서
실제 `voice.js` + `livekit-client@2.23.0` 를 돌렸다. 토큰은 백엔드와 같은 클레임으로 dev 키로 서명했다(백엔드 서명 자체는 G1 테스트가 확인).
headless 창은 `document.hasFocus()` 가 false 라서 하네스에서 true 로 바꿨다.

| 확인 | 결과 |
|---|---|
| 둘 다 연결 · 음소거 마이크 publish · 듣는 중 | PASS |
| 3m: B 가 A 를 구독, `<audio>` 1개 | PASS |
| A 가 B 를 안 누름: B 수신 에너지 증가 0 | PASS (`+0.00000`) |
| A 가 B 누름: B 수신 에너지 증가 · A 말하는 중 | PASS (`+0.0104`, 잡음 제거가 순음을 줄임) |
| B 의 active speaker 에 A | PASS (Chromium 기본 가짜 마이크의 짧은 삑 소리로는 서버 speaker 감지가 안 돼서 연속음으로 확인) |
| A 가 뗌: B 다시 무음 | PASS |
| B 를 누른 채 window blur: 즉시 닫힘 | PASS |
| 상대가 가게 들어감 → 구독 해제 · `<audio>` 0, 섬 복귀 → 재구독 | PASS |
| 30m: 구독 해제 | PASS |
| 끄기: 상태 off · audio/리스너/타이머/DOM 0 | PASS |

## 운영 배포 (EC2)

파일: [`deploy/livekit/`](../deploy/livekit/). LiveKit 은 백엔드와 같은 EC2 에서 host 네트워크로 돌리고, 시그널링만 nginx 의 기존 HTTPS 를 탄다.
도메인·인증서를 새로 만들지 않는다.

| 순서 | 할 일 | 비고 |
|---|---|---|
| 1 | `.env` 에 `VOICE_ENABLED=true` · `LIVEKIT_URL=wss://<도메인>/livekit` · `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | key/secret 은 `openssl rand -hex 32` 로 새로. dev 값 금지 |
| 2 | `docker compose -f deploy/livekit/compose.yml --env-file .env up -d` | 백엔드와 같은 key/secret 을 읽는다 |
| 3 | nginx HTTPS `server {}` 에 `include .../deploy/livekit/nginx-livekit.conf;` → `nginx -t && systemctl reload nginx` | 7880 은 외부에 열지 않는다 |
| 4 | 보안 그룹 · `ufw` 에 **TCP 7881**, **UDP 50000-50100** 인바운드 허용 | 미디어 경로. 막히면 연결은 되는데 소리가 안 들린다 |
| 5 | 백엔드 재시작 → 로그인한 브라우저 두 개(다른 네트워크 권장)로 🔇 보이스 → B 누르고 말하기 | |

점검: `curl -s https://<도메인>/livekit/` 가 `OK` 를 주면 시그널링 경로가 산 것이다. 소리만 안 들리면 4번(UDP·TCP 7881)부터 본다.

## 남은 제한

- client-side 근접 판정은 사생활 보안 경계가 아니다 (위 안내).
- 녹음 · 신고 · 파티 보이스 · 전역 음성 · STT/번역 · 음성 변조 · 손님 음성은 범위 밖.
- 발급 제한 계수기는 프로세스 메모리 (백엔드 한 대 전제, 전역 rate limit 과 같음).
- 실제 마이크 · UDP/TURN · 20명 부하는 공개 LiveKit 배포 뒤 현장 검증이 남아 있다.
