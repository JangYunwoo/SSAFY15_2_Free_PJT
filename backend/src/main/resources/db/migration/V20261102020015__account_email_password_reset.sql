-- 회원가입 이메일 · 비밀번호 찾기.
-- email 은 소문자로 다듬어 저장한다 (그래서 lower() 색인 없이 그냥 UNIQUE). 이전 계정은 NULL 이라 비밀번호 찾기를 못 쓴다.
-- 재설정 토큰은 원문 대신 SHA-256 16진수만 둔다. 계정마다 하나, 새로 요청하면 덮어쓴다.
ALTER TABLE accounts ADD COLUMN email VARCHAR(254);
ALTER TABLE accounts ADD CONSTRAINT uq_account_email UNIQUE (email);
ALTER TABLE accounts ADD COLUMN password_reset_hash CHAR(64);
ALTER TABLE accounts ADD COLUMN password_reset_expires_at TIMESTAMPTZ;
CREATE UNIQUE INDEX uq_account_password_reset_hash ON accounts (password_reset_hash);
