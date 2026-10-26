-- qa_gitlab_sync
-- 받아들인 QA 티켓 → GitLab 이슈 미러 · 매일 01:00 qatodo.md (docs/designs/qa-pipeline.md §2 · §3)

-- 이슈 번호(프로젝트 안 iid). 마지막으로 GitLab 에 반영한 열림/닫힘, 실패 횟수 · 마지막 오류 (5번 실패하면 멈춤)
ALTER TABLE feedback_tickets ADD COLUMN gitlab_issue_iid INT;
ALTER TABLE feedback_tickets ADD COLUMN gitlab_closed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE feedback_tickets ADD COLUMN gitlab_attempts SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE feedback_tickets ADD COLUMN gitlab_error VARCHAR(300);
CREATE UNIQUE INDEX uq_feedback_gitlab_issue ON feedback_tickets (gitlab_issue_iid) WHERE gitlab_issue_iid IS NOT NULL;

-- 하루 한 번 만든 qatodo.md (서버가 여러 대여도 하루 한 번만 커밋하게 day 가 키)
CREATE TABLE qa_todo_reports (
    day        DATE        PRIMARY KEY,
    markdown   TEXT        NOT NULL,
    committed  BOOLEAN     NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
