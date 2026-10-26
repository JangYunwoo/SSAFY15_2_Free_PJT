# 총소리 전수 재검수 — 2026-10-26

## 결과

**DONE.** 소스 연결뿐 아니라 사용자가 접속하는 `http://127.0.0.1:5173/battle-play.html`의 실제 빌드까지 갱신했다. 기존 미리보기 프로세스는 유지했다.

| 검사 | 결과 |
|---|---|
| 전체 프런트엔드 `npm test` | 939/939 통과, 생략 0 |
| 전체 P0 에셋 `node tools/battle-assets/validate-p0.mjs` | 320/320 통과 |
| 실제 제공 manifest 및 음원 파일 | 소스와 해시 일치, 39개 고유 파일 HTTP 200, HTML 대체 응답 없음 |
| manifest의 전체 45개 사운드 | Chrome 디코딩·디지털 출력 검사 통과, 적용 gain에서 클리핑 없음 |
| 실제 production 화면 | 권총·샷건·라이플 발사, 공통 장전, 음소거·재활성화 통과 |
| 기본/그림 총 × 권총/샷건/라이플 × 1/3인칭 | 발사·장전 12조합 통과 |
| 반복 정지 | 놓기·장전·탄창 소진·회복·사망·메뉴·연결 종료·초점 상실·무기 교체 9상황 통과 |
| 게임 이탈 | 남은 오디오 voice 0 |
| 기본 출력 경로 `npm run build` | `frontend/dist` 빌드 성공 |

큰 JavaScript 번들 경고는 기존과 같이 남아 있다. 음원 전달·재생 검사 실패는 없다.

## 원인과 수정

### AUDIO-001: 실행 화면은 예전 빌드를 제공했다

5173 포트는 `vite preview --host 127.0.0.1 --port 5173 --strictPort`로 실행 중이었다. 이 서버는 `frontend/dist`를 제공한다. 이전 작업은 `.runtime/weapon-audio-build`만 생성해 사용자가 보는 미리보기를 갱신하지 못했다. 따라서 새로고침만으로는 반영되지 않았다.

수정 전 실제 응답의 manifest SHA-256은 `60a404971ef5fb49a18d6ce0eb7666f57f7d47840da751dc45606a876bd7c814`였다. 합성 WAV를 가리키고 있었으며, 새 MP3 경로 요청에는 음원이 아닌 SPA HTML이 반환됐다. 수정 전 서버 대조 검사가 이 차이로 실패하는 것을 확인한 뒤 기본 `npm run build`를 실행했다.

수정 후 실제 응답은 소스의 `43244036aa36f009bfef01f5a639ea3366d1a74e1e861501be040016a8fadc79`와 일치한다. 새 MP3 6개를 포함해 런타임에서 참조하는 모든 고유 파일을 바이트 단위로 비교했다.

재발 방지 검사: `frontend/tests/battle-weapon-audio-served.mjs`. 별도 outDir 빌드를 정상 서비스 반영으로 간주하지 않고, 실제 접속 origin의 manifest와 모든 음원을 검증한다.

### AUDIO-002: 자동음 로딩 실패 후 무음 상태가 고정됐다

`BattleWeaponAudio.transition()`이 재생 성공 전에 mode를 기록하고, 재생 실패 후에도 그대로 유지했다. 다음 확정 발사에서도 이미 같은 모드라고 판단해 재시도하지 않았다.

재현 회귀 검사는 첫 디코딩을 실패시킨 후 다음 확정 발사에서 다시 재생하는지 검사한다. 수정 전 재생 시도가 1회에 그쳐 실패했고, 수정 후 2회 시도해 통과했다. 실패 시 해당 전환의 mode를 해제하며, 이전 요청의 늦은 실패가 새 전환을 덮어쓰지 않도록 전환 세대를 비교한다.

### AUDIO-003: 샷건 장전 메타데이터가 2.4초였다

게임 규칙은 2.2초인데 소리 cue의 `baseDuration`과 애니메이션 clip은 2.4초였다. 두 에셋 트리의 clip·채널 시간·visual marker·cue를 2.2초 기준으로 함께 맞췄다. 기존 동작의 상대 시점을 유지하도록 `2.2/2.4`로 시간만 조정했다.

