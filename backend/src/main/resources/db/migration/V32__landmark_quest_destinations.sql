-- checkpoint ID와 기존 방문 기록은 유지하고 목표만 건물 출입구로 옮긴다.
ALTER TABLE quest_checkpoints ADD COLUMN landmark_id VARCHAR(60);
UPDATE quest_checkpoints c
SET landmark_id=t.landmark_id,
    position=jsonb_build_object('x',t.x,'y',0,'z',t.z),
    label=replace(c.label,' 안내판','') || ' 입구'
FROM (VALUES
 ('GYEONGBOK','gyeongbok',0.5,-7.0),
 ('GWANGHWAMUN','gwanghwamun',0.5,-0.5),
 ('SUNGNYEMUN','sungnyemun',-2.5,8.0),
 ('HEUNGINJIMUN','heunginjimun',21.0,-3.5),
 ('DDP','ddp',20.5,1.7),
 ('MYEONGDONG','myeongdong',8.0,4.9),
 ('NAMSAN','namsan',1.5,12.0),
 ('ITAEWON','itaewon',11.5,19.0),
 ('BUGAK_NIGHT','bugak',11.0,-12.4),
 ('ASSEMBLY','assembly',-36.0,25.1),
 ('B63','b63',-25.5,29.5),
 ('NORYANGJIN','noryangjin',-19.0,40.5),
 ('GANGNAM','gangnamstn',31.0,50.8),
 ('BONGEUNSA','bongeunsa',50.0,35.3),
 ('COEX','coex',50.0,36.4),
 ('LOTTE','lotte',74.5,39.9)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;
UPDATE quest_definitions SET
 description=replace(description,'안내판','건물 입구'),
 dialog=replace(dialog::text,'안내판','건물 입구')::jsonb
WHERE objective_config->>'type'='VISIT';
