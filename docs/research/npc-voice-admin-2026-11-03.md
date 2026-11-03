# NPC 관리자 목소리 설정 검증

2026-11-03, 로컬 작업 환경에서 검증했다. 운영 서버 배포와 운영 DB 변경은 수행하지 않았다.

## 동작

관리자 NPC 탭에서 민서현, 한유진, 강도현, 신우주, 윤서아, 하진욱의 성별, 나이대, 음높이·음색, 발성, 속도를 선택한다. 초안 미리 듣기와 변경 사유를 포함한 저장을 제공한다. seed는 화면에서 바꾸지 않고 보존한다.

서버는 `{gender, age, tone, style, speed, seed}`를 검증한다. 저장값과 revision은 `npc_voice_settings`에 남는다. 감사 기록과 설정 저장은 하나의 트랜잭션이다. 먼저 저장된 revision이 다르면 409를 반환하고 UI는 초안을 유지한다. 대사는 생성 시점의 설정을 보관해 문장 사이에 목소리 설정이 바뀌지 않게 한다.

새 디자인은 참조 음성보다 우선한다. 사용자 설정은 OmniVoice 응답의 적용 확인 헤더와 릴레이 적용 확인 값이 있어야 재생한다. 설정을 무시하는 이전 서비스는 사용 불가로 처리한다.

## 확인한 결과

- 프런트엔드 선택 범위 `adminConsole.test.js`, `battleOps.test.js`, `npc-voice-settings.test.js`에서 28개 통과.
- `npm run build` 통과. 기존 대형 번들 경고는 남아 있다.
- OmniVoice HTTP·디자인 어댑터 테스트 8개와 릴레이 테스트 14개 통과. 잘못된 설정, 참조 음성보다 디자인 우선, 적용 확인 성공·실패를 검사한다.
- 백엔드 음성 회귀 테스트 17개 통과. 설정 검증, preview, 대사별 설정 보존, 사전 생성 음성 우회, direct·relay 적용 확인을 검사한다.
- PostgreSQL 저장·revision 충돌 및 마이그레이션 테스트 8개 통과. 신규 SQL을 포함한 migration upgrade와 migration guard도 통과했다.
- 마지막으로 `NpcVoiceSettingsPostgresTest` 3개를 재실행해 모두 통과했다. 기존 저장·revision 테스트에 Spring 프록시 컨트롤러의 감사 기록 성공과 실제 감사 외래 키 실패 시 설정·revision 롤백 검증을 추가했다.
- 독립 코드 검토에서 코드 결함은 발견되지 않았다. 감사 기록과 설정 저장의 원자성을 검증하는 테스트 보완을 요청받아 추가했다. 주석 검토의 삭제 제안은 0건이다.

브라우저에서 실제 `NpcVoiceLab` 컴포넌트를 React StrictMode로 열어 민서현의 초안을 남성, 낮음, 속삭임, 속도 1.2로 변경했다. 실제 로컬 OmniVoice가 설정 적용 확인 헤더와 24 kHz 모노 PCM16 WAV를 반환했다. 저장 후 새로고침해 같은 값과 `저장됨` 상태를 확인했다. 관리자 API는 격리된 로컬 fixture이며 PostgreSQL 저장 검증은 별도 통합 테스트로 수행했다. 운영 관리자 화면의 통합 검증으로 해석하지 않는다.

![새로고침 후 남아 있는 저장값](../evidence/npc-voice-admin-20261103/saved.jpg)

로컬 요청·저장값·WAV 검증 자료는 `tmp/omnivoice-runtime/voice-admin-verification.json`에 있다. 검증용 GPU 서비스와 UI 서버는 종료했다.

## 사용자 요청 후 재검증

같은 날 현재 소스로 프런트엔드 28개, OmniVoice 8개, 릴레이 14개 테스트를 새로 실행해 통과했다. 프런트엔드 배포 빌드도 다시 통과했다.

