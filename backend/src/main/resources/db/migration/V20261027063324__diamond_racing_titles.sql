-- diamond_racing_titles
-- Give one stable pseudo-random permanent title to players who earned Diamond
-- before permanent racing titles existed. Re-running remains harmless.
WITH eligible AS (
    SELECT DISTINCT r.player_id,
           1 + (get_byte(decode(md5(r.player_id::text), 'hex'), 0) % 4) AS title_no
      FROM racing_rewards r
     WHERE r.code = 'promo:diamond'
       AND NOT EXISTS (
           SELECT 1
             FROM racing_rewards title
            WHERE title.player_id = r.player_id
              AND title.code LIKE 'promo:diamond:title:%'
       )
), titles(title_no, code, label) AS (
    VALUES (1, 'the-pilot', 'The Pilot'),
           (2, 'fast-and-furious', 'Fast & Furious'),
           (3, 'the-fastest', 'The Fastest'),
           (4, 'pole-position', 'Pole Position')
)
INSERT INTO racing_rewards(player_id, code, kind, label, coins, granted_at)
SELECT e.player_id, 'promo:diamond:title:' || t.code, 'title', t.label, 0, now()
  FROM eligible e
  JOIN titles t USING (title_no)
ON CONFLICT DO NOTHING;

CREATE UNIQUE INDEX racing_rewards_one_diamond_title_idx
    ON racing_rewards(player_id)
    WHERE code LIKE 'promo:diamond:title:%';
