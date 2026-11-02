-- flower_daily_limit_best_friend_seven
-- 꽃 주기: 친구 한 명에게 하루 한 번 (SocialService.giveFlower 가 보낸 사람 · 받는 사람 · 오늘 0시 이후로 찾음)
CREATE INDEX idx_flower_gifts_sender ON flower_gifts (sender_id, recipient_id, created_at DESC);

-- 베스트프렌드 기준 10점 → 7점 (shared/marketBooths.json bestFriendPoints)
--  이미 7점 이상 모은 친구 사이는 바로 베스트프렌드로 (축하 메일은 보내지 않음)
UPDATE friendships SET best_friend_at = now()
WHERE status = 'ACCEPTED' AND best_friend_at IS NULL AND bond_points >= 7;
