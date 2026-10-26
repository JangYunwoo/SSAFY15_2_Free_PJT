-- property_no_holding_income
-- 부동산은 사고팔기만 한다: 가지고만 있어도 쌓이던 분당 순수익(income − maintenance)을 없앤다.
-- (기획 결정 2026-10-26: 집을 매매로 샀는데 수익이 나는 건 어색함 · 월세 같은 임대 기능은 만들지 않음)
--
-- 1) 지금까지 쌓인 수익은 버리지 않고 주인에게 준다 — V51(상점 정리)과 같은 식:
--    ACTIVE 자산만 · 완전한 분 · offline_cap_minutes 까지 · PROPERTY_INCOME / INCOME_CREDIT 원장.
--    커서(income_calculated_at)는 지금으로 옮겨 다시 셈하지 않게 한다.
-- 2) 모든 등급 · 필지의 수익 · 유지비를 0 으로. 계산 코드(PropertyIncome)는 그대로 두므로 받을 수익은 늘 0,
--    "수익이 가득 찼어요" 메일(PropertyIncomeMail)도 income > maintenance 조건이라 더는 가지 않는다.
DO $$
DECLARE
    held RECORD;
    after_balance BIGINT;
    income BIGINT;
BEGIN
    FOR held IN
        SELECT oa.id, oa.owner_player_id, pi.income_calculated_at,
            COALESCE(pp.income_per_minute, c.income_per_minute) AS gross,
            COALESCE(pp.maintenance_per_minute, c.maintenance_per_minute) AS maintenance, c.offline_cap_minutes
        FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id = oa.id
        JOIN property_parcels pp ON pp.id = pi.parcel_id
        JOIN property_class_configs c ON c.property_class = pp.property_class
        WHERE pi.released_at IS NULL AND oa.asset_type = 'PROPERTY' AND oa.lifecycle_status = 'ACTIVE'
        ORDER BY oa.owner_player_id, oa.id FOR UPDATE OF oa, pi
    LOOP
        income := LEAST(FLOOR(GREATEST(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - held.income_calculated_at)), 0) / 60), held.offline_cap_minutes)::BIGINT
            * GREATEST(held.gross - held.maintenance, 0);
        IF income > 0 THEN
            UPDATE players SET coin_balance = coin_balance + income, row_version = row_version + 1, updated_at = now()
                WHERE id = held.owner_player_id RETURNING coin_balance INTO after_balance;
            INSERT INTO coin_transactions(player_id, amount, balance_after, reason_type, reason_id, leg_type)
                VALUES (held.owner_player_id, income, after_balance, 'PROPERTY_INCOME', held.id, 'INCOME_CREDIT');
        END IF;
    END LOOP;
    UPDATE property_instances SET income_calculated_at = CURRENT_TIMESTAMP WHERE released_at IS NULL;
END $$;

UPDATE property_class_configs SET income_per_minute = 0, maintenance_per_minute = 0;
UPDATE property_parcels SET income_per_minute = 0, maintenance_per_minute = 0;

-- 3) 매물 소개 문구 안의 수익 숫자도 뺀다 (화면은 description 을 그대로 보여 줌)
UPDATE property_parcels SET description = replace(description, ' 나만의 가구로 꾸미며 분당 주거 수익을 모아 보세요.', ' 나만의 가구로 꾸며 보세요.') WHERE description LIKE '%주거 수익%';
UPDATE property_parcels SET description = replace(description, '경작지를 직접 소유하고 분당 4벨의 순수익을 모을 수 있어요.', '경작지를 직접 소유할 수 있어요.') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, '특징이며 분당 순수익은 8벨이에요.', '특징이에요.') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, '보관대가 있고 분당 순수익은 14벨이에요.', '보관대가 있어요.') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, ' 둥근 나무 수관이 늘어선 경작지에서 분당 22벨의 순수익을 모아 보세요.', ' 둥근 나무 수관이 늘어선 경작지예요.') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, ' 분당 순수익은 17벨이에요.', '') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, ' 분당 순수익은 24벨이에요.', '') WHERE description LIKE '%순수익%';
UPDATE property_parcels SET description = replace(description, '넓힐 수 있고, 섬 운영 순수익은 분당 48벨이에요.', '넓힐 수 있어요.') WHERE description LIKE '%순수익%';
