-- cityhall_starter_fund_mail_text
-- 생활 정착 지원금은 이제 메일함 [받기] 가 아니라 서울시청 민원실에서 받는다 (MailService.CITY_HALL_KEYS).
-- 이미 보냈지만 아직 받지 않은 지원금 메일의 본문을 새 안내로 바꾼다 (받은 메일은 그대로 둔다).
UPDATE player_mail
   SET body = '김싸피가 신청해 둔 생활 정착 지원금이에요. 광화문광장 옆 서울시청 민원실에 가서 520냥을 받아 가세요. '
           || '받은 돈으로 부동산에서 농장 땅(텃밭)을 사고, 농장 상점에서 씨앗을 사서 첫 농사를 지어 보세요.'
 WHERE dedupe_key = 'story:FARM_STARTER_FUND'
   AND claimed_at IS NULL;