백엔드 선택기가 지정한 `com.ssafy.seoulisland.npc.*`와 `com.ssafy.seoulisland.*Migration*Test` 전체를 새로 실행했다. XML 집계는 62개 클래스, 325개 항목 중 320개 통과, 5개 건너뜀, 실패와 오류 0개다. 건너뛴 항목은 별도 옵션이 필요한 Ollama 평가, 부하 검사, 프롬프트 출력 검사 등이다. 동시 사용자 부하 검사를 수행한 것으로 해석하지 않는다. 로그는 `tmp/omnivoice-runtime/backend-retest-normal.log`에 있다.

PostgreSQL 테스트 12개가 실패와 건너뜀 없이 통과했다. 실제 HTTP 테스트 2개, 설정·감사·롤백 테스트 3개, 마이그레이션 테스트 7개다. 새 `NpcVoiceHttpPostgresTest`는 실제 서버와 JDBC 로그인 세션으로 GET, PUT, preview, 관리자 권한, CSRF 누락, 잘못된 JSON, revision 충돌을 검사한다. 음성 합성만 mock으로 대체하며 실제 모델 검사는 브라우저에서 별도로 수행했다. 테스트는 `local` 프로필과 실제 `.env`를 읽지 않는다. 로그는 `tmp/omnivoice-runtime/backend-retest-postgres.log`에 있다.

추가 필드와 소수 seed 거부 사례를 보강한 마지막 HTTP 재실행도 2개 모두 통과했다. 로그는 `tmp/omnivoice-runtime/backend-retest-http-final.log`다. 앞선 PostgreSQL 12개 결과 XML은 `tmp/omnivoice-runtime/postgres-full-results/`에 보존했다. 백엔드 테스트 컨테이너도 종료했다.

업그레이드 첫 실행은 현재 체크아웃에 `origin/main`의 `V20261103022735__casino_slot_ten_chip_wager.sql`이 없어 앱 classpath와 DB 이력이 달라 Flyway 검증 단계에서 5개 모두 실패했다. 검증을 끄거나 누락을 무시하지 않았다. 배포 전 최신 main과의 동기화가 필요하다. `origin/main + NPC migration` 대상 사본을 앱의 Flyway 위치로 지정한 재검사는 가상 병합 상태만 검증한다.

가상 병합 상태의 업그레이드 재검사는 5개 모두 통과했다. `out-of-order=true`와 Flyway 검증을 유지했다. 이 결과는 현재 체크아웃 자체의 첫 실패를 없애지 않는다. 두 로그는 각각 `tmp/omnivoice-runtime/backend-retest-upgrade.log`, `tmp/omnivoice-runtime/backend-retest-upgrade-fixed.log`에 있다.

실제 브라우저에서 다음 동작을 확인했다. 관리자 API fixture는 격리된 파일 저장소이며 실제 로컬 OmniVoice CUDA 서비스에 합성을 요청했다. 참조 음성 여섯 개를 등록한 상태에서도 초안 디자인으로 합성했다.

| 검사 | 결과 |
| --- | --- |
| 변경 사유 누락 | 저장 버튼 비활성화 |
| 속도 0.49 입력 | 저장·미리 듣기 비활성화 |
| 한유진을 청소년·높음·속삭임·속도 0.5로 지정 | 실제 모델의 적용 확인 헤더와 WAV 수신 |
| 저장 후 새로고침 | 같은 선택값과 `저장됨` 상태 유지 |
| 미리 듣기에 503 응답 주입 | 사용 불가 안내 표시 |
| 저장에 409 응답 주입 | 남성·높음 초안 유지, 저장 비활성화 |
| 충돌 후 명시적 서버 값 불러오기 | 여성·매우 낮음 서버 값으로 전환 |
| 장애 주입 해제 후 다시 미리 듣기 | 실제 합성 성공, 오류 안내 해제 |

두 합성의 WAV 해시가 달랐으며 마지막 WAV는 24 kHz 모노 PCM16의 정상 파일이었다. 이 검사는 출력 파일의 형식과 새로운 합성 여부를 확인한다. 목소리가 주관적으로 자연스러운지나 발음이 정확한지는 판정하지 않았다. 최종 DOM, 요청, 저장값과 파일 확인 결과는 `tmp/omnivoice-runtime/retest-results.json`에 기록했다. 테스트용 GPU와 UI 서버는 종료했다.