생성 도구 `produce-motions.mjs`는 장전 길이를 `shared/battle-rules.json`에서 읽는다. 검증기는 고정 숫자 대신 규칙·clip·cue를 서로 비교하고, 모든 cue가 장전 시간 안에 끝나는지 확인한다. 이 검사를 생략하거나 허용 범위를 넓혀 통과시키지 않았다.

실제 게임의 장전음은 모든 총에서 제공된 `reload.mp3`다. 이 녹음의 원래 1.056초 길이는 유지한다. 보관용 합성 full WAV의 원본 길이 기록은 해당 파일의 실제 길이이며, 현재 게임의 공통 장전음 선택에는 쓰지 않는다.

전체 테스트 첫 실행에서 기존 0.4m 직육면체 판정을 가정한 두 기대 좌표가 현행 머리 판정 범위와 달랐다. 관련 테스트는 현재 공유 전투 규칙의 머리 경계를 기준으로 확인하도록 맞췄다. 최종 전체 재실행은 939/939 통과했다.

## 실제 브라우저 검증의 범위

`battle-weapon-audio-production.mjs`는 실제 빌드의 버튼을 눌러 연습장을 열고, Chrome의 실제 pointer lock과 마우스·키보드 입력을 사용한다. 자동재생 허용 플래그나 가상 시간으로 오디오 활성화를 우회하지 않는다. 라이플의 1초·2초 전환을 실제 경과 시간으로 확인하고, 자동음이 여러 반복 주기 동안 유지되다가 놓는 순간 종료되는지 검사한다. `B` 음소거 중에는 새 소리가 시작되지 않으며 재활성화 후에는 다시 발사음을 낸다.

디코딩에 들어간 MP3 바이트의 SHA-256을 오디오 buffer에 연결해 실제 시작한 source가 제공된 파일인지 확인했다. 최종 출력 경로에 AnalyserNode를 넣어 디지털 출력 신호가 생기는지도 확인한다. 브라우저 예외는 최종 검사에서 0건이다.

로그인 계정과 그림 목록 GET 응답만 격리된 테스트 응답을 사용했다. 실제 계정 로그인·API 쓰기·경기 참가·배포는 수행하지 않았다. 중단 9상황과 총/시점 12조합은 실제 게임 클래스를 사용하는 연습장 fixture로 검증했으며 일부 상태와 시간은 명시적으로 주입했다. 실시간 멀티플레이 네트워크를 재현한 검사나 Windows 스피커의 물리 출력·사람의 청취 승인은 아니다.

## 재실행과 증거

기존 설치의 Playwright 경로를 `PLAYWRIGHT_MODULE`에, Chrome 경로를 `CHROME_PATH`에 지정할 수 있다.

```powershell
cd frontend
npm test
npm run build
node tests/battle-weapon-audio-served.mjs
node tests/battle-weapon-audio-production.mjs
# fixture 검사는 Vite 개발 서버를 BATTLE_PREVIEW_URL로 지정한다.
node tests/battle-weapon-audio-smoke.mjs
cd ..
node tools/battle-assets/validate-p0.mjs
```

- `frontend/.runtime/audio-qa/served-before.json`: 이전 미리보기 manifest 불일치.
- `frontend/.runtime/audio-qa/served-after.json`: 실제 제공 파일 39개 및 사운드 45개 검사.
- `frontend/.runtime/audio-qa/production.json`: 실제 production 화면의 source 시작/종료, 파일 해시, 출력 신호, 브라우저 오류.
- `frontend/.runtime/weapon-audio-check.json`: 총/시점 조합과 중단 상황.
- `frontend/.runtime/audio-qa/frontend-tests-final.txt`: 전체 테스트 결과.
- `assets/battle-royale/docs/final-qa/assets.json`: 전체 에셋 검사 결과.

학습: Vite preview는 소스를 읽지 않는다. 사용자에게 반영됐다고 보고하기 전 실제 접속 origin의 파일을 빌드 결과와 대조해야 한다.

기존 작업 파일이 다수 미추적 상태인 체크아웃이므로 기존 작업을 포함하는 새 커밋은 만들지 않았다. 이번 검증용 5208 개발 서버는 검사 후 종료하고, 사용자가 쓰는 5173 미리보기는 그대로 유지한다.
