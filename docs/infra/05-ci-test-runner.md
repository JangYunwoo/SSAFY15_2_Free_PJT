# CI 테스트 러너와 빠르게 머지하기

작성일: 2026-10-31 · 근거: 2026-10-30 GitLab 파이프라인 기록, EC2 `sar` 기록, 러너 설정

## 한 줄 요약

**테스트는 운영 EC2 의 3코어를 나눠 쓴다. 피크에 줄이 길어지므로, 같은 테스트를 다시 돌리지 않고 실패는 빨리 끝내는 쪽으로 맞춰 두었다.**

## 러너 구성

| 항목 | 값 |
| --- | --- |
| 장비 | 운영 EC2 1대, t3.xlarge (4 vCPU · 16GB · 버스트형) — 백엔드 · Postgres · LiveKit · 채팅 모델과 같은 장비 |
| `ec2-test` | docker 실행기, 동시 3잡, `cpuset_cpus = "1-3"`, 잡마다 메모리 4g |
| `ec2-deploy` | shell 실행기, 동시 1잡, `/usr/local/bin/seoulisland-deploy.sh` (저장소에 없음) |
| 0번 코어 | 테스트 · 빌드가 쓰지 않는다 (운영 몫) |

## 2026-10-30 에 느렸던 이유

- 15~18시 MR 테스트에 든 러너 시간 **423분** > 3시간 동안 쓸 수 있는 시간 360분. 잡은 **실행 1~4분, 대기 10~17분**.
- 피크 CPU 63~76% = 테스트 cpuset(3/4 코어) 상한. 메모리 · 디스크는 여유. **슬롯을 늘려도 빨라지지 않는다.**
- 줄을 가장 많이 먹은 건 **오래된 브랜치**: 자기 브랜치의 옛 CI 설정으로 백엔드 전체 테스트(26~58분)를 돌리고 실패 · 재시도를 반복했다.
- 같은 MR 에 push 할 때마다, 바뀌지 않은 쪽(backend / frontend) 테스트도 다시 돌았다.

## 지금 CI 가 하는 일

| 규칙 | 효과 |
| --- | --- |
| MR 은 **main 의** [`.gitlab/ci/pipeline.yml`](../../.gitlab/ci/pipeline.yml) 로 돈다 (CI 설정을 바꾸는 MR 만 자기 사본) | 오래된 브랜치도 최신 테스트 방식 |
| 같은 입력으로 이미 통과한 잡은 건너뜀 ([`scripts/ci-pass-cache.sh`](../../scripts/ci-pass-cache.sh)) | 프론트만 고친 push 는 백엔드를, docs 만 고친 push 는 둘 다 15초 만에 통과 |
| Draft MR 은 파이프라인 없음 | Ready 로 바꾼 뒤 `scripts/Enable-MrAutoMerge.ps1 <MR>` 이 파이프라인을 시작하고 자동 머지를 건다 |
| CI 의 백엔드 테스트는 첫 실패에서 멈춤 (`--fail-fast`) | 실패하는 MR 이 슬롯을 빨리 비운다. 전체 실패 목록은 로컬에서 본다 |
| main push 는 테스트 없이 배포만 | MR 에서 검증한 것을 반복하지 않는다 |
| 선택했는데 0개 실행 = 실패, 고를 게 없음 = 이유 남기고 통과 (`ci-test-count.sh`, `ci-report/*.json`) | "No tests found" · 태그로 빠진 테스트가 초록불로 숨지 않는다 (10번 B) |
| 통과 캐시 키에 이미지 digest · 런타임 · 실행 명령 · main 의 pipeline.yml, 기록 커밋은 API 로 성공 확인 | 다른 조건에서 통과한 기록을 재사용하지 않는다 (10번 C) |
| 백엔드 전체는 `backend-test 1/2` · `2/2` 로 나눠 돈다 (`backend-test-shard.sh`) | 전체가 잡 하나의 30분 상한을 넘지 않게 (10번 C) |
| 공통 패키지(`scripts/backend-test-hubs.txt`) · `application*.yml` · 선택기 자체 변경 → 백엔드 전체, 테스트 없는 백엔드 변경 → `compile`(컴파일 + 컨텍스트 스모크) | 공통 코드 변경이 테스트 1~2개 · 0개로 통과하지 않는다 (10번 A) |
| PostgreSQL 태그 테스트는 `backend-postgres-test`(경고 단계): SQL 변경 → 마이그레이션 3개, 전체 → 전부 | CI 에서 한 번도 안 돌던 postgres 테스트가 돈다 (10번 A) |
| `selection-audit`(경고 단계): 새 백엔드 · shared 파일이 테스트를 하나도 안 고르면 실패 | 테스트 없는 새 패키지가 조용히 늘지 않는다 (10번 A) |
| `migration-guard`(경고 단계, 모든 MR, main 의 사본 실행): 적용된 마이그레이션 수정 · 삭제 · 이름 변경, 순번식 · 중복 버전 → 실패, contract 문장 → 경고 | 이미 운영에 적용된 SQL 을 고치는 MR 을 사람 눈 대신 CI 가 막는다 (10번 D) |
| `migration-upgrade`(경고 단계, SQL 변경 MR): main 스키마 + 대표 행 → 브랜치 마이그레이션 → 빈 DB 와 스키마 비교 → 앱 기동 | 빈 DB 에서만 되는 마이그레이션이 운영 업그레이드에서 깨지는 것을 MR 에서 본다 (10번 D) |
| `ci-report`(`.post`, 항상, 토큰 없음): 잡별 선택 · 이유 · 실행 수 · 시간 · 캐시 건너뜀을 `ci-report/summary.md` 로, MR 위젯 "CI selection report" 링크 | 왜 이 테스트만 돌았는지 MR 에서 바로 본다 (10번 I-1) |
| `deploy-script-test`(경고 단계, deploy/ 변경 MR, 읽기만): 배포 스크립트의 `set -x` · `bash -x` · `env >` · `printenv` → 실패. `ci-report` 잡은 보고에 토큰 · 키 · env 덤프 모양이 있으면 보고를 지우고 실패 | 비밀값이 잡 로그 · 아티팩트에 남지 않게 (10번 K-6) |
| `frontend-build`(경고 단계): frontend · shared · assets 변경 MR 에서 `npm run build` | 프론트 빌드 깨짐을 배포 때가 아니라 MR 에서 본다 (10번 E) |

