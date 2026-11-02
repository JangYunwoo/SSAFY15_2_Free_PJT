package com.ssafy.seoulisland.mvp;

import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.island.IslandPositions;

/**
 * 일반 목적지: 목적지 목록은 프론트가 3D 섬(랜드마크 · 미니게임 입구 · 역 · 선착장)을 지으며 만들어서, 서버는 목적지 좌표를 받는다.
 * 요금은 서버가 정한다 (13번 9-3): 섬 WebSocket 으로 받아 둔 지금 위치 → 목적지 거리로 프론트와 같은 식으로 계산한다.
 * 브라우저가 보낸 요금은 쓰지 않는다 (예전 화면 호환으로 받기만 하고 버림). 멱등 지문도 목적지만.
 * 내 부동산 목적지는 서버 소유권 확인 후 무료다. 잠금 순서는 QuestService 와 같이 players 행을 먼저 잡는다.
 */
@Service
public class TaxiService {
    /** 프론트 CAB_MIN_FARE 와 같다. */
    public static final long MIN_FARE = 5;
    /** 섬 끝에서 끝까지 가도 이 안쪽이다. 서버 계산 요금의 상한. */
    public static final long MAX_FARE = 1000;
    /** 프론트 WALK_SPEED (4.2 × WORLD_SCALE 1.5): 걸어서 1초 거리마다 1냥. */
    public static final double WALK_SPEED = 4.2 * 1.5;
    /** 택시 앱을 연 자리와 서버가 받은 마지막 위치의 차이 허용치 (월드 단위, 1냥이 안 됨). 손님에게 유리한 쪽으로 뺀다 */
    static final double POSITION_SLACK = 4.0;

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final IslandPositions positions;
    private final CoinLedger ledger;

    public TaxiService(JdbcClient db, BusinessOperations operations, IslandPositions positions, CoinLedger ledger) {
        this.db=db; this.operations=operations; this.positions=positions; this.ledger=ledger;
    }

    /** 프론트 engine.js cabFare 와 같은 식: max(최소 요금, ⌈거리 / 걷는 속도⌉), 상한 MAX_FARE */
    public static long fare(double distance) { return Math.min(MAX_FARE, Math.max(MIN_FARE, (long)Math.ceil(distance / WALK_SPEED))); }

    /** 목적지 좌표 없는 예전 호출 모양. 일반 목적지는 좌표가 있어야 해서 INVALID_DESTINATION 으로 거절된다. */
    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,String key) {
        return ride(account,destination,key,null);
    }

    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,String key,UUID parcelId) {
        return ride(account,destination,key,parcelId,null,null,null);
    }

    /** x,z: 일반 목적지의 내릴 자리 (섬 지도 좌표). 내 부동산 목적지는 쓰지 않는다. 요금은 서버가 정한다. */
    @Transactional
    public BusinessOperations.Result ride(UUID account,String destination,String key,UUID parcelId,Double x,Double z,String placeCode) {
        if (parcelId==null && (x==null || z==null || !Double.isFinite(x) || !Double.isFinite(z) || Math.abs(x)>1000 || Math.abs(z)>1000))
            throw new ApiProblem(400,"INVALID_DESTINATION","택시 목적지 위치가 올바르지 않아요. 택시 앱을 다시 열어 주세요.");
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
        return operations.execute(p,"TAXI_RIDE",key,"taxi:"+destination+(parcelId==null?":"+x+":"+z:":"+parcelId),201,op -> {
            if(parcelId!=null) {
                boolean owned=db.sql("""
                    SELECT EXISTS(SELECT 1 FROM property_instances pi JOIN owned_assets oa ON oa.id=pi.owned_asset_id JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL','FARM')
                    WHERE pi.parcel_id=? AND pi.released_at IS NULL AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE')
                    """).params(parcelId,p).query(Boolean.class).single();
                if(!owned) throw new ApiProblem(403,"PROPERTY_NOT_OWNED","운영 중인 내 부동산만 무료로 갈 수 있어요.");
                long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
                return Map.of("operationId",op,"destination",destination,"parcelId",parcelId,"fare",0,"coinBalance",balance);
            }
            // 요금은 서버가 아는 출발 위치로 계산한다 (브라우저가 고른 요금은 받지 않음)
            double[] at=positions.outdoorPositionOf(p);
            if (at==null) throw new ApiProblem(409,"NOT_ON_ISLAND","섬에 접속해 바깥에 있을 때만 택시를 부를 수 있어요. 연결을 확인하고 다시 시도해 주세요.");
            long fare=fare(Math.max(0,Math.hypot(x-at[0],z-at[1])-POSITION_SLACK));
            long after;
            try {
                // 가리킬 자산이 없으니 사유 대상은 이 작업 자체 (냥 내역 조회는 reason_id 가 비어 있으면 안 됨)
                after=ledger.debit(p,fare,CoinReasonType.TAXI_FARE,op,op,CoinLegType.PRIMARY);
            } catch (ApiProblem e) {
                if (!"INSUFFICIENT_COIN".equals(e.code())) throw e;
                throw new ApiProblem(422,"INSUFFICIENT_COIN","택시비가 모자랍니다.",Map.of("fare",fare,"coinBalance",e.details().get("coinBalance")));
            }
            return Map.of("operationId",op,"destination",destination,"fare",fare,"coinBalance",after);
        });
    }
}
