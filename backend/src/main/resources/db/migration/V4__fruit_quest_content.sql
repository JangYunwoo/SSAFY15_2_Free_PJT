INSERT INTO content_versions(id, version, status)
VALUES ('00000000-0000-0000-0000-000000000001','mvp2-v1','PUBLISHED');
INSERT INTO item_definitions(id, code, name, item_type, base_price, stackable, tradable)
VALUES ('00000000-0000-0000-0000-000000000002','FRUIT','과일','RESOURCE',0,true,false);
INSERT INTO npc_definitions VALUES (
 '00000000-0000-0000-0000-000000000003','FRUIT_GUIDE','과일 안내원','{"x":0,"y":0,"z":0}',
 '00000000-0000-0000-0000-000000000001'
);
INSERT INTO quest_definitions VALUES (
 '00000000-0000-0000-0000-000000000004','FRUIT_DELIVERY_001','과일 10개 가져오기',
 '00000000-0000-0000-0000-000000000003','UNLIMITED',
 '{"type":"COLLECT_AND_DELIVER","itemCode":"FRUIT","targetCount":10,"consumeOnClaim":true}',100,
 '00000000-0000-0000-0000-000000000001','ACTIVE'
);
INSERT INTO collectible_spawns(id,spawn_code,item_definition_id,position,respawn_seconds,active)
SELECT ('10000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid, 'FRUIT_' || lpad(i::text,2,'0'),
 '00000000-0000-0000-0000-000000000002',jsonb_build_object('x',i*2,'y',0,'z',4),300,true
FROM generate_series(1,10) AS i;
