package com.ssafy.seoulisland.support;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Minimal valid debt row; payments still use the real loan API. */
public final class LoanFixtures {
    private LoanFixtures() {}
    public static UUID active(JdbcClient db,UUID player,long principal,long interest) {
        UUID asset=UUID.randomUUID(),op=UUID.randomUUID(),loan=UUID.randomUUID();
        db.sql("INSERT INTO owned_assets(id,asset_type,owner_player_id,lifecycle_status) VALUES(?,'PROPERTY',?,'ACTIVE')").params(asset,player).update();
        UUID parcel=UUID.randomUUID();
        db.sql("INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price) VALUES(?,?,'대출 테스트 집','테스트','STUDIO','SMALL_GARAGE',1000)")
                .params(parcel,"loan-"+parcel.toString().replace("-","")).update();
        db.sql("INSERT INTO property_instances(owned_asset_id,parcel_id,property_type,purchase_price) VALUES(?,?,'STUDIO',1000)")
                .params(asset,parcel).update();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES(?,?,'LOAN_CASH',?,repeat('0',64),'COMMITTED')")
                .params(op,player,op.toString()).update();
        db.sql("""
                INSERT INTO loans(id,player_id,kind,collateral_asset_id,principal,principal_left,interest_left,
                  daily_rate_bps,accrued_until,due_at,foreclose_at,business_operation_id)
                VALUES(?,?,'CASH',?,?,?, ?,0,now(),now()+interval '14 days',now()+interval '21 days',?)
                """).params(loan,player,asset,Math.max(principal,1),principal,interest,op).update();
        return loan;
    }
}
