## 문제

300명 범위에서 가상 접속자 서버 용량을 찾고, RULE/실제 AI 품질을 혼합하지 않은 채 행동 품질 측정 가능 여부를 검증합니다.

## 실험 조건

- 실행 커밋: `ae7394d73525e53ae383c8e20e254f99080417cf`
- Seed `20261109`, 시나리오 A, 이동 50%
- 각 단계 워밍업 120초 + 측정 480초
- 테스트 DB `seoulisland_perf`, API 18080, JVM `-Xmx1g`, DB pool 20
- 가상 접속자 10/30/75/150/225/300; 경계 225/300 각 2회 추가
- RULE 1/10 smoke; 실제 AI는 relay/비용 한도 부재로 미실행

## 결과와 병목 근거

- 225명 3/3 통과, 300명 1/3 통과.
- 300명 실패: DB pool timeout 2회 또는 API p95 17.3초/DB pending 153.
- CPU 최고 13.9%, heap 최고 333 MB여서 CPU/heap 포화 근거는 없음.
- RULE 10명: verified 0%, recovery 0%, stuck 15.38%, 실패 2건 모두 `PATH_NOT_FOUND`.
- 브라우저 225명: 평균 39.9 FPS, 하위 1% 9.2 FPS.

## 수정 내용

- dry-run과 실행 경로에 Seed 전달·기록을 추가했습니다.
- 기존 metrics contract를 재사용해 B3 목표 정체와 B6 약속 funnel을 집계합니다.
- 공식과 통과 기준은 바꾸지 않았습니다.
- 300명 실패 원인이 실행별로 달라 추측성 병목 수정은 하지 않았습니다. 수정 전후 성능 비교는 해당 없음입니다.

## 재현 방법

```bash
AGENT_SEED=20261109 SCENARIO=A STEPS=10,30,75,150,225,300 WARMUP_S=120 DURATION_S=600 MOVING=0.5 \
  bash tools/perf/run-society.sh
```

경계·RULE·브라우저의 정확한 설정과 원시 결과는 아래 결과 디렉터리의 `config.json`, `summary.csv`, `summary.md`를 참조하십시오.

## 테스트

- `node --test frontend/tests/agent-society-perf.test.js` — 10/10 통과
- backend `AgentRosterApiTest` — BUILD SUCCESSFUL

## 수정 전후 표

| 항목 | 수정 전 | 수정 후 |
|---|---|---|
| 재현 Seed | dry-run/일부 실행에서 누락 | `AGENT_SEED` 전달 및 결과 기록 |
| B3 | 결과 누락 | 목표별 정체 시간 집계 |
| B6 | 결과 누락 | created→invited→accepted→arrived→completed 집계 |

## 남은 위험

- 이 결과는 10분 로컬 실험이며 24시간 안정성을 증명하지 않습니다.
- 300명은 변동성이 크고 merge/운영 적용 가능한 안정 용량으로 판단할 수 없습니다.
- RULE 품질 smoke가 기준 미달이며 실제 AI는 미검증입니다.
- 225명 서버 통과와 225명 브라우저 UX 통과는 별개입니다.

## 결과 파일

- `docs/perf/results/agent-society-2026-11-09-capacity-300/summary.md`
- `docs/perf/results/agent-society-2026-11-09-capacity-300/summary.csv`
- `docs/perf/results/agent-society-2026-11-09-capacity-300/summary-table.md`
- 하위 폴더에 raw JSON, 서버 로그, 시스템 시계열, STOPPED 원본, RULE/브라우저 결과 포함

## 운영 적용 시 주의점

현재 안전 권장치 225는 동일한 테스트 환경의 가상 접속자 기준입니다. 운영 상한을 바로 변경하지 말고, 전용 테스트 환경의 24시간 soak, 300명 DB/API 시계열 진단, RULE/실제 AI 품질 통과 후 적용해야 합니다. 자동 merge는 설정하지 않습니다.
