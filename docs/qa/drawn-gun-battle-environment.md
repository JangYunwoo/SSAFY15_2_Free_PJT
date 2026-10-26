# 환경 엄폐 확장 · 최종 로컬 검수

2026-10-25. 맵 버전 `yard-e6868deb21c30819`. 에셋 제작, 배치, 서버 판정, 봇, 실제 경기 화면 연결을 먼저 마치고 마지막에 검수했다.

[실제 봇 경기](http://127.0.0.1:5173/battle-play.html) · [전체 맵/거점별 걷기](http://127.0.0.1:5173/battle-review.html)

## 구현

- 220 × 220m 기존 굴곡 지면과 중앙 엄폐24개를 유지하고, 출입 가능한 건물8동·나무96그루·바위62개·낮은 담13개를 추가했다.
- 건물4종: 물류창고, 정비소, 주택, 관리동. 앞뒤 출입구와 측면 창문이 실제로 열려 있고 실내 엄폐/전리품이 있다. 문 통과에 점프나 별도 상호작용은 필요 없다.
- 외곽8거점, 숲12곳, 시작점→거점→중앙으로 이어지는 바위 엄폐와 흙길을 배치했다. 모든4~8인 시작점과 첫 총 접근 경로를 보호했다.
- 벽/창 아래턱/기둥/지붕, 나무 줄기, 바위를 실제 이동·탄환·시야·카메라 판정에 연결했다. 바위는 모델에서 추출한 볼록면이며 빈 AABB 모서리를 막지 않는다. 나뭇잎에는 탄환 차단 판정이 없다.
- 서버는 건물마다 전리품4개씩, 나머지는 외부에 배치한다. 최초 총8개와 추가48개이며 모두 실제 서버가 소유한다. 검토 화면의 예시 전리품은 경기 결과를 예측하지 않는다.
- 봇은1.5m A* 경로로 벽과 나무를 돌아가며 건물 거점을 순회한다. 피격 시 근처의 시야가 차단되는 엄폐 후보를 찾고, 자기장 복귀를 우선한다. 실제 입력/총알/소모품 규칙을 그대로 사용한다.
- 나무2종에 거리별 LOD와 알파 컷아웃을 적용하고, 같은 모델은 GPU 인스턴스로 그린다. 기존 P0 Blender 씬을 보존한 별도 원본을 저장했다.

## 마지막 검수 결과

| 항목 | 결과 |
| --- | --- |
| 서버 Battle/Survival 테스트 | 77개 통과 |
| 프런트 Battle/Survival 테스트 | 70개 통과 |
| 기존 P0 파일·모션·소리 검사 | 317개 통과 |
| 환경 GLB12개 | validator 오류0·경고0, UV/재질/삼각형 예산 검사 통과 |
| 문·창문·벽·지붕·볼록 바위·나무 | 서버/클라이언트 판정 검사 통과 |
| 4~8인 시작점/첫 총/건물 실내 | 이동 가능·경로 연결 검사 통과 |
| 실행 빌드 | 프런트 production / 백엔드 bootJar 성공 |
| 실제 인증 REST·WebSocket·PostgreSQL 경기 | 봇7명,242.9초 자연 종료, 테스트 참가자3위, 연습 기록 미저장 |
| 실제 브라우저 경기 | 총 획득→3발 발사→장전8/5→시점 전환→탈락/관전→186초 최종 종료,4위 |
| 브라우저 오류/경고 | 관찰0건 |

검수에서4인 시작점과 겹친 서쪽 창고를 옮긴 뒤 전체 관련 검사를 다시 통과했다. 시간 배속, 강제 승리, 순간이동, 테스트 무적을 사용해 라이브 경기를 통과시키지 않았다. 검토 화면에서는 창고 출입구 X-18/Z-54에서 실내 X-18/Z-62.9까지 걸었고, 옆 기둥에서 이동이 막히는 것을 확인했다. 실제 경기 화면에서는 나무·건물·바위와 주변을 이동하는 봇을 확인했다.

로컬 기능 검수다. 사람8명의 WAN 경기, 저사양 기기 부하, 장기 밸런스와 재방문율은 별도 플레이 테스트가 필요하다. 기존 메인 앱의1500kB 청크 경고가 남아 있다.

전체 맵과 거점 이동 도구 (개발 작업 폴더의 로컬 기록, MR 미포함)

실제 경기에서 바위 사이 이동·발사·장전·1인칭 전환 (개발 작업 폴더의 로컬 기록, MR 미포함)

실제 경기 최종 종료 (개발 작업 폴더의 로컬 기록, MR 미포함)

## 원본과 재현

- 전체 맵 Blender 원본 (개발 작업 폴더의 로컬 기록, MR 미포함), 모듈 키트 원본 (개발 작업 폴더의 로컬 기록, MR 미포함).
- 모델/텍스처 제작: `assets/battle-royale/sources/environment/environment_kit.py`, `tools/battle-assets/produce-environment-textures.py`. 배치: `tools/battle-assets/place-environment.py` → `connect-terrain.mjs` → `package-review.mjs`.
- 판정: `BattleObstacles.java`, `BattleNavigation.java`, `battleObstacles.js`. 데이터: `shared/battle-rules.json`, `shared/battle-terrain.json`.
- 서버 검수: Java21, backend에서 `gradlew.bat test --tests '*Battle*Test' --tests '*Survival*Test' bootJar --offline --console=plain`.
- 프런트 검수: frontend에서 `node --test tests/battle-*.test.js tests/survival*.test.js`, `npm run build`.
- 에셋 검수: 루트에서 `node tools/battle-assets/validate-environment.mjs`, `node tools/battle-assets/validate-p0.mjs`.
- 실행: 기존 Docker PostgreSQL을 사용하고 `tools/battle-assets/start-battle-local.ps1`로8080 서버, frontend의 Vite로5173을 실행한다. 별도 연습DB를 사용한다.
- 실제 서버 증거 (개발 작업 폴더의 로컬 기록, MR 미포함), 브라우저 증거 (개발 작업 폴더의 로컬 기록, MR 미포함), 에셋 검수 (개발 작업 폴더의 로컬 기록, MR 미포함), 통합 소스 지문 (개발 작업 폴더의 로컬 기록, MR 미포함).
