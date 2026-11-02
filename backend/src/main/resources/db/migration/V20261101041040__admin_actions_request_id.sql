-- admin_actions_request_id
-- 9번 2-b 감사 로그 일관성: 관리자 행동마다 요청 ID 를 남긴다 (응답 헤더 X-Request-Id · 서버 로그와 같은 값).
-- append-only 트리거는 UPDATE/DELETE 만 막으므로 칸 추가는 된다. 옛 행 · 요청 밖(스케줄러) 기록은 NULL.
ALTER TABLE admin_actions ADD COLUMN request_id VARCHAR(64);
CREATE INDEX idx_admin_actions_request ON admin_actions (request_id) WHERE request_id IS NOT NULL;

-- 읽기 전용 SQL 창(admin_ro)에서도 보이게 뷰 끝에 request_id 를 더한다 (칸은 끝에만 더할 수 있다).
-- request_ip 는 넣지 않는다: V20261024195426 이 "관리자 IP" 를 개인정보로 보고 뺀 칸이다 (SqlConsoleApiTest 가 지킴).
CREATE OR REPLACE VIEW admin_ro.admin_actions AS
    SELECT id, admin_player_id, action, target_type, target_id, reason, payload, business_operation_id, created_at,
           request_id
      FROM public.admin_actions;
