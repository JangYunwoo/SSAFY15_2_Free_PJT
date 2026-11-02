-- lottery_daily_first_bank_claim
-- 동글스울 은행 로또 규칙 바꿈 (LotteryRules · LotteryService)
--  - 표를 산 사람이 있으면 매일 1등이 꼭 나온다: 당첨 번호 = 그 회차에 팔린 표 중 seed 로 고른 한 장의 번호
--  - 1등은 표마다 4,000냥 (판매금과 상관없이 은행이 낸다) · 2·3등은 그대로 판매금을 나눈다 · 이월 없음
--  - 당첨금은 추첨 때 바로 들어가지 않고 은행에 와서 받는다 (claimed_at)
--  - 추첨 시각은 매일 21:00 → 17:00 (서울)

-- 고른 표가 몇 번째였는지 (팔린 표를 created_at, id 순으로 0부터) · 아무도 안 산 회차는 NULL
ALTER TABLE lottery_rounds ADD COLUMN picked_ticket_index INTEGER;
ALTER TABLE lottery_rounds ADD CONSTRAINT ck_lottery_round_picked CHECK (picked_ticket_index IS NULL OR picked_ticket_index >= 0);

-- 은행에서 당첨금을 받은 시각. 당첨된 표만 채울 수 있다
ALTER TABLE lottery_tickets ADD COLUMN claimed_at TIMESTAMPTZ;
ALTER TABLE lottery_tickets ADD CONSTRAINT ck_lottery_ticket_claim CHECK (claimed_at IS NULL OR prize > 0);

-- 예전 규칙으로 추첨한 당첨금은 이미 지갑에 들어갔으므로 받은 것으로 둔다
UPDATE lottery_tickets t
SET claimed_at = r.drawn_at
FROM lottery_rounds r
WHERE t.round_id = r.id AND r.status = 'DRAWN' AND t.prize > 0;

-- 아직 안 받은 당첨금 찾기 (접속 알림 · 은행 창구)
CREATE INDEX ix_lottery_tickets_unclaimed ON lottery_tickets (player_id) WHERE prize > 0 AND claimed_at IS NULL;

-- 지금 파는 회차가 밤 9시 추첨이면 같은 날 오후 5시로 당긴다 (아직 오후 5시 전일 때만)
UPDATE lottery_rounds
SET draw_at = draw_at - interval '4 hours'
WHERE status = 'OPEN'
  AND (draw_at AT TIME ZONE 'Asia/Seoul')::time = time '21:00'
  AND draw_at - interval '4 hours' > now();
