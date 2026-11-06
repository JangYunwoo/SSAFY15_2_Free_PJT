-- npc_letters
-- 새 퀘스트: 주민이 보내는 짧은 편지 (폰 메일 kind NPC_LETTER · dedupe_key 'letter:<code>')
--  한 사람에게 편지마다 한 번 · 편지가 온 뒤의 증거(물고기 · 면허 합격 · 새로 그린 차 …)로 done_at 을 채운다
--  reward_coins: 실제로 준 냥 (NULL = 아직 안 줌 · 0 = 줄 것 없음, 예: 이미 면허가 있어 조용히 넘긴 편지)
--  done_at 을 NULL → now() 로 바꾼 한 번만 보상하므로 두 번 받지 않는다
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY', 'STORY_REWARD', 'FLOWER_GIFT', 'BEST_FRIEND', 'GUESTBOOK', 'LOAN_REMINDER', 'NPC_LETTER'));

CREATE TABLE npc_letters (
    player_id UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    code      VARCHAR(40) NOT NULL,
    sent_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at   TIMESTAMPTZ,
    reward_coins INT,
    PRIMARY KEY (player_id, code)
);
CREATE INDEX idx_npc_letters_open ON npc_letters (player_id) WHERE done_at IS NULL;
