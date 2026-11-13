-- move_homes_behind_noryangjin
-- 노량진수산시장 앞(남쪽 골목 둘레)에 놓인 단독주택 4채를 수산시장 뒤 샛강 둑(한강 쪽)으로 옮긴다 (2026-11-13).
--  - 운영 섬 GET /api/v1/home-sites 에서 본 자리 그대로일 때만 옮긴다 (그 사이 주인이 직접 옮겼으면 건드리지 않음)
--  - 새 자리는 shared/home-buildable.json 칸 지도 · 다른 집과의 간격(gap 1.5) · 화면 충돌체(가로등 · 벤치 · 퀘스트 NPC) 를 모두 비킴
--    (homeSites.homeSpotError + placedHomes.placementError 로 확인). 그 자리에 그새 다른 집이 섰으면 그 한 채는 건너뜀 → 배포가 막히지 않음
--  - 방향은 모두 rot 0 (문이 남쪽) · 저장 영역(x0..z1)은 HomeSiteService 와 같게 차지 영역 + gap/2 에서 EPS 만큼 줄임
--  - 이사비는 받지 않음 · 집 안에 있던 사람은 나오면 새 문 앞으로 · 주인에게 알림 메일
--
--  주인       옛 자리          새 자리
--  국밥존스   (-20,   95)  →  (-56,   77)   샛강 둑 · 은행 북쪽
--  다새       (-29,  102)  →  (-63.5, 77)   위 집 서쪽 옆
--  타도왕     (-20,  104)  →  (-62,   69.5) 샛강 둑을 따라 북쪽
--  まひる     (-42,  104)  →  (-66,   62)   샛강이 한강과 만나는 쪽
WITH plan (id, old_x, old_z, x, z) AS (
    VALUES ('7514f16e-5ec6-4cd6-83bf-60646444a530'::uuid, -20.0::float8,  95.0::float8, -56.0::float8, 77.0::float8),
           ('04b48057-b122-412d-a993-6698089da3d8'::uuid, -29.0,         102.0,         -63.5,         77.0),
           ('bff38b8b-0f4a-4f2a-8a96-d6b03d1b7250'::uuid, -20.0,         104.0,         -62.0,         69.5),
           ('28cdd3d8-03da-4937-baab-717c39053c5a'::uuid, -42.0,         104.0,         -66.0,         62.0)
),
-- rot 0 차지 영역: x ± 2.9 · z -2 ~ +3.6 (shared/home-sites.json footprint) + gap/2 0.75
spot AS (
    SELECT id, old_x, old_z, x, z,
           x - 3.65 AS x0, z - 2.75 AS z0, x + 3.65 AS x1, z + 4.35 AS z1
      FROM plan
),
moved AS (
    UPDATE home_placements hp
       SET x = s.x, z = s.z, rot = 0,
           x0 = s.x0 + 1e-6, z0 = s.z0 + 1e-6, x1 = s.x1 - 1e-6, z1 = s.z1 - 1e-6,
           revision = hp.revision + 1, updated_at = now()
      FROM spot s
     WHERE hp.property_asset_id = s.id
       AND hp.x = s.old_x AND hp.z = s.old_z AND hp.rot = 0
       AND NOT EXISTS (
           SELECT 1 FROM home_placements o
            WHERE o.property_asset_id NOT IN (SELECT id FROM plan)
              AND o.x0 < s.x1 AND s.x0 < o.x1 AND o.z0 < s.z1 AND s.z0 < o.z1)
    RETURNING hp.property_asset_id, hp.x, hp.z
),
-- 옮긴 집 안에 있는 사람(주인 · 손님)은 나오면 새 문 앞으로 (HomeSiteService.place 와 같음 · 문 retZ 3.4)
presence AS (
    UPDATE player_space_presence psp
       SET return_position = jsonb_build_object('x', m.x, 'z', m.z + 3.4, 'ry', 0.0)
      FROM moved m
      JOIN space_instances si ON si.property_asset_id = m.property_asset_id
     WHERE psp.space_id = si.id
    RETURNING psp.space_id
)
INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key)
SELECT oa.owner_player_id, 'ADMIN_NOTICE', '집을 샛강 둑으로 옮겼어요',
       '노량진수산시장 앞을 비우느라 집을 수산시장 뒤 샛강 둑(한강 쪽)으로 옮겨 드렸어요. 집 · 가구 · 색은 그대로이고 이사비는 받지 않았어요.',
       jsonb_build_object('type', 'HOME_SITE_MOVED', 'propertyId', m.property_asset_id::text, 'x', m.x, 'z', m.z),
       'home-move-noryangjin:' || m.property_asset_id
  FROM moved m
  JOIN owned_assets oa ON oa.id = m.property_asset_id
ON CONFLICT (player_id, dedupe_key) DO NOTHING;
