package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 남산 숲속 카페 주문: 메뉴 값은 서버가 정하고 냥만 깎는다. 커피는 사서 바로 마시므로 가방에 넣지 않는다
 * (각성 효과 · 걷기 2배 60초는 프론트가 보여 줌). 잠금 순서는 TaxiService 와 같이 players 행을 먼저 잡는다.
 */
@Service
public class CafeService {
    /** 메뉴 → 값 (냥). 프론트 namsanCafe.js CAFE_MENU 와 같다. */
    public static final Map<String, Long> MENU = Map.of("americano", 45L);

    private final JdbcClient db;
    private final BusinessOperations operations;

    public CafeService(JdbcClient db, BusinessOperations operations) { this.db=db; this.operations=operations; }

    @Transactional
    public BusinessOperations.Result order(UUID account,String menu,String key) {
        Long price=MENU.get(menu);
        if (price==null) throw new ApiProblem(400,"UNKNOWN_MENU","없는 메뉴예요.");
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
        return operations.execute(p,"CAFE_ORDER",key,"cafe:"+menu,201,op -> {
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance<price)
                throw new ApiProblem(422,"INSUFFICIENT_COIN","커피값이 모자랍니다.",Map.of("price",price,"coinBalance",balance));
            long after=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(price,p).query(Long.class).single();
            // 가리킬 자산이 없으니 사유 대상은 이 작업 자체 (택시비와 같음)
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'CAFE_PURCHASE',?,?)")
                .params(UUID.randomUUID(),p,-price,after,op,op).update();
            return Map.of("operationId",op,"menu",menu,"price",price,"coinBalance",after);
        });
    }
}
