# MR !236 최신 main 통합 검증 (2026-10-23)

최신 main c6b0d89를 반영하고 PropertyService.java 1곳, engine.js 4곳의 충돌을 해결했다.

- 필지 구매 조회에 property_class를 네 번째 값으로 유지하고 한도 검사 참조도 같은 위치로 맞춘다. 농장섬은 일반 부동산 보유 한도에서 제외한다.
- main의 빈집 입주 정책을 유지한다. starter_layout을 신규 구매 시 자동 배치하지 않으며 기존 소유자의 가구를 지우지 않는다.
- 큰 지도를 열 때 소유 상태 새로고침과 freeCenter 초기화를 함께 실행한다.
- 소유 주택 이름 중복 방지와 확대에 맞는 목적지 이름표 좌표/우선순위를 함께 유지한다.
- 소유 주택 아이콘/라벨과 파란 내 위치 마커를 함께 표시하고 소유 장소 검색·내 위치 중앙 복귀를 모두 유지한다.
- main의 부동산 건물 진입 동선·텃밭 분양·조이스틱·카트/레이스·카메라 변경은 보존했다.

## 실제 검증

- frontend의 npm test: 832개 통과, 실패/skip 0. npm run build와 engine.js 문법 검사 성공.
- backend의 test --tests com.ssafy.seoulisland.profile.CreationApiTest: 3개 통과.
- postgresTest의 FarmIslandOwnershipPostgresTest 5개, PropertyPostgresTest 20개, PropertyCatalogPostgresTest 9개: 34개 통과. bootJar 성공.
- 주택 구매·재판매 빈집 초기화, 농장섬 선/후구매의 일반 5개 한도·잔액 보존, 기존 창작물 API와 새 DB 전체 마이그레이션을 검사했다.
- 테스트 전 Docker가 꺼져 실패했고, 기동 후 main의 V69 중복도 확인했다. 최종 검증은 팀의 수정이 반영된 V69 창작물/V70 성형/V71 빈집/V72 슈퍼카를 그대로 사용했다. 이 MR의 DB 파일 차이는 없다.
- 독립 Testcontainers PostgreSQL/S3Mock을 사용했고 실제 사용자 DB·원본 폴더·실행 서버는 검증 대상으로 삼지 않았다.
- 기존 번들 1500kB 초과, deprecated/unchecked API·일부 스케줄러 종료 대기 경고는 남는다. 이번 통합 상태의 수동 브라우저 QA는 미실행이다. 이전 QA 문서/캡처는 과거 기록이며 이번 실행 결과가 아니다.
