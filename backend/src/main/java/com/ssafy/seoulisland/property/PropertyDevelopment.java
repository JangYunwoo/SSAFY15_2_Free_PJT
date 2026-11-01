package com.ssafy.seoulisland.property;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

@Service
public class PropertyDevelopment {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final PropertyClock clock;
    public PropertyDevelopment(JdbcClient db, BusinessOperations operations, PropertyClock clock) {
        this.db=db; this.operations=operations; this.clock=clock;
    }

    @Transactional(readOnly=true)
    public List<Map<String,Object>> templates() {
        return db.sql("""
            SELECT t.*, c.display_name,c.income_per_minute,c.maintenance_per_minute
            FROM property_building_templates t JOIN property_class_configs c ON c.property_class=t.property_class
            WHERE t.property_class<>'SHOP' ORDER BY t.build_cost,t.code
            """).query((rs,i) -> Map.<String,Object>of("code",rs.getString("code"),"name",rs.getString("name"),
                "propertyClass",rs.getString("property_class"),"exteriorStyle",rs.getString("exterior_style"),
                "buildCost",rs.getLong("build_cost"),
                "netIncomePerMinute",PropertyIncome.net(rs.getLong("income_per_minute"),rs.getLong("maintenance_per_minute")))).list();
    }

    @Transactional
    public BusinessOperations.Result build(UUID account, UUID property, String template, String key) {
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","로그인이 필요해요."));
        return operations.execute(p,"PROPERTY_BUILD",key,"build:"+property+":"+template,200,op -> {
            UUID parcel=db.sql("""
                SELECT pp.id FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id
                JOIN property_parcels pp ON pp.id=pi.parcel_id
                WHERE oa.id=? AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND pi.released_at IS NULL
                FOR UPDATE OF oa,pi,pp
                """).params(property,p).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(404,"PROPERTY_NOT_FOUND","내 부동산을 찾을 수 없어요."));
            if (!db.sql("SELECT development_stage='LAND' AND property_class='LAND' FROM property_parcels WHERE id=?").param(parcel).query(Boolean.class).single())
                throw new ApiProblem(409,"ALREADY_BUILT","건축용 빈 토지에서만 건물을 지을 수 있어요.");
            // 담보 가치를 대출 중에 바꾸지 않는다.
            if (db.sql("SELECT EXISTS(SELECT 1 FROM loans WHERE collateral_asset_id=? AND status='ACTIVE')").param(property).query(Boolean.class).single())
                throw new ApiProblem(409,"PROPERTY_COLLATERALIZED","담보 대출을 먼저 갚고 건축해 주세요.");
            var t=db.sql("SELECT * FROM property_building_templates WHERE code=? AND property_class<>'SHOP'").param(template).query((rs,i) ->
                new Object[]{rs.getLong("build_cost"),rs.getString("property_class"),rs.getString("exterior_style"),rs.getString("furniture_allowance"),rs.getString("name")})
                .optional().orElseThrow(() -> new ApiProblem(404,"TEMPLATE_NOT_FOUND","없는 건축 설계예요."));
            long cost=(long)t[0];
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance<cost) throw new ApiProblem(422,"INSUFFICIENT_COIN","건축에 필요한 냥이 모자라요.",Map.of("price",cost,"coinBalance",balance));
            long after=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(cost,p).query(Long.class).single();
            db.sql("""
                UPDATE property_parcels SET development_stage='BUILT',property_class=?,exterior_style=?,
                    base_price=base_price+?,furniture_allowance=CAST(? AS jsonb),
                    name=left(regexp_replace(name,' 빈 토지$','') || ' ' || ?,60) WHERE id=?
                """).params(t[1],t[2],cost,t[3],t[4],parcel).update();
            // 토지 보유 기간에 대한 소급 수익은 없다. 건축비는 산 값(purchase_price)에도 더한다 —
            // 판매 견적 기준(SellBasis.MIN_PURCHASE) · 담보 한도가 낸 돈 전체를 보게 (단독주택 넓히기와 같은 규칙)
            db.sql("UPDATE property_instances SET income_calculated_at=?, purchase_price=purchase_price+? WHERE owned_asset_id=?")
                .params(Timestamp.from(clock.now()),cost,property).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'PROPERTY_BUILD',?,?)")
                .params(UUID.randomUUID(),p,-cost,after,property,op).update();
            return Map.of("propertyId",property,"templateCode",template,"buildingName",t[4],"buildCost",cost,"coinBalance",after);
        });
    }
}