## 팀 규칙

1. **2026-10-31 이전에 만든 브랜치는 main 을 한 번 병합한다.** 그래야 위 규칙이 적용된다. 병합 전에는 그 브랜치의 옛 설정으로 돈다.
2. **push 전에 영향받는 테스트를 로컬에서 돌린다.** CI 에서 실패를 발견하면 줄을 한 번 더 선다.
   - 둘 다: `node scripts/test-parallel.mjs related`
   - 백엔드: `bash scripts/run-backend-tests.sh related`
   - 프론트: `cd frontend && npm run test:related`
3. **작업 중인 MR 은 Draft 로 연다.** 다 되면 Ready → `powershell -ExecutionPolicy Bypass -File scripts/Enable-MrAutoMerge.ps1 <MR>`.
4. 실패한 파이프라인은 그대로 Retry 하지 말고 로컬에서 고친 뒤 push 한다.

## 배포 빌드 (확인 결과)

`seoulisland-deploy.sh` 는 EC2 안에서 프론트 · 백엔드를 빌드한다. 다만:

- 빌드 컨테이너는 코어 1~3, `--cpu-shares 512` 로 테스트 · 서비스(1024)보다 우선순위가 낮다.
- 이전 배포 뒤 `frontend` · `shared` · `backend`(테스트 제외) 가 안 바뀌었으면 빌드 없이 끝난다.
- 기다리던 배포는 최신 main 을 받으므로, 머지가 몰려도 뒤 배포는 대부분 "변경 없음" 으로 끝난다.

그래서 배포 쪽은 바꾸지 않았다.

## 더 빨라지려면 (비용 듦)

테스트 전용 러너를 따로 두면 운영과 CPU 를 나눠 쓰지 않는다. 운영 EC2 는 0번 코어만 서비스 몫이라, 피크 때 테스트 한계가 3코어다.
추가 EC2 또는 인스턴스 증설은 SSAFY 승인과 비용이 필요하므로 팀에서 결정한다.

## 백엔드 영향 테스트가 10~12분 걸리는 이유 (2026-10-30 측정)

`admin.*` 를 고른 잡(761131, 12분)의 시간:

| 구간 | 시간 |
| --- | --- |
| 이미지 · 캐시 · Gradle 시작 | 0.5분 |
| `compileJava` + `compileTestJava` | 3분 (MR 마다 build 폴더가 없어 처음부터 컴파일) |
| `test` 작업 | 8.3분 — 그중 테스트 본문 합계 3.6분, 나머지는 Spring 컨텍스트 시작 |

- `admin` 테스트 파일 24개가 서로 다른 `@MockitoBean` · `properties` · `@Import` 를 써서 **컨텍스트를 각자 새로 띄운다** (3코어를 나눠 쓰는 CI 에서 한 번에 수 초).
- 느린 클래스: `AdminActionApiTest` 47초(9개, 실제 로그인 · 섬 접속 흐름), `AdminGuardApiTest` 19초, `PlayerReportApiTest` 15초, `FarmApiTest` 19초.

줄이는 방법 (테스트 담당자가 자기 도메인부터):

1. 같은 도메인 테스트는 **공통 테스트 설정 하나**(같은 properties · 같은 목 빈)를 쓰게 맞춘다. 설정이 같으면 Spring 이 컨텍스트를 재사용한다.
2. HTTP · 섬 접속이 필요 없는 규칙 검사는 `@SpringBootTest` 대신 단위 테스트로 뺀다.
3. `@DirtiesContext` 는 꼭 필요할 때만 쓴다 (지금 3곳).
