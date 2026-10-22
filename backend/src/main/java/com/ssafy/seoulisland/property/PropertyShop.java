package com.ssafy.seoulisland.property;

import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** Owner-operated goods counter. Player lock serializes sales, purchases and property disposal. */
@Service
public class PropertyShop {
    private final JdbcClient db;
    private final BusinessOperations operations;
    public PropertyShop(JdbcClient db, BusinessOperations operations) { this.db=db; this.operations=operations; }
    private UUID owner(UUID account, UUID property, boolean lock) {
        UUID player=db.sql("SELECT id FROM players WHERE account_id=?"+(lock?" FOR UPDATE":""))
            .param(account).query(UUID.class).optional().orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","로그인이 필요해요."));
        boolean allowed=db.sql("""
            SELECT EXISTS(SELECT 1 FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id
              JOIN property_parcels pp ON pp.id=pi.parcel_id WHERE oa.id=? AND oa.owner_player_id=?
              AND oa.lifecycle_status='ACTIVE' AND pi.released_at IS NULL AND pp.property_class='SHOP')
            """).params(property,player).query(Boolean.class).single();
        if(!allowed) throw new ApiProblem(404,"SHOP_NOT_OWNED","운영 중인 내 상점을 찾을 수 없어요.");
        return player;
    }
    @Transactional(readOnly=true)
    public Map<String,Object> stock(UUID account, UUID property) {
        UUID p=owner(account,property,false);
        var items=db.sql("""
            SELECT i.code,i.name,i.base_price,COALESCE(s.quantity-s.reserved_quantity,0) AS quantity
            FROM item_definitions i LEFT JOIN inventory_stacks s ON s.item_definition_id=i.id AND s.player_id=?
            WHERE i.code IN ('PROPERTY_BREAD','PROPERTY_FLOWER','PROPERTY_BOOK') ORDER BY i.base_price
            """).param(p).query((rs,n)->Map.of("code",rs.getString(1),"name",rs.getString(2),
                "buyPrice",rs.getLong(3),"sellPrice",rs.getLong(3)*4/5,"quantity",rs.getInt(4))).list();
        return Map.of("items",items);
    }
    @Transactional
    public BusinessOperations.Result trade(UUID account,UUID property,String code,String side,int count,String key) {
        if(count<1||count>99||!java.util.Set.of("BUY","SELL").contains(side)
            ||!java.util.Set.of("PROPERTY_BREAD","PROPERTY_FLOWER","PROPERTY_BOOK").contains(code))
            throw new ApiProblem(400,"INVALID_TRADE","상품·거래 종류·수량을 확인해 주세요.");
        UUID p=owner(account,property,true);
        return operations.execute(p,"PROPERTY_SHOP_TRADE",key,property+":"+code+":"+side+":"+count,200,op->{
            var item=db.sql("SELECT id,base_price FROM item_definitions WHERE code=?").param(code)
                .query((rs,n)->new Object[]{rs.getObject(1,UUID.class),rs.getLong(2)}).single();
            UUID id=(UUID)item[0]; long unit=(long)item[1];
            long delta=("BUY".equals(side)?-unit:unit*4/5)*count;
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if(balance+delta<0) throw new ApiProblem(422,"INSUFFICIENT_COIN","상품을 매입할 벨이 모자라요.");
            if("BUY".equals(side)) db.sql("""
                INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) VALUES(?,?,?)
                ON CONFLICT(player_id,item_definition_id) DO UPDATE SET quantity=inventory_stacks.quantity+EXCLUDED.quantity,
                row_version=inventory_stacks.row_version+1
                """).params(p,id,count).update();
            else if(db.sql("""
                UPDATE inventory_stacks SET quantity=quantity-?,row_version=row_version+1
                WHERE player_id=? AND item_definition_id=? AND quantity-reserved_quantity>=?
                """).params(count,p,id,count).update()!=1) throw new ApiProblem(409,"INSUFFICIENT_STOCK","판매할 상품이 모자라요.");
            long after=db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(delta,p).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,?,?,?)")
                .params(UUID.randomUUID(),p,delta,after,delta<0?"SHOP_PURCHASE":"MARKET_SELL",id,op).update();
            return Map.of("coinBalance",after,"itemCode",code,"side",side,"count",count,"amount",Math.abs(delta));
        });
    }
}
