-- 사용자에게 노출하는 탈것 등급을 기본/고급/F1 보상의 세 단계로 정리한다.
-- RARE 행은 과거 기록의 FK 호환을 위해 남기되, 연결된 모델은 모두 고급으로 흡수한다.
UPDATE vehicle_models target
   SET grade_code = 'PREMIUM',
       tuning_config = premium.tuning_config
  FROM vehicle_models premium
 WHERE target.grade_code IN ('RARE', 'ELITE')
   AND target.model_code <> 'racing-f1'
   AND premium.model_code = lower(target.body_class) || '-premium';

UPDATE vehicle_grades
   SET display_name = CASE code
       WHEN 'COMMON' THEN '기본'
       WHEN 'PREMIUM' THEN '고급'
       WHEN 'ELITE' THEN 'F1 보상'
       ELSE display_name
   END,
       sort_order = CASE code
       WHEN 'COMMON' THEN 1
       WHEN 'PREMIUM' THEN 2
       WHEN 'ELITE' THEN 3
       ELSE sort_order
   END
 WHERE code IN ('COMMON', 'PREMIUM', 'ELITE');

-- 최종 등급은 레이싱 완주 보상 차량 하나뿐이며 상점/그리기 모델로 노출하지 않는다.
UPDATE vehicle_models
   SET grade_code = 'ELITE', status = 'HIDDEN', display_name = '레이싱 완주 F1'
 WHERE model_code = 'racing-f1';

-- 과거 버전에서 F1 보상 차량에 적용했을 수 있는 꾸미기는 더 이상 활성화하지 않는다.
UPDATE vehicle_instances
   SET active_customization_id = NULL
 WHERE model_code = 'racing-f1';
