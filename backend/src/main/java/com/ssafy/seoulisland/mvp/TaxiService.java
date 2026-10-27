package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.story.PlaceDiscoveryService;

/**
 * 일반 목적지: 목적지 목록은 프론트가 3D 섬(랜드마크 · 미니게임 입구 · 역 · 선착장)을 지으며 만들어서, 서버는 목적지 좌표를 받는다.
 * 요금은 서버가 섬 WebSocket 으로 받아 둔 지금 위치 → 목적지 거리로 프론트와 같은 식으로 다시 계산하고, 그보다 적게 내면 거절한다.
 * 내 부동산 목적지는 서버 소유권 확인 후 무료다. 잠금 순서는 QuestService 와 같이 players 행을 먼저 잡는다.
 */
@Service
public class TaxiService {
    /** 프론트 CAB_MIN_FARE 와 같다. */
    public static final long MIN_FARE = 5;
    /** 섬 끝에서 끝까지 가도 이 안쪽이다. 조작된 큰 금액을 막는 상한. */
    public static final long MAX_FARE = 1000;
    /** 프론트 WALK_SPEED (4.2 × WORLD_SCALE 1.5): 걸어서 1초 거리마다 1벨. */
    public static final double WALK_SPEED = 4.2 * 1.5;
    /** 택시 앱을 연 자리와 서버가 받은 마지막 위치의 차이 허용치 (월드 단위, 1벨이 안 됨) */
    static final double POSITION_SLACK = 4.0;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final IslandPositions positions;
    private final PlaceDiscoveryService discoveries;

    public TaxiService(JdbcClient db, BusinessOperations operations, IslandPositions positions,
            PlaceDiscoveryService discoveries) {
        this.db=db; this.operations=operations; this.positions=positions; this.discoveries=discoveries;
    }

    /** 프론트 engine.js cabFare 와 같은 식: max(최소 요금, ⌈거리 / 걷는 속도⌉) */
    public static long fare(double distance) { return Math.max(MIN_FARE, (long)Math.ceil(distance / WALK_SPEED)); }

    /** 목적지 좌표 없는 예전 호출 모양. 일반 목적지는 좌표가 있어야 해서 INVALID_DESTINATION 으로 거절된다. */
    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,long fare,String key) {
        return ride(account,destination,fare,key,null);
    }

    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,long fare,String key,UUID parcelId) {
        return ride(account,destination,fare,key,parcelId,null,null);
    }

    /** x,z: 일반 목적지의 내릴 자리 (섬 지도 좌표). 내 부동산 목적지는 쓰지 않는다. */
    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,long fare,String key,UUID parcelId,Double x,Double z) {
        return ride(account,destination,fare,key,parcelId,x,z,null);
    }

    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,long fare,String key,UUID parcelId,Double x,Double z,String placeCode) {
        if (parcelId==null ? fare<MIN_FARE || fare>MAX_FARE : fare!=0)
            throw new ApiProblem(400,"INVALID_FARE","택시 요금은 "+MIN_FARE+"~"+MAX_FARE+"벨입니다.");
        if (parcelId==null && (x==null || z==null || !Double.isFinite(x) || !Double.isFinite(z) || Math.abs(x)>1000 || Math.abs(z)>1000))
            throw new ApiProblem(400,"INVALID_DESTINATION","택시 목적지 위치가 올바르지 않아요. 택시 앱을 다시 열어 주세요.");
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
        if (parcelId == null && !discoveries.canUseDestination(p, placeCode))
            throw new ApiProblem(403,"PLACE_UNDISCOVERED","아직 발견하지 않은 장소입니다.");
        return operations.execute(p,"TAXI_RIDE",key,"taxi:"+fare+":"+destination+(parcelId==null?":"+x+":"+z:":"+parcelId),201,op -> {
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if(parcelId!=null) {
                boolean owned=db.sql("""
                    SELECT EXISTS(SELECT 1 FROM property_instances pi JOIN owned_assets oa ON oa.id=pi.owned_asset_id JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL','FARM')
                    WHERE pi.parcel_id=? AND pi.released_at IS NULL AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE')
                    """).params(parcelId,p).query(Boolean.class).single();
                if(!owned) throw new ApiProblem(403,"PROPERTY_NOT_OWNED","운영 중인 내 부동산만 무료로 갈 수 있어요.");
                return Map.of("operationId",op,"destination",destination,"parcelId",parcelId,"fare",0,"coinBalance",balance);
            }
            // 요금은 서버가 아는 출발 위치로 다시 계산한다 (브라우저가 고른 요금을 그대로 믿지 않음)
            double[] at=positions.outdoorPositionOf(p);
            if (at==null) throw new ApiProblem(409,"NOT_ON_ISLAND","섬에 접속해 바깥에 있을 때만 택시를 부를 수 있어요. 연결을 확인하고 다시 시도해 주세요.");
            long least=fare(Math.max(0,Math.hypot(x-at[0],z-at[1])-POSITION_SLACK));
            if (fare<least)
                throw new ApiProblem(422,"FARE_TOO_LOW","택시 요금이 달라졌어요. 택시 앱을 다시 열어 주세요.",Map.of("fare",least));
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