첫 WAV는 복구 검사의 WAV로 덮어썼다. 첫 해시 관측은 실제 도구 출력에서 추출한 `retest-first-hash.log`에 보존했고 두 관측값을 결과 JSON에 기록했다. Python 테스트 원본 도구 출력은 `retest-python.log`, 프런트엔드 결과는 `retest-frontend.xml`에 있다. 종료 후 포트 8794와 5189에 직접 연결해 `ConnectionRefused`를 확인한 기록은 `retest-cleanup.json`에 있다. 이 파일들은 모두 `tmp/omnivoice-runtime/` 아래에 있다.

gpt-6-astra의 독립 증거 검토에서 첫 해시 관측, Python 실행 결과, 서버 종료 확인의 증거 연결 3건을 보완했다. 남은 배포 전 확인 사항은 현재 체크아웃에 누락된 main 마이그레이션의 동기화다. Prove It Works 원칙에 따라 실제 HTTP·DB·GPU를 검사했고, Test Behavior, Not Implementation 원칙에 따라 응답과 화면의 실패·복구 동작을 확인했다.

![다시 저장하고 새로고침한 한유진 설정](../evidence/npc-voice-admin-20261103/retest-saved.jpg)

![장애 및 수정 충돌을 고의로 주입한 화면](../evidence/npc-voice-admin-20261103/retest-conflict.jpg)

## 설계 선택과 적용 범위

Model the Domain 원칙으로 설정을 하나의 검증 가능한 record와 대사별 스냅샷으로 표현했다. Laziness Protocol 원칙으로 기존 관리자 화면과 TTS 릴레이를 확장했고 새 의존성은 추가하지 않았다. Prove It Works 원칙으로 실제 GPU 합성과 브라우저 저장·새로고침을 확인했다.

OmniVoice가 사용하는 태그가 음높이·발성 제어의 범위다. 같은 설정과 seed가 모든 문장에서 동일한 화자를 보장하지 않는다. 한국어 음색의 자연스러움은 별도 청취 평가 대상이다. MeloTTS와 브라우저 대체 음성은 디자인을 적용하지 않는다. 쉬는 모드는 GPU를 사용하지 않으므로 사용자 설정이 있는 주민의 이전 사전 생성 파일을 건너뛰고 브라우저 음성을 사용한다.

배포 절차와 관리자 사용법은 [OmniVoice 운영 문서](../../npc-voice/OMNIVOICE.md)를 따른다. 이전 작업에서 전체 테스트 실행의 실패가 있었으므로 이번의 관련 테스트 통과를 저장소 전체 테스트 통과로 간주하지 않는다.


## develop 병합 후보의 통합 보완

사용자 요청에 따라 이번 변경은 develop 자동 병합까지만 진행하고 운영 배포는 보류한다. 최신 develop은 앞서 누락됐던 main 마이그레이션을 포함한다.

최신 카탈로그에 일반 음성 프로필이 16개로 늘어난 통합 상황을 확인했다. 설정 편집은 OmniVoice 지원 주민 6명으로 제한해 전체 목록 조회의 오류를 수정했고 다른 10명의 기존 음성 경로를 유지한다. 일반 TTS가 OmniVoice 작업을 가져가지 않도록 전용 작업 종류를 추가했다. 음성 수용량과 지연 판정도 종류별로 분리했다.

이 통합 보완 전에는 목록·라우팅 회귀 테스트가 실패했고, 수정 후 집중 Java 44개 및 릴레이 18개가 통과했다. 수용량 보완은 수정 전 2개 실패를 재현한 뒤 집중 Java 78개에서 실패·오류·건너뜀 없이 통과했다. 프런트엔드 선택 범위는 50개 파일, 400개 테스트가 통과했고 빌드도 통과했다. 최종 develop 후보의 전체 검증 결과는 MR의 검증 기록을 따른다. 이전 로컬 검증을 운영 배포 완료 증거로 해석하지 않는다.
