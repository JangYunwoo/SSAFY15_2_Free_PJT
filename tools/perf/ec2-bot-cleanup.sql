-- ============================================================
--  EC2 부하 테스트 봇 정리 (1025 TODO 14번, docs/perf/EC2-부하테스트.md)
--  봇은 --bot-prefix ec2 · ec2a · ec2b … 로 만든다 → 아이디 예: ec2r0 · ec2ar12 · ec2bg3 (PC 별 한 글자 접두어까지 잡는다)
--  players 를 참조하는 표가 많아 지우지 않고 계정을 DELETED 로 바꾼다 (로그인 불가 · 목록에서 빠짐)
--  사용: psql 로 운영 DB 에 붙어 BEGIN; 아래 두 줄; 숫자 확인 뒤 COMMIT;
-- ============================================================

-- 1) 몇 명인지 먼저 본다 (팀원 아이디가 'ec2' 로 시작하지 않는지 같이 확인)
SELECT ai.provider_subject AS login_id, a.status, p.nickname, p.created_at
FROM auth_identities ai
JOIN accounts a ON a.id = ai.account_id
LEFT JOIN players p ON p.account_id = a.id
WHERE ai.provider = 'LOCAL' AND ai.provider_subject ~ '^ec2[a-z]?[rgsmb][0-9]+$'
ORDER BY p.created_at;

-- 2) 정리
UPDATE accounts SET status = 'DELETED'
WHERE status <> 'DELETED'
  AND id IN (SELECT account_id FROM auth_identities WHERE provider = 'LOCAL' AND provider_subject ~ '^ec2[a-z]?[rgsmb][0-9]+$');

-- 3) 이벤트 부하 실험(욕설 채팅)이 만든 봇 자동 신고 지우기 (docs/perf/EC2-이벤트부하-실험설계.md)
--    Laya 자동 신고(source = 'LAYA') 중 대상이 봇 계정인 것만
SELECT count(*) FROM player_reports pr
WHERE pr.source = 'LAYA' AND pr.target_player_id IN (
  SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
  WHERE ai.provider = 'LOCAL' AND ai.provider_subject ~ '^ec2[a-z]?[rgsmb][0-9]+$');
DELETE FROM player_reports pr
WHERE pr.source = 'LAYA' AND pr.target_player_id IN (
  SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id = p.account_id
  WHERE ai.provider = 'LOCAL' AND ai.provider_subject ~ '^ec2[a-z]?[rgsmb][0-9]+$');
