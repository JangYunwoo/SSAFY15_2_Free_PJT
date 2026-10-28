# 배틀로얄 서버 풀 최적화 측정 — 2026-10-28

## 변경

- 방별 총알 풀: 64개 준비, 필요할 때 확장, 최대 512개 보관. 기존 활성 총알 한도 512개 유지. 만료·카운트다운 취소 시 회수하며 소유자, 거리 감쇠용 누적 거리, 속도, 범주를 초기화한다. 총알 ID는 계속 증가한다.
- 총알 충돌용 두 좌표 배열과 지형 광선의 구간 배열 재사용. 지형 버퍼는 스레드별로 분리하고 최대 4,096개 double까지만 유지한다. 박싱된 Double 목록과 구간마다 생성하던 배열을 없앴다. 인접 구간이 공유하는 끝점 높이도 재계산하지 않는다.
- 이미 사용하던 HikariCP를 조정한다. 최대 20개·연결 대기 30초는 유지하고 기본 minimum-idle을 최대값에 맞춘다. 명시한 DB_POOL_MIN_IDLE은 우선하며 DB_POOL_MAX만 바꾸면 idle 기본값도 따라간다.

네트워크에 보낸 Map이나 JSON 버퍼는 풀에 넣지 않는다. 이미 만들어진 총알 스냅샷이 재사용 중인 총알의 새 상태로 바뀌지 않는다. 전송 주기, 피해량, 판정 규칙, DB 스키마는 바꾸지 않았다.

## 같은 EC2의 전후 시험

운영과 분리된 컨테이너, 같은 JRE 이미지, CPU quota 1, 컨테이너 메모리 768MiB, Java heap 256~512MiB, ActiveProcessorCount=1. 코어 affinity는 고정하지 않았으며 다른 CI 작업이 있는 공유 호스트다. 따라서 시간 측정은 변동 범위를 함께 제공한다.

기준 소스는 `54e0428257d3ac24288a503c8375b155d7e65e51`. 기준과 최종 후보에 같은 측정 코드를 넣었다. 4개 방 × 8명, 라이플·샷건 지속 발사, 50ms 시뮬레이션, 각 참가자 JSON 뷰 생성 10Hz. 200틱 준비 후 600틱을 측정하고 각 틱 처리 후 남은 50ms를 쉰다. 전후를 B/A/A/B/B/A 순서로 3회씩 실행했다. 아래 값은 각 실행 결과의 중앙값이다.

| 항목 | 수정 전 | 수정 후 |
|---|---:|---:|
| 틱 p95 | 95.77ms | 78.98ms |
| 틱 p95 범위 | 90.27~102.67ms | 73.66~90.76ms |
| 틱 p99 | 109.37ms | 92.99ms |
| 틱 CPU p95 | 90.22ms | 73.53ms |
| 측정 중 게임 스레드 CPU 합계 | 22.35초 | 18.15초 |
| 틱당 게임 스레드 할당량 | 19.71MB | 5.84MB |
| GC 횟수 | 165회 | 48회 |
| GC 정지 합계 | 182ms | 64ms |
| 전체 측정 구간 시간 | 38.40초 | 34.24초 |
| 틱 p50 | 2.65ms | 2.82ms |

할당량은 약 70%, GC 정지 합계는 약 65%, 틱 p95는 약 18% 줄었다. p50은 개선되지 않았고 시간 범위도 일부 겹친다. 이 1 CPU·4방 부하는 수정 후에도 50ms 예산을 초과한다. 모든 끊김 해소, 수용 인원 증가 또는 브라우저 FPS 개선을 이 시험만으로 주장하지 않는다.

추가로 한 방·8명 조건을 각 1회 측정했다. 틱 p95는 28.68→20.40ms, 틱당 할당은 4.93→1.45MB, GC 정지 합계는 30→12ms였다. 각 1회인 참고 수치이며 반복 부하 시험의 중앙값과 구분한다.

매 실행의 경기 시간, 발사 수, 명중·피해 합계, 활성 총알 수와 전송량은 같았다. 이 부하는 사격을 지속하기 위해 높은 HP와 예비 탄약 보충을 측정 코드에서만 사용한다. 운영 게임에는 넣지 않는다. 실제 소켓, 봇 AI, DB, 브라우저 렌더링은 포함하지 않으므로 실제 BOT 플레이는 별도로 검증한다.

## DB 풀 시험

같은 EC2의 별도 PostgreSQL 컨테이너, 비공개 내부 네트워크, 임시 데이터와 임의 비밀번호를 사용했다. 운영 DB에는 부하를 넣지 않았다. 같은 max=20에서 min=5/20을 번갈아 각 3회 시험했다. 설정한 대기 연결 수까지 준비한 후 50개 호출자가 각각 4회 연결을 빌려 읽기 전용 `SELECT pg_sleep(0.005)`를 수행한다. 이어 같은 burst를 한 번 더 실행한다.

