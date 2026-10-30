# 배틀 수용량 측정·프로파일 실행 가이드

이 가이드는 준비된 로컬 하네스와 운영 JVM의 동적 JFR 캡처 명령을 구분한다. **`운영 실험 실행해`라는 명시적 승인 전에는 운영 게임방 생성, 운영 봇 접속, 운영 JFR 시작, 운영 부하 발생을 실행하지 않는다.**

## 로컬 검증

운영 서버와 DB에 연결하지 않는 인프로세스 측정이다. 최악의 경우 10개 방 단계 × A/B × Seed 3개 × 70초로 약 70분에 준비·정리 시간이 더해진다. 한 단계가 실패하면 더 높은 방 수는 실행하지 않는다.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/Run-BattleCapacityProfile.ps1
```

로컬 JVM의 CPU·할당·GC·Lock JFR도 함께 남기려면:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/Run-BattleCapacityProfile.ps1 -Profile
```

짧은 연기 검증은 별도 결과 경로와 `-WarmupSeconds 0 -MeasureSeconds 1`을 사용한다. 공식 결과 경로는 기존 `README.md`나 `raw/runs.csv`가 있으면 덮어쓰지 않고 실패한다.

결과는 `docs/perf/results/battle/battle-capacity-profile-YYYY-MM-DD/` 아래 `README.md`, `environment.md`, `raw/*.json`, `raw/runs.csv`, `reports/`, `profiles/`에 저장된다.

## 운영 실행 전 점검

아래는 승인 이후에만 수행한다.

1. 측정 대상 Git SHA와 현재 배포 SHA가 같은지 확인한다.
2. 배포와 CI 작업이 없고 서버가 유휴 상태인지 60초 확인한다.
3. EC2 전체/JVM/컨테이너/코어별 CPU, heap, GC 기준값을 기록한다.
4. 결과 디렉터리가 비어 있고 디스크에 JFR 최대 크기 이상의 여유가 있는지 확인한다.
5. CPU 90% 이상, 연결 종료, 서버 오류, 배포 감지 시 즉시 부하를 중단한다.

## 운영 JVM 동적 JFR

JVM 재시작이나 옵션 변경 없이 실행 중 프로세스에 붙는 명령이다. `<PID>`와 `<ABSOLUTE_RESULT_DIR>`는 점검 후 확정한 값으로 바꾼다. 부하 실행과 JFR 실행은 분리하며, JFR 오버헤드가 공식 수용량 결과에 섞이지 않게 한다.

상태 확인:

```bash
jcmd <PID> VM.version
jcmd <PID> JFR.check
```

정상 1방, B 최대 통과 방 수, B 최초 실패 방 수를 A/B 각각 별도 캡처한다. 각 캡처는 90초 상한과 1GiB 파일 상한을 둔다.

```bash
jcmd <PID> JFR.start name=battle_capacity settings=profile duration=90s maxsize=1g dumponexit=true filename=<ABSOLUTE_RESULT_DIR>/profiles/battle-capacity.jfr
jcmd <PID> JFR.check
```

조기 중단 또는 명시적 덤프:

```bash
jcmd <PID> JFR.dump name=battle_capacity filename=<ABSOLUTE_RESULT_DIR>/profiles/battle-capacity-partial.jfr
jcmd <PID> JFR.stop name=battle_capacity filename=<ABSOLUTE_RESULT_DIR>/profiles/battle-capacity-stopped.jfr
```

부하를 먼저 중단한 뒤 JVM 상태를 보존한다. JVM 재시작, 배포, 강제 종료는 이 절차에 포함되지 않는다.

## 분석

JDK Mission Control 또는 `jfr view`/`jfr print`로 CPU Method Sampling, Thread CPU, Allocation, GC, Thread State, Monitor/Lock, Exception, Socket 이벤트를 확인한다. [분석 템플릿](BATTLE_CAPACITY_PROFILE_ANALYSIS_TEMPLATE.md)에 수치와 근거 이벤트를 기록하며 측정하지 못한 값은 추정하지 않고 `미측정`으로 남긴다.
