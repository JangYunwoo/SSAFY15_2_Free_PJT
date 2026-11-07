-- agent_indoor_activity_spots
-- 터미널 3: 실내 자리 (카지노 슬롯 · 카지노 로비 · 가구점 계산대 · 진열대). 같은 자리는 한 명만 (world_spot_reservations PK).
-- 좌표는 브라우저 방 좌표와 같다: 카지노 frontend/src/game/casinoInterior.js CASINO_MACHINES (useX −15.6),
-- 가구점 agents/shopping.mjs SHOPS.furniture (interior.js 진열 자리를 피한 통로).
INSERT INTO activity_spots(id, place, activity, x, z, face_x, face_z, min_distance) VALUES
('casino_slot_1','shop:casino','casino_slot',-15.60,-6.58,-17.20,-6.58,0.8),
('casino_slot_2','shop:casino','casino_slot',-15.60,-8.50,-17.20,-8.50,0.8),
('casino_slot_3','shop:casino','casino_slot',-15.60,-10.42,-17.20,-10.42,0.8),
('casino_idle_1','shop:casino','casino_idle',-3.00,12.00,0.00,0.00,1.2),
('casino_idle_2','shop:casino','casino_idle',3.00,12.00,0.00,0.00,1.2),
('casino_idle_3','shop:casino','casino_idle',0.00,9.00,0.00,0.00,1.2),
('casino_idle_4','shop:casino','casino_idle',-3.00,3.00,-15.60,-8.50,1.2),
('furniture_counter_1','shop:furniture','shop_counter',0.00,-1.15,0.00,-3.00,0.8),
('furniture_browse_1','shop:furniture','shop_browse',-2.30,-1.20,-4.60,-1.20,0.8),
('furniture_browse_2','shop:furniture','shop_browse',-2.30,0.60,-4.60,0.60,0.8),
('furniture_browse_3','shop:furniture','shop_browse',2.30,-1.20,4.60,-1.20,0.8),
('furniture_browse_4','shop:furniture','shop_browse',2.30,0.60,4.60,0.60,0.8),
('furniture_browse_5','shop:furniture','shop_browse',-0.60,0.30,-0.60,-1.50,0.8),
('furniture_browse_6','shop:furniture','shop_browse',0.60,0.30,0.60,-1.50,0.8)
ON CONFLICT (id) DO NOTHING;
