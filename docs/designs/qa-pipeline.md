# 베타 QA 파이프라인

게임 안 신고 → 관리자 분류 → 베타 테스터 보상 → GitLab 이슈 → 매일 01:00 `qatodo.md` → 다음 날 픽스.

신고 접수 · QA 보드 · 체크리스트는 S3 (`admin/feedback`, docs/designs/admin-console.md §2) 에 이미 있다. 이 문서는 그 위에 얹는 것만 다룬다.

```
[게임] 폰 [🐞 버그 · 의견] (스크린샷 · 자동 첨부, 시간당 5건)          ← S3
   ↓ feedback_tickets
[관리자 QA 보드] 분류: TRIAGED · IN_PROGRESS · RESOLVED = 받아들임      ← S3
   ├─ 베타 테스터면 기본 보상, [👍 좋은 신고] 면 추가 보상 (폰 메일)       ← §1
   ├─ GitLab 이슈로 미러, 이슈가 닫히면 티켓 해결                          ← §2
   ↓
[매일 01:00 KST] 열린 티켓 → qa-todo 브랜치 docs/qa/qatodo.md            ← §3
```

분류는 GitLab 라벨이 아니라 QA 보드에서 한다. 그래서 webhook · webhook 비밀 · 라벨 위조 문제가 없다. GitLab 은 개발자가 보기 위한 사본이다.

## 1. 베타 테스터 보상 (완료)

| 무엇 | 규칙 |
|---|---|
| 테스터 | `players.beta_tester`. 관리자 유저 화면 [🧪 베타 테스터 켜기] (사유 필수 · 감사 로그 `BETA_TESTER_SET`) |
| 기본 보상 | 티켓이 TRIAGED · IN_PROGRESS · RESOLVED 가 되면 `app.qa.reward.base` (기본 10) |
| 추가 보상 | 받아들인 티켓에 [👍 좋은 신고] 를 켜면 `app.qa.reward.bonus` (기본 10). NEW · WONTFIX · DUPLICATE 에서는 못 켬 (409) |
| 대상 아님 | 베타 테스터 아님 · 질문/이의 신청 · 중복 · 관리자 본인 신고 · QA 체크리스트 티켓 |
| 한 번만 | `business_operations (QA_REWARD, qa:{ticket}:BASE\|BONUS)`. 상태를 오가거나 👍 를 껐다 켜도 다시 안 줌. 준 보상은 회수하지 않음 |
| 알림 | 폰 메일 `TICKET_REPLY` (data.type = QA_REWARD), [내 문의] 에 `🎁 +N코인` |
| 원장 | `coin_transactions.reason_type = QA_REWARD`, reason_id = 티켓 |

금액은 환경 변수 `QA_REWARD_BASE` · `QA_REWARD_BONUS` 로 바꾼다 (0 이면 안 줌).

## 2. GitLab 이슈 미러 (완료 · 토큰을 넣으면 켜짐)

`QaGitLabSync` 가 1분마다 (`QA_GITLAB_SYNC_INTERVAL_MS`):

- 보내기: 받아들인(TRIAGED · IN_PROGRESS) **버그 · 제안**이면 이슈를 만든다 (라벨 `qa` · `bug`/`idea` · 우선순위).
  티켓이 해결 · 안 고침 · 중복이 되면 이슈를 닫고, 다시 열리면 다시 연다. NEW 는 GitLab 에 안 간다 (스팸이 안 쌓이게)
- 받기: 닫힌 `qa` 이슈(수정 MR 의 `Closes #n`) → 열린 티켓을 RESOLVED + 해결 메일 한 번
- 실패: 티켓마다 5번까지 다시, 이유는 `gitlab_error` → QA 보드 상세에 빨간 글씨. GitLab 이 안 되면 그 주기는 바로 멈춤
- 두 번 만들지 않기: 이슈 본문 끝에 `qa-ticket: <id>` 를 숨겨 두고, 만들기 전에 찾아본다. 행은 `FOR UPDATE SKIP LOCKED`
- 본문: 유저 글 · 콘솔 오류는 코드 블록, 한 줄 칸은 `@` 무력화 (`QaMarkdown`, 프론트 `gitlabIssue.js` 와 같은 규칙).
  스크린샷은 올리지 않는다 (다른 사람이 찍혀 있을 수 있음)
- 토큰 · 설정: docs/ops/RUNBOOK.md §5 "QA 파이프라인 GitLab 토큰"

## 3. 매일 01:00 `qatodo.md` (완료)

- 서버 `QaTodoReport` 가 01:00 KST (`QA_TODO_CRON`) 에 만든다. CI 스케줄 파이프라인을 쓰지 않는다
  (main 머지 = EC2 배포라, CI 로 하면 매일 새벽 재배포 위험)
- `qa-todo` 브랜치의 `docs/qa/qatodo.md` 에 `[skip ci]` 로 커밋 (브랜치가 없으면 main 에서 만든다). 이력은 그 브랜치의 git log
- 하루 한 번: `qa_todo_reports(day)` — 서버가 여러 대여도 한 대만 커밋
- 섹션: ① 고칠 버그(우선순위 · 같은 신고 수 순, 이슈 링크 · 장소 · 빌드 · 본문 · 오류 3줄) ② 미분류 ③ 제안 ④ 어제 해결
- 맨 위 경고 + 본문 코드 블록 — 이 파일은 AI 에이전트가 읽는다 (CLAUDE.md "QA TODO")
- 보기: `./scripts/qatodo.sh` (`--log` 는 날짜별), 관리자 콘솔 QA 보드 [📋 qatodo.md] (미리 보기 · 지금 다시 만들기)

## 아침 루틴

1. `./scripts/qatodo.sh` 로 오늘 목록을 본다 (또는 "qatodo 보고 고쳐줘")
2. 위에서부터 고친다. MR 에 `Closes #n`
3. 머지되면 이슈가 닫히고 → 1분 안에 티켓 해결 → 신고자에게 메일
4. 미분류는 QA 보드에서 분류 (받아들이면 테스터 보상)

## 보안 체크리스트

- [x] 보상은 관리자가 받아들인 뒤에만 · 베타 테스터만 · 관리자 본인 신고 제외 · 한 번만
- [x] 신고 한도 시간당 5건, 자동 첨부는 서버가 다시 가림 (S3)
- [x] [GitLab 이슈 내용 복사] 퀵액션 · 멘션 주입 막기 (`gitlabIssue.js`, tests/gitlabIssue.test.js)
- [x] GitLab 토큰 최소 권한(api · Developer, main 보호) · 만료 · 교체 방법 RUNBOOK (§2)
- [x] qatodo.md 프롬프트 인젝션 경고 · 본문 코드 블록 · CLAUDE.md 규칙 (§3)
- [x] 스크린샷에 다른 사람 닉네임 · 채팅이 찍힐 수 있음을 신고 창에 안내, GitLab 에는 안 올림
