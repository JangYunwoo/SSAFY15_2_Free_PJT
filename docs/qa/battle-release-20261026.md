# 배틀로얄 통합 MR 검증

2026-10-26, Asia/Seoul. 기존 초기 데모 MR !302 병합 후의 후속 완성본을 한 MR로 묶었다.

## 범위
그림 총 제작·저장·장착, 단독 훈련과 허수아비/무한 예비 탄약, 난이도별 7봇 경기, 공개/비공개 대기실·참가 코드·준비·시작·재접속·결과, 지형/엄폐·노출 부위 판정·엎드리기, 시점/감도/키 설정·튜토리얼·조준 연습, 무기 표현·장전·방향 음향·차폐를 포함한다.

배포에 필요한 frontend/public/battle-assets 리소스 422개만 포함했다. assets/ 제작 원본, Blender/원시 glTF·bin·원본 SVG 작업, 독립 건물 에셋, 실제 계정 화면 캡처, 로컬 QA 실행기와 런타임 데이터는 제외했다. GLB 39개의 외부 버퍼/이미지 참조가 모두 존재함을 확인했다. 배포 모델의 라이선스와 음원 source inventory는 함께 보존했다. 사용자 전달 음원의 개별 출처/라이선스 확인은 해당 sources.json에 남아 있는 제한 그대로다.

## 이번 게시에서 실행한 검사

- npm ci --ignore-scripts --no-audit --no-fund 후 npm test: 프런트 전체 1,339개 통과. 실패·스킵 0.
- npm run build: main/admin/F1/battle-play/battle-review/battle-study 진입점을 함께 빌드. 성공, 기존 대형 청크 경고 유지.
- Java 21, ./gradlew test --tests '*Battle*Test' --tests '*Survival*Test' postgresTest --tests '*Battle*PostgresTest' bootJar --offline: 서버 157개 + 실제 PostgreSQL 9개 통과. 실패·오류·스킵 0, bootJar 성공. deprecated/unchecked/JVM 경고 유지.
- 실제 PostgreSQL 16 Testcontainers·로그인/CSRF·JDBC 세션·WebSocket·20Hz 스케줄러에서 4인 경기 130초(시뮬레이션 125.65초), 8인 경기 161초(155.75초) 자연 종료. 결과 각각 4/8건 저장, 재접속·재매칭·중복 결과 방지 확인.
- 1명+7봇 연습 410초(시뮬레이션 407.30초) 자연 종료. 대전 기록 0건·재화 불변·재접속·다시 시작 통과. 시간/체력/좌표/결과를 강제로 변경하지 않았다.
- SQL/세션·방 권한·private 코드·CAS 저장·소켓 순서/연결 교체·XSS 경계를 별도 읽기 전용 리뷰했다. 게시를 막을 확실한 결함은 발견하지 못했다.
- 신규 DB 마이그레이션 없음. 병합된 V20261023033345__drawn_gun_battle.sql과 Store @Component의 예외 처리 의도를 유지했다. 최신 main에서 이동한 RoomHub.close API에 맞췄다.

## 최신 main 통합 후 재검증

최신 main 8542c3ed의 엔진·시계·NPC 변경을 통합한 뒤 프런트 전체 1,344개, 서버 관련/통합 호환 검사 186개가 통과했다. 실패·오류·스킵 0. 실제 PostgreSQL 9개 경기/저장 검사는 같은 배틀 코드에서 실행한 결과를 재사용한다. 관리자/F1과 배틀 페이지의 Vite 진입점을 하나의 rollupOptions로 유지했다. 도로 계산 MR !584를 임시 통합한 관련 검사 74개도 통과한 후 그 패치를 되돌려 두 기능의 MR을 분리했다.

## 재사용 증거와 제한

기존 작업 채팅에서 수행한 Chrome 4계정 대기실/재접속·음향·전투·그림 전송 검증은 각 QA 문서의 과거 실행 기록이다. 이번 게시에서 같은 브라우저 시나리오를 재실행한 것으로 보고하지 않는다. 사람 다중 플레이·WAN/물리 헤드폰 청취·고부하·모바일·재미/밸런스·추가 OS 입력의 원인은 미검증/미확정 범위로 남는다. 로컬 QA 증거 링크는 MR에 포함되지 않음을 표시했다.

실행: 기존 PostgreSQL·백엔드·프런트를 켜고 로그인 후 /battle-play.html 또는 서울섬 게임 메뉴를 연다. 필수 신규 환경 변수는 없다. 배틀은 단일 서버 메모리 방 구조이며 BOT 연습에 대전 보상/기록을 주지 않는다.
