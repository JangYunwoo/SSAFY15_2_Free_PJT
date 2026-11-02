-- MigrationUpgradeTest (10번 D-3): main 의 스키마(= 지금 운영)에 넣는 대표 행. 이 위에 브랜치의 새 마이그레이션을 적용한다.
-- 새 마이그레이션이 기존 행 때문에 실패하는지(NOT NULL · 유니크 · FK), 기존 행을 지우는지 본다.
-- main 의 스키마에 맞춰 쓴다: 컬럼을 없애는 contract 마이그레이션이 main 에 머지되면 여기도 같이 고친다.
INSERT INTO accounts(id) VALUES
  ('5d000000-0000-0000-0000-000000000001'),
  ('5d000000-0000-0000-0000-000000000002');
INSERT INTO players(id, account_id, nickname, coin_balance) VALUES
  ('5d000000-0000-0000-0000-000000000011', '5d000000-0000-0000-0000-000000000001', 'upgrade-seed-a', 1500),
  ('5d000000-0000-0000-0000-000000000012', '5d000000-0000-0000-0000-000000000002', 'upgrade-seed-b', 0);
INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES
  ('5d000000-0000-0000-0000-000000000021', '5d000000-0000-0000-0000-000000000011', 'QUEST_CLAIM', 'upgrade-seed-claim', repeat('a', 64), 'COMMITTED');
INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id) VALUES
  ('5d000000-0000-0000-0000-000000000031', '5d000000-0000-0000-0000-000000000011', 1500, 1500, 'QUEST_REWARD',
   '5d000000-0000-0000-0000-000000000032', '5d000000-0000-0000-0000-000000000021');
