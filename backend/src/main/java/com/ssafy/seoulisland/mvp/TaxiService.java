package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회원 택시 요금. 목적지와 요금은 섬 지도를 가진 프론트가 정하고, 서버는 범위·잔액만 확인해 원장에 남긴다.
 * 잠금 순서는 QuestService 와 같이 players 행을 먼저 잡는다.
 */
@Service
public class TaxiService {
    /** 프론트 CAB_MIN_FARE 와 같다. */
    public static final long MIN_FARE = 5;
    /** 섬 끝에서 끝까지 가도 이 안쪽이다. 조작된 큰 금액을 막는 상한. */
    public static final long MAX_FARE = 1000;

    private final JdbcClient db;
    private final BusinessOperations operations;

    public TaxiService(JdbcClient db, BusinessOperations operations) { this.db=db; this.operations=operations; }

    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,long fare,String key) {
        if (fare<MIN_FARE || fare>MAX_FARE)
            throw new ApiProblem(400,"INVALID_FARE","택시 요금은 "+MIN_FARE+"~"+MAX_FARE+"벨입니다.");
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
        return operations.execute(p,"TAXI_RIDE",key,"taxi:"+fare+":"+destination,201,op -> {
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance<fare)
                throw new ApiProblem(422,"INSUFFICIENT_COIN","택시비가 모자랍니다.",Map.of("fare",fare,"coinBalance",balance));
            long after=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(fare,p).query(Long.class).single();
            // 가리킬 자산이 없으니 사유 대상은 이 작업 자체 (벨 내역 조회는 reason_id 가 비어 있으면 안 됨)
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'TAXI_FARE',?,?)")
                .params(UUID.randomUUID(),p,-fare,after,op,op).update();
            return Map.of("operationId",op,"destination",destination,"fare",fare,"coinBalance",after);
        });
    }
}