| 항목: 3회 중앙값 | idle 5 | idle 20 |
|---|---:|---:|
| 첫 burst 연결 획득 p95 | 136.17ms | 63.89ms |
| 직후 burst 연결 획득 p95 | 105.01ms | 73.10ms |
| 설정한 idle 개수 준비 시간 | 309ms | 1,005ms |
| 요청 오류 | 0 | 0 |

첫 burst 대기 p95는 약 53% 줄지만 준비 시간과 평상시 연결 점유가 늘어난다. 완전히 같은 수의 연결로 예열된 두 풀의 지속 처리량 비교는 아니다. 틱의 순수 전투 계산은 DB를 호출하지 않으므로 이 수치를 FPS 개선으로 환산하지 않는다.

운영 읽기 확인 당시 PostgreSQL max_connections=100, 전체 연결 12개였다. 기존 최대 연결 한도는 늘리지 않았다. 인스턴스가 늘면 `20 × 인스턴스 수`와 다른 서비스·관리 연결 여유를 함께 계산해야 한다. [HikariCP의 minimumIdle 안내](https://github.com/brettwooldridge/HikariCP#frequently-used)는 급증 요청에 대한 고정 크기 풀의 준비 효과를 설명한다.

## 검증과 한계

- 최신 main `73246e663e9ca45a009303e23d12b048809e837e` 기반 최종 후보: 관련 테스트 177개, 실패 0, JAR 빌드 통과.
- 기존 지형 판정 구현과 4,000개 방향별 무작위 광선 및 수직·대각·경계·퇴화 사례 비교. 다중 스레드 버퍼 분리와 큰 일회성 요청의 보관 한도 검증.
- 총알 재사용의 거리·소유자 초기화, 이전 스냅샷 유지, 총알 ID 고유성, 활성 순서, 방 분리, 최대 보관·활성 한도 검증.
- DB 풀의 기본값·max 변경 연동·명시적인 idle override·기존 타임아웃 검증.
- 초기 후보에 대한 확장 서버 검사: 1,518개 중 기존 실패 3개, 건너뜀 4개. 실패는 NpcChatServiceTest:453, NpcRequestsTest:237, RacingRankTest:72이며 최적화가 없는 기준 소스에서도 각각 같은 실패가 재현됐다. 따라서 전체 테스트가 통과했다고 보고하지 않는다.
- 다른 작업의 BattleRules/Hitboxes/Navigation/Store/Service 가시성·실시간 수정은 이번 후보에 포함하지 않았다. 기존 작업 인덱스와 수정 파일은 보존한다.
- 운영 배포와 새 계정의 메인 `/` BOT 한 판 검증은 별도 승인 후 수행한다. 이 문서는 배포 전 측정 결과다.

원시 반복 결과, 환경, 중앙값·범위, DB 결과는 [측정 JSON](battle-server-pools-20261028.json)에 있다. 로컬 Windows JFR은 할당 원인 탐색에만 사용했고 위 EC2 비교 수치에는 섞지 않았다.

## 재측정

`BattleServerPoolBenchmark`는 test 소스의 독립 main이다. 기준 소스와 후보 소스에 같은 파일을 넣고 아래 임시 Gradle init 파일로 실행할 수 있다. 두 실행에서 JRE·CPU quota·heap·인자·서버 부하를 같게 유지한다.

```groovy
// /tmp/battle-pools.init.gradle
allprojects {
  afterEvaluate {
    if (plugins.hasPlugin('java')) {
      tasks.register('battleServerPoolBenchmark', JavaExec) {
        dependsOn tasks.named('testClasses')
        classpath = sourceSets.test.runtimeClasspath
        mainClass = 'com.ssafy.seoulisland.survival.BattleServerPoolBenchmark'
        args((project.findProperty('benchArgs') ?: '4 600 200').split(' '))
        jvmArgs '-Xms256m', '-Xmx512m', '-XX:ActiveProcessorCount=1'
      }
    }
  }
}
```

```sh
cd backend
./gradlew -I /tmp/battle-pools.init.gradle battleServerPoolBenchmark -PbenchArgs='4 600 200'
```

결과는 `BENCH_RESULT` JSON으로 출력한다. `BENCH_OUTPUT`으로 저장 경로를 지정할 수 있다. DB 비교는 `-PbenchArgs=db`와 `BENCH_DB_URL` / `BENCH_DB_PASSWORD`가 필요하며 반드시 분리된 일회용 DB를 사용한다.
