# 6단계 — 관리자 NPC 운영 · 관측 (2026-10-26)

관리자 화면 `/admin/` → 주민(NPC) 탭 한 장에서 문제 모드 · 문제 주민 · 신고를 보고, LLM 을 끄고 켠다.

## 화면 순서

1. **경고** — 아래 기준에 걸린 것만 (빨강 critical · 노랑 warn · 회색 info)
2. **운영 모드** — 🤖 LLM 대화(자동) · 📒 노트만(LLM 끔) · ⛔ 대화 끔(kill switch). 누르면 사유를 묻고 `admin_actions` 에 `NPC_CONTROL` 로 남긴다.
   LLM 차단기 상태 · 마지막 정상 LLM 시각 · 마지막 실패 · 모델 · 자리 · 줄 · 릴레이 수 · 작업 줄 깊이
3. **숫자** (거르기: 주민 · 모드 llm/notes/fallback/실패 · 최근 1/6/24시간) — 말 수 · LLM · 노트 · fallback · timeout · 실패 · 성공률 · 실패율 ·
   첫 답변 p50/p95 · 전체 p95 · LLM p95 · LLM 대신 노트 까닭 · 실패 코드 · 최근 1시간 fallback · 마지막 LLM 대답 · 중복 보상 수
4. **주민별** — 실패율 · fallback 높은 순, 신고 수. 주민 이름을 누르면 그 주민으로 거름
5. **릴레이 PC** (기존)
6. **대사 신고** — 안 본 것 / 처리한 것 / 모두. [고침] · [문제 아님] · [지켜봄] 을 누르면 메모를 묻고 `NPC_REPORT_RESOLVE` 로 남김

## 경고 기준

| 코드 | 기준 |
|---|---|
| DUPLICATE_REWARD (critical) | 창 안에서 같은 부탁에 QUEST_REWARD 원장이 2줄 이상 |
| RELAY_OFFLINE (critical) | relay 모드인데 붙은 릴레이 0 |
| LLM_BREAKER_OPEN (critical) | 회로 차단기 열림 (5단계) |
| FAIL_RATE (critical) | 대화 최종 실패율 > 5% (말 20번 이상일 때) |
| SLOW_P95 (warn) | 첫 답변 p95 > 5초 (말 20번 이상) |
| FALLBACK_SURGE (warn) | 최근 1시간 fallback 비율 > 30% 이고 창 전체의 2배 넘음 |
| QUEUE_FULL (warn) | 릴레이 작업 줄 ≥ 상한의 80% |
| REPORT_SURGE (warn) | 최근 1시간 대사 신고 ≥ 5 |
| NPC_OFF (warn) · NOTES_ONLY (info) | 운영 모드가 자동이 아님 |

외부 알림 시스템은 없어서 화면 경고부터 했다 (새 모니터링 플랫폼은 들이지 않음).

## API

| | |
|---|---|
| `GET /api/v1/admin/npc/ops?npc=&mode=&hours=` | `{ ops: { total, filtered?, npcs, errorCodes, lastHour, lastLlmAt }, status, reports, reportsLastHour, duplicateRewards, alerts }` |
| `POST /api/v1/admin/npc/control { mode: auto·notes·off, reason }` | 운영 모드. 사유 2~200자 · 감사 기록 |
| `GET /api/v1/admin/npc/reports?limit=&npc=&handled=` | 신고 + `handledAt` · `resolution` |
| `POST /api/v1/admin/npc/reports/{id}/resolve { resolution: fixed·ignored·watch, reason }` | 처리 · 이미 처리면 409 · 감사 기록 |

모두 관리자 확인(`AdminGuard`), POST 는 기존 CSRF(`/api/v1/admin/**`). 마이그레이션 `V20261026035429__npc_report_handling.sql`
(`npc_reports` 에 `handled_at · handled_by · resolution`, 이미 있는 행은 미처리).

운영 모드는 서버 메모리에만 둔다 — 다시 켜면 자동(LLM). 오래 끄려면 기존 `NPC_ENABLED=false`.
대화 끔이어도 생활(계획표) · 부탁 · 수첩은 그대로 (LLM 이 아닌 서버 규칙).

## 안전

- 화면에 시스템 프롬프트 · 비밀값을 보내지 않는다 (테스트: 응답에 "대화 규칙" · "서울섬 이야기" 없음)
- 플레이어 대화 원문은 서버가 모으지 않는다. 신고 대사 · 사유는 저장할 때 개인정보를 가린다 (3단계)
- 운영 숫자는 플레이어 id 를 밖으로 내보내지 않는다 (대화 묶음 계산에만)

## 테스트

- `NpcOpsAdminDbTest` (PostgreSQL · 서블릿): 일반 회원 403 · 손님 401 · 관리자라도 CSRF 없으면 403 · 사유 없으면 400 · 모르는 모드 400 ·
  off → 대화 503 NPC_DISABLED · 부탁 · 계획표 200 · 경고 NPC_OFF · notes → 대화 · 모드 rest · auto 복귀 · 감사 기록 3줄(사유 · from/to) ·
  신고 미처리 거르기 · 처리 · 다시 처리 409 · 감사 기록 · ops 에 주민별 신고 · llm_error · 중복 보상 0 · 프롬프트 미노출
- `NpcOpsStatsTest`: 모드별 수 · 실패율 · p50/p95 · fallback · 거르기 · 실패 코드 · 창 밖 제외 · 경고 9종 · 말이 적으면 비율 경고 없음
- `MigrationVersionTest` · `MigrationAndConstraintTest` 통과
- NPC 백엔드 211개 · 프런트 1039개 통과 · 프런트 빌드(admin 묶음 88.9 kB)

브라우저 확인은 하지 않았다 (관리자 로그인이 GitLab 허용 목록 계정이라 이 PC 에서 띄우지 못함) — 화면은 기존 표 · 버튼 클래스만 썼다.
