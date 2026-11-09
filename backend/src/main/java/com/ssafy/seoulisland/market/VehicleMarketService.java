package com.ssafy.seoulisland.market;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.storage.StorageProperties;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 차량 복제 판매. 구매자는 별도 ID의 외형 스냅샷을 받고, 판매자는 원본과 탑승 상태를 유지한다.
 * 판매 글은 계속 열려 있으며 구매자별 한 번만 결제한다. 결제·복제·정산은 한 트랜잭션이다.
 *
 * <p><b>잠금 순서: 참여 player UUID 오름차순 → 차량(owned_assets) → 판매 글.</b>
 * (차 보유 대수 제한 · 주차는 없다 — 차고 칸 제도 폐지.) 등록·가격 변경·취소도
 * 판매자 player → 차량 → 판매 글 순서라 구매와 교착하지 않는다. 판매자 player 행을 모든 쓰기가 잡으므로
 * 같은 판매 글의 동시 구매는 줄을 서고, 뒤의 요청은 SOLD 를 보고 거절된다.
 */
@Service
@Transactional(readOnly=true)
public class VehicleMarketService {
    private static final Logger log=LoggerFactory.getLogger("market.vehicle");

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final ObjectStorage storage;
    private final StorageProperties storageProperties;
    private final JsonMapper json;
    private final int feeBps;
    private final com.ssafy.seoulisland.economy.CoinLedger ledger;

    private static final String LISTING_SELECT="""
        SELECT l.id,l.vehicle_asset_id,l.seller_player_id,l.price,l.listing_version,l.status,l.created_at,l.sold_at,l.cancelled_at,
               sp.nickname AS seller_nickname,cp.nickname AS creator_nickname,vt.code AS template_code,vt.version AS template_version,
               a.asset_type, d.name AS drawn_name, COALESCE(vi.model_code, d.model_code) AS model_code,
               COALESCE(du.storage_key, (SELECT u.storage_key FROM asset_files f JOIN uploaded_files u ON u.id=f.uploaded_file_id
                 WHERE f.asset_id=l.vehicle_asset_id AND f.file_role='THUMBNAIL')) AS thumbnail_key
        FROM vehicle_listings l JOIN owned_assets a ON a.id=l.vehicle_asset_id
        JOIN players sp ON sp.id=l.seller_player_id LEFT JOIN players cp ON cp.id=a.creator_player_id
        LEFT JOIN vehicle_instances vi ON vi.owned_asset_id=a.id LEFT JOIN vehicle_templates vt ON vt.id=vi.vehicle_template_id
        LEFT JOIN drawn_vehicles d ON a.asset_type='DRAWN_VEHICLE' AND d.id=a.id
        LEFT JOIN uploaded_files du ON du.id=d.source_file_id AND du.purged_at IS NULL
        """;
    // 판매 자격에 필요한 사실을 한 번에 읽는다. 클라이언트가 보낸 값은 쓰지 않는다.
    private static final String ELIGIBILITY_SELECT="""
        SELECT a.id,a.asset_type,a.owner_player_id,a.creator_player_id,a.lifecycle_status,a.tradable,d.model_code,
               (d.id IS NOT NULL AND d.owner_player_id=a.owner_player_id AND d.deleted_at IS NULL AND d.hidden_at IS NULL) AS drawn_active,
               (g.owned_asset_id IS NOT NULL) AS generated,
               COALESCE(j.status='SUCCEEDED',false) AS job_succeeded,
               COALESCE(ga.validation_status='PASSED',false) AS validated,
               EXISTS(SELECT 1 FROM asset_files f JOIN uploaded_files u ON u.id=f.uploaded_file_id
                       WHERE f.asset_id=a.id AND f.file_role='GLB' AND u.expires_at IS NULL) AS stored
        FROM owned_assets a LEFT JOIN generated_assets g ON g.owned_asset_id=a.id
        LEFT JOIN generation_jobs j ON j.id=g.generation_job_id
        LEFT JOIN generation_artifacts ga ON ga.id=g.generation_artifact_id
        LEFT JOIN drawn_vehicles d ON a.asset_type='DRAWN_VEHICLE' AND d.id=a.id
        WHERE a.id=?
        """;

    /** 운영 기능 스위치 MARKET_TRADE (9번 2-d): 꺼지면 새 등록 · 구매만 503 FEATURE_DISABLED. 같은 키 재전송은 처음 응답 그대로 */
    private com.ssafy.seoulisland.admin.ops.FeatureSwitches switches;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void switches(com.ssafy.seoulisland.admin.ops.FeatureSwitches switches) { this.switches=switches; }
    private void requireTrade() {
        if (switches!=null) switches.require(com.ssafy.seoulisland.admin.ops.FeatureSwitch.MARKET_TRADE);
    }

    public VehicleMarketService(JdbcClient db,BusinessOperations operations,ObjectStorage storage,StorageProperties storageProperties,
                                VehiclePurchaseCopies copies,com.ssafy.seoulisland.mail.MailService mail,
                                @Value("${app.market.fee-bps:500}") int feeBps,
                                com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits gradeLimits, JsonMapper json,
                                com.ssafy.seoulisland.economy.CoinLedger ledger,
                                org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.vehiclemodel.VehicleModelService> models) {
        this.models=models;
        this.gradeLimits=gradeLimits;
        this.json=json;
        this.ledger=ledger;
        if (feeBps<0 || feeBps>10000) throw new IllegalArgumentException("market fee-bps must be 0..10000");
        this.db=db; this.operations=operations; this.storage=storage; this.storageProperties=storageProperties; this.copies=copies; this.mail=mail; this.feeBps=feeBps;
    }
    private final VehiclePurchaseCopies copies;
    private final com.ssafy.seoulisland.mail.MailService mail;
    private final org.springframework.beans.factory.ObjectProvider<com.ssafy.seoulisland.vehiclemodel.VehicleModelService> models;
    private final com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits gradeLimits;

    private Map<String,Object> row(String sql,Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
            .orElseThrow(()->new ApiProblem(404,"NOT_FOUND","대상을 찾을 수 없습니다."));
    }
    private List<Map<String,Object>> rows(String sql,Object... args) { return db.sql(sql).params(args).query().listOfRows(); }
    private void update(String sql,Object... args) { db.sql(sql).params(args).update(); }
    private UUID player(UUID account,boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?"+(lock?" FOR UPDATE":""))
            .param(account).query(UUID.class).optional().orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
    }
    private long match(String header) {
        if(header==null) throw new ApiProblem(428,"IF_MATCH_REQUIRED","상세 응답의 ETag를 If-Match로 보내 주세요.");
        if(!header.matches("\"[1-9][0-9]{0,18}\"")) throw new ApiProblem(400,"INVALID_REQUEST","If-Match는 큰따옴표로 감싼 판매 글 버전입니다.");
        try { return Long.parseLong(header.substring(1,header.length()-1)); }
        catch(NumberFormatException e) { throw new ApiProblem(400,"INVALID_REQUEST","올바른 판매 글 버전을 입력해 주세요."); }
    }
    private static void active(Map<String,Object> listing,long expected) {
        String status=(String)listing.get("status");
        if("SOLD".equals(status)) throw new ApiProblem(409,"LISTING_SOLD","이미 판매가 끝난 차량입니다.");
        if(!"ACTIVE".equals(status)) throw new ApiProblem(409,"LISTING_NOT_ACTIVE","판매가 중단되었습니다.");
        if(((Number)listing.get("listing_version")).longValue()!=expected)
            throw new ApiProblem(412,"PRICE_CHANGED","가격 또는 판매 글이 변경되었습니다. 상세를 다시 확인해 주세요.");
    }

    /** 판매 자격이 없으면 그 이유. 있으면 null. */
    static String blockReason(Map<String,Object> e,UUID owner) {
        if("DRAWN_VEHICLE".equals(e.get("asset_type"))) {
            if(!owner.equals(e.get("owner_player_id"))) return "NOT_OWNER";
            if(!Boolean.TRUE.equals(e.get("drawn_active")) || !"ACTIVE".equals(e.get("lifecycle_status"))) return "NOT_ACTIVE";
            return Boolean.TRUE.equals(e.get("tradable")) ? null : "NOT_TRADABLE";
        }
        if(!"VEHICLE".equals(e.get("asset_type"))) return "NOT_A_VEHICLE";
        if(!owner.equals(e.get("owner_player_id"))) return "NOT_OWNER";
        if(!Boolean.TRUE.equals(e.get("generated"))) return "NOT_GENERATED";
        if(!Boolean.TRUE.equals(e.get("job_succeeded"))) return "GENERATION_NOT_SUCCEEDED";
        if(!Boolean.TRUE.equals(e.get("validated"))) return "NOT_VALIDATED";
        if(!Boolean.TRUE.equals(e.get("stored"))) return "NOT_STORED";
        if(!"ACTIVE".equals(e.get("lifecycle_status"))) return "NOT_ACTIVE";
        if(!Boolean.TRUE.equals(e.get("tradable"))) return "NOT_TRADABLE";
        return null;
    }
    /**
     * 판매 자격. 작업지시 4번 "구매 · 장착 · 재판매": 만든 사람만이 아니라 지금 주인이면 다시 팔 수 있다
     * (소유 · 활성 · 생성 검증 · 거래 가능 규칙은 그대로, 거래 원장 · 소유권 이전도 같은 트랜잭션).
     */
    private static String listingBlockReason(Map<String,Object> e,UUID actor) {
        return blockReason(e,actor);
    }
    private void sellable(Map<String,Object> e,UUID actor) {
        String reason=listingBlockReason(e,actor);
        if(reason==null) return;
        if(reason.equals("NOT_OWNER")) throw new ApiProblem(403,"NOT_VEHICLE_OWNER","내 차량만 판매할 수 있습니다.");
        throw new ApiProblem(409,"VEHICLE_NOT_SELLABLE","직접 만들고 저장한 판매 가능 차량만 올릴 수 있습니다.",Map.of("reason",reason));
    }

    private String signed(Object key) {
        return key==null?null:storage.presignDownload((String)key,storageProperties.previewUrlTtl()).toString();
    }
    private Map<String,Object> view(Map<String,Object> r) {
        Map<String,Object> v=new LinkedHashMap<>();
        v.put("id",r.get("id")); v.put("vehicleAssetId",r.get("vehicle_asset_id"));
        v.put("sellerPlayerId",r.get("seller_player_id")); v.put("sellerNickname",r.get("seller_nickname"));
        v.put("creatorNickname",r.get("creator_nickname"));
        v.put("drawn", "DRAWN_VEHICLE".equals(r.get("asset_type"))); v.put("name",r.get("drawn_name"));
        v.put("price",r.get("price")); v.put("listingVersion",r.get("listing_version")); v.put("status",r.get("status"));
        v.put("vehicleTemplate",r.get("template_code")==null?null:Map.of("code",r.get("template_code"),"version",r.get("template_version")));
        v.put("thumbnailUrl",signed(r.get("thumbnail_key")));
        // 거래소 카드: 티어 · 주요 성능 (차에 입힌 성능 모델 기준, 서버 계산)
        v.put("modelCode",r.get("model_code"));
        var model=models==null||r.get("model_code")==null?java.util.Optional.<com.ssafy.seoulisland.vehiclemodel.VehicleModelService.Model>empty()
                :models.getIfAvailable()==null?java.util.Optional.<com.ssafy.seoulisland.vehiclemodel.VehicleModelService.Model>empty()
                :models.getIfAvailable().find((String)r.get("model_code"));
        v.put("tier",model.map(m->Map.of("code",m.gradeCode(),"label",m.gradeName(),"color",String.valueOf(m.gradeColor()))).orElse(null));
        v.put("stats",model.map(m->(Object)com.ssafy.seoulisland.vehiclemodel.VehicleModelRules.stats(models.getIfAvailable().physicsOf(m))).orElse(null));
        v.put("createdAt",time(r.get("created_at"))); v.put("soldAt",time(r.get("sold_at"))); v.put("cancelledAt",time(r.get("cancelled_at")));
        return v;
    }
    private static Object time(Object value) { return value instanceof Timestamp t?t.toInstant().toString():value; }
    private Map<String,Object> listing(UUID id) { return view(row(LISTING_SELECT+" WHERE l.id=?",id)); }

    public Object listings(String after,int size) {
        if(size<1 || size>100) throw new ApiProblem(400,"INVALID_REQUEST","size는 1~100입니다.");
        var args=new ArrayList<Object>(); String filter="";
        if(after!=null) {
            try {
                if(after.length()>200) throw new IllegalArgumentException();
                String[] parts=new String(Base64.getUrlDecoder().decode(after),StandardCharsets.UTF_8).split("\\|",-1);
                if(parts.length!=2) throw new IllegalArgumentException();
                OffsetDateTime time=OffsetDateTime.parse(parts[0]); UUID id=UUID.fromString(parts[1]);
                filter=" AND (l.created_at<? OR (l.created_at=? AND l.id<?))"; args.add(time); args.add(time); args.add(id);
            } catch(IllegalArgumentException|java.time.DateTimeException e) {
                throw new ApiProblem(400,"INVALID_REQUEST","올바른 cursor를 입력해 주세요.");
            }
        }
        args.add(size+1);
        // 운영 정지 등으로 지금 살 수 없는 차는 진열하지 않는다. 구매 때도 다시 검사한다.
        var raw=rows(LISTING_SELECT+" WHERE l.status='ACTIVE' AND a.owner_player_id=l.seller_player_id AND a.lifecycle_status='ACTIVE' AND a.tradable"
            +" AND (a.asset_type='VEHICLE' OR (d.id IS NOT NULL AND d.owner_player_id=a.owner_player_id AND d.deleted_at IS NULL AND d.hidden_at IS NULL))"
            +filter+" ORDER BY l.created_at DESC,l.id DESC LIMIT ?",args.toArray());
        var items=raw.stream().limit(size).map(this::view).toList();
        String next=null;
        if(raw.size()>size) {
            var last=items.getLast();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString((last.get("createdAt")+"|"+last.get("id")).getBytes(StandardCharsets.UTF_8));
        }
        Map<String,Object> result=new LinkedHashMap<>(); result.put("items",items); result.put("nextCursor",next); return result;
    }

    /** 판매 중이면 로그인한 누구나 본다. 끝난 글은 판매자와 구매자만 본다. */
    public Map<String,Object> listingDetail(UUID account,UUID id) {
        UUID actor=player(account,false); var l=listing(id);
        l.put("purchased", db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_trades WHERE listing_id=? AND buyer_player_id=? AND purchased_vehicle_asset_id IS NOT NULL)").params(id,actor).query(Boolean.class).single());
        if(!"ACTIVE".equals(l.get("status")) && !actor.equals(l.get("sellerPlayerId"))
                && !db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_trades WHERE listing_id=? AND buyer_player_id=?)").params(id,actor).query(Boolean.class).single())
            throw new ApiProblem(404,"NOT_FOUND","판매 글을 찾을 수 없습니다.");
        if (Boolean.TRUE.equals(l.get("drawn"))) {
            var drawn=rows("""
                SELECT d.mesh_json::text AS mesh, d.look_json::text AS look FROM drawn_vehicles d
                JOIN owned_assets a ON a.id=d.id JOIN vehicle_listings l ON l.vehicle_asset_id=a.id
                WHERE l.id=? AND l.status='ACTIVE' AND a.owner_player_id=l.seller_player_id AND d.owner_player_id=a.owner_player_id
                  AND a.lifecycle_status='ACTIVE' AND a.tradable AND d.deleted_at IS NULL AND d.hidden_at IS NULL
                """,id);
            if(drawn.isEmpty() && "ACTIVE".equals(l.get("status"))) throw new ApiProblem(404,"NOT_FOUND","판매 글을 찾을 수 없습니다.");
            if(!drawn.isEmpty()) {
                var model=drawn.getFirst();
                l.put("drawnPreview",Map.of("mesh",json.readTree((String)model.get("mesh")),"look",json.readTree((String)model.get("look"))));
            }
            return l;
        }
        var previewKey=db.sql("""
                SELECT u.storage_key FROM vehicle_listings l JOIN owned_assets a ON a.id=l.vehicle_asset_id
                JOIN asset_files f ON f.asset_id=a.id JOIN uploaded_files u ON u.id=f.uploaded_file_id
                WHERE l.id=? AND l.status='ACTIVE' AND a.owner_player_id=l.seller_player_id
                    AND a.lifecycle_status='ACTIVE' AND a.tradable AND f.file_role='GLB' AND u.expires_at IS NULL
                """).param(id).query(String.class).optional().orElse(null);
        l.put("previewUrl",signed(previewKey));
        return l;
    }

    /** 내 차량과 각 차의 판매 자격·판매 중인 글. 판매 화면이 이 목록으로 버튼을 정한다. */
    public Object myVehicles(UUID account) {
        UUID actor=player(account,false);
        var items=new ArrayList<Map<String,Object>>();
        for(var a:rows("SELECT id FROM owned_assets WHERE owner_player_id=? AND asset_type='VEHICLE' AND lifecycle_status<>'BURNED' ORDER BY created_at DESC,id DESC",actor)) {
            UUID asset=(UUID)a.get("id");
            String reason=listingBlockReason(row(ELIGIBILITY_SELECT,asset),actor);
            var listed=rows(LISTING_SELECT+" WHERE l.vehicle_asset_id=? AND l.status='ACTIVE'",asset);
            var thumb=db.sql("SELECT u.storage_key FROM asset_files f JOIN uploaded_files u ON u.id=f.uploaded_file_id WHERE f.asset_id=? AND f.file_role='THUMBNAIL'")
                .param(asset).query(String.class).optional().orElse(null);
            Map<String,Object> item=new LinkedHashMap<>();
            item.put("vehicleAssetId",asset); item.put("sellable",reason==null); item.put("blockReason",reason);
            item.put("thumbnailUrl",signed(thumb)); item.put("listing",listed.isEmpty()?null:view(listed.getFirst()));
            items.add(item);
        }
        for(var d:rows("""
            SELECT d.id,d.name,u.storage_key FROM drawn_vehicles d
            LEFT JOIN owned_assets a ON a.id=d.id AND a.asset_type='DRAWN_VEHICLE'
            LEFT JOIN uploaded_files u ON u.id=d.source_file_id AND u.purged_at IS NULL
            WHERE d.owner_player_id=? AND d.deleted_at IS NULL AND d.hidden_at IS NULL
              AND (a.id IS NULL OR (a.owner_player_id=d.owner_player_id AND a.tradable AND a.lifecycle_status='ACTIVE')) -- 재판매: 산 그린 차도 지금 주인이면 판다
            ORDER BY d.created_at DESC,d.id
            """,actor)) {
            var listed=rows(LISTING_SELECT+" WHERE l.vehicle_asset_id=? AND l.seller_player_id=? AND l.status='ACTIVE'",d.get("id"),actor);
            Map<String,Object> item=new LinkedHashMap<>();
            item.put("vehicleAssetId",d.get("id")); item.put("name",d.get("name")); item.put("drawn",true); item.put("sellable",true);
            item.put("thumbnailUrl",signed(d.get("storage_key"))); item.put("listing",listed.isEmpty()?null:view(listed.getFirst()));
            items.add(item);
        }
        return Map.of("items",items);
    }

    @Transactional
    public Result list(UUID account,UUID asset,long price,String key) {
        UUID actor=player(account,true);
        try {
            return operations.execute(actor,"MARKET_VEHICLE_LIST",key,asset+":"+price,201,op->{
                requireTrade();
                // 일반 3D 차량도 처음 등록할 때 같은 거래 원장에 연결한다. 기존 저장 차량도 포함된다.
                update("""
                    INSERT INTO owned_assets(id,asset_type,creator_player_id,owner_player_id,lifecycle_status,tradable)
                    SELECT id,'DRAWN_VEHICLE',owner_player_id,owner_player_id,'ACTIVE',true FROM drawn_vehicles
                    WHERE id=? AND owner_player_id=? AND deleted_at IS NULL AND hidden_at IS NULL AND vehicle_type='CAR'
                    ON CONFLICT (id) DO NOTHING
                    """,asset,actor);
                db.sql("SELECT id FROM owned_assets WHERE id=? FOR UPDATE").param(asset).query(UUID.class).optional()
                    .orElseThrow(()->new ApiProblem(404,"NOT_FOUND","차량을 찾을 수 없습니다."));
                sellable(row(ELIGIBILITY_SELECT,asset),actor);
                if(db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_listings WHERE vehicle_asset_id=? AND status='ACTIVE')").param(asset).query(Boolean.class).single())
                    throw new ApiProblem(409,"ALREADY_LISTED","이미 판매 중인 차량입니다.");
                UUID id=UUID.randomUUID();
                update("INSERT INTO vehicle_listings(id,vehicle_asset_id,seller_player_id,price,status) VALUES(?,?,?,?,'ACTIVE')",id,asset,actor,price);
                log.info("vehicle_listing_created listingId={} assetId={} seller={} price={}",id,asset,actor,price);
                return listing(id);
            });
        } catch(ApiProblem e) { rejected("list",actor,asset,e); throw e; }
    }

    /** price 가 null 이면 판매 취소. */
    @Transactional
    public Result change(UUID account,UUID id,Long price,String ifMatch,String key) {
        long expected=match(ifMatch); UUID actor=player(account,true);
        try {
            return operations.execute(actor,price==null?"MARKET_VEHICLE_CANCEL":"MARKET_VEHICLE_PRICE",key,id+":"+expected+":"+price,200,op->{
                var original=row("SELECT vehicle_asset_id,seller_player_id FROM vehicle_listings WHERE id=?",id);
                if(!actor.equals(original.get("seller_player_id"))) throw new ApiProblem(403,"NOT_VEHICLE_OWNER","내 판매 글만 바꿀 수 있습니다.");
                row("SELECT id FROM owned_assets WHERE id=? FOR UPDATE",original.get("vehicle_asset_id"));
                active(row("SELECT * FROM vehicle_listings WHERE id=? FOR UPDATE",id),expected);
                if(db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_trades WHERE listing_id=? AND buyer_player_id=? AND purchased_vehicle_asset_id IS NOT NULL)").params(id,actor).query(Boolean.class).single())
                    throw new ApiProblem(409,"VEHICLE_ALREADY_PURCHASED","이미 구매한 차량이에요. 차고에서 확인해 주세요.");
                if(price==null) update("UPDATE vehicle_listings SET status='CANCELLED',cancelled_at=now(),listing_version=listing_version+1 WHERE id=?",id);
                else update("UPDATE vehicle_listings SET price=?,listing_version=listing_version+1 WHERE id=?",price,id);
                log.info("vehicle_listing_{} listingId={} seller={} price={}",price==null?"cancelled":"repriced",id,actor,price);
                return listing(id);
            });
        } catch(ApiProblem e) { rejected(price==null?"cancel":"price",actor,id,e); throw e; }
    }

    @Transactional
    public Result purchase(UUID account,UUID id,String ifMatch,String key) {
        long expected=match(ifMatch); UUID actor=player(account,false);
        var original=row("SELECT seller_player_id,vehicle_asset_id FROM vehicle_listings WHERE id=?",id);
        UUID seller=(UUID)original.get("seller_player_id"),asset=(UUID)original.get("vehicle_asset_id");
        // 구매자·판매자를 UUID 순으로 잠근다. 창작 거래소·퀘스트와 같은 순서라 상호 구매도 교착하지 않는다.
        rows("SELECT id FROM players WHERE id IN (?,?) ORDER BY id FOR UPDATE",actor,seller);
        try {
            return operations.execute(actor,"MARKET_VEHICLE_BUY",key,id+":"+expected,201,op->{
                com.ssafy.seoulisland.loan.LoanPurchaseGuard.requireRepaid(db, actor);
                if (!seller.equals(row("SELECT seller_player_id FROM vehicle_listings WHERE id=?",id).get("seller_player_id"))) throw new com.ssafy.seoulisland.mvp.ApiProblem(409,"LISTING_CHANGED","판매자가 변경됐어요. 판매 글을 다시 열어 주세요.");
                requireTrade();
                var vehicle=row("SELECT owner_player_id FROM owned_assets WHERE id=? FOR UPDATE",asset);
                active(row("SELECT * FROM vehicle_listings WHERE id=? FOR UPDATE",id),expected);
                if(db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_trades WHERE listing_id=? AND buyer_player_id=? AND purchased_vehicle_asset_id IS NOT NULL)").params(id,actor).query(Boolean.class).single())
                    throw new ApiProblem(409,"VEHICLE_ALREADY_PURCHASED","이미 구매한 차량이에요. 차고에서 확인해 주세요.");
                if(actor.equals(seller)) throw new ApiProblem(409,"OWN_VEHICLE","자신의 차량은 구매할 수 없습니다.");
                // 등록 뒤 소유·상태가 바뀌었으면(운영 정지 등) 판매 글을 믿지 않는다.
                var eligibility=row(ELIGIBILITY_SELECT,asset);
                boolean drawn="DRAWN_VEHICLE".equals(eligibility.get("asset_type"));
                if(drawn) row("SELECT id FROM drawn_vehicles WHERE id=? FOR UPDATE",asset);
                if(!seller.equals(vehicle.get("owner_player_id")) || blockReason(drawn?row(ELIGIBILITY_SELECT,asset):eligibility,seller)!=null)
                    throw new ApiProblem(409,"VEHICLE_NOT_AVAILABLE","지금은 이 차량을 살 수 없습니다.");
                // 등급별 보유 한도: 산 뒤의 등급(내가 가진 모델이면 그 등급, 아니면 일반)으로 센다
                var grade=drawn?gradeLimits.gradeOf(actor,(String)eligibility.get("model_code")):gradeLimits.gradeOfVehicle(actor,asset);
                var full=gradeLimits.check(actor,grade,null,null);
                if(full!=null) throw new ApiProblem(409,"VEHICLE_GRADE_LIMIT",full.message(),full.details());
                var l=row("SELECT price FROM vehicle_listings WHERE id=?",id);
                long price=((Number)l.get("price")).longValue(); long fee=price*feeBps/10000; long earnings=price-fee;
                long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(actor).query(Long.class).single();
                if(balance<price) throw new ApiProblem(422,"INSUFFICIENT_COIN","구매할 코인이 부족합니다.",Map.of("price",price,"coinBalance",balance));
                long sellerBalance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(seller).query(Long.class).single();
                long sellerReceives=com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db,seller,com.ssafy.seoulisland.economy.CoinReasonType.MARKET_SELL,earnings);
                if(sellerBalance>Long.MAX_VALUE-sellerReceives) throw new ApiProblem(409,"WALLET_LIMIT","판매자 지갑의 잔액 한도를 초과합니다.");
                UUID purchasedAsset=copies.create(asset,actor,op,drawn);
                UUID trade=UUID.randomUUID();
                update("""
                    INSERT INTO vehicle_trades(id,listing_id,vehicle_asset_id,buyer_player_id,seller_player_id,listing_version,
                        price,seller_earnings,platform_fee,fee_bps,business_operation_id,purchased_vehicle_asset_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                    """,trade,id,asset,actor,seller,expected,price,earnings,fee,feeBps,op,purchasedAsset);
                moveCoins(actor,-price,balance-price,"MARKET_BUY","BUYER_DEBIT",trade,op);
                if(earnings>0) moveCoins(seller,earnings,sellerBalance+earnings,"MARKET_SELL","SELLER_CREDIT",trade,op);
                long developmentBonus=ledger.creditDevelopmentBonus(seller,earnings,com.ssafy.seoulisland.economy.CoinReasonType.MARKET_SELL,trade,op);
                long paidEarnings=Math.addExact(earnings,developmentBonus);
                // 📱 판 사람 메일함
                String buyer=db.sql("SELECT nickname FROM players WHERE id=?").param(actor).query(String.class).single();
                mail.send(seller,com.ssafy.seoulisland.mail.MailService.Kind.VEHICLE_SOLD,"내 차가 팔렸어요",
                    buyer+"님이 내 차를 "+price+"냥에 샀어요. 수수료와 칭호 혜택을 반영해 "+paidEarnings+"냥이 들어왔어요.",
                    Map.of("buyer",buyer,"price",price,"earnings",paidEarnings,"developmentBonusCoins",developmentBonus),"vehicle-sale:"+trade);
                update("INSERT INTO asset_transfers(id,asset_id,to_player_id,transfer_type,business_operation_id) VALUES (?,?,?,'CREATE',?)",
                    UUID.randomUUID(),purchasedAsset,actor,op);
                log.info("vehicle_copy_sold tradeId={} listingId={} sourceAssetId={} purchasedAssetId={} seller={} buyer={} price={} fee={}",trade,id,asset,purchasedAsset,seller,actor,price,fee);
                Map<String,Object> result=new LinkedHashMap<>();
                result.put("tradeId",trade); result.put("listingId",id); result.put("vehicleAssetId",purchasedAsset); result.put("sourceVehicleAssetId",asset);
                result.put("paidCoins",price); result.put("sellerEarnings",paidEarnings); result.put("platformFee",fee);
                result.put("developmentBonusCoins",developmentBonus);
                result.put("coinBalance",balance-price);
                return result;
            });
        } catch(ApiProblem e) { rejected("buy",actor,id,e); throw e; }
    }
    private void moveCoins(UUID player,long delta,long balance,String reason,String leg,UUID trade,UUID op) {
        update("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?",balance,player);
        update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) VALUES(?,?,?,?,?,?,?,?)",
            UUID.randomUUID(),player,delta,balance,reason,trade,op,leg);
    }
    /** 관리자용 정합성 점검. 기존 이전 거래와 새 복제 거래의 이력·구매자 차감·판매자 입금을 각각 검증한다. */
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Object metrics(UUID account) {
        var r=row("""
            SELECT (SELECT count(*) FROM vehicle_listings WHERE status='ACTIVE') AS active_listings,
                   count(*) AS trades,COALESCE(sum(t.price),0) AS spent_coins,COALESCE(sum(t.seller_earnings),0) AS seller_earnings,
                   COALESCE(sum(t.platform_fee),0) AS platform_fees,
                   count(*) FILTER (WHERE
                     (t.purchased_vehicle_asset_id IS NULL AND (l.status<>'SOLD'
                       OR NOT EXISTS(SELECT 1 FROM asset_transfers a WHERE a.business_operation_id=t.business_operation_id AND a.asset_id=t.vehicle_asset_id
                         AND a.from_player_id=t.seller_player_id AND a.to_player_id=t.buyer_player_id AND a.transfer_type='PURCHASE')))
                     OR (t.purchased_vehicle_asset_id IS NOT NULL AND (
                       t.purchased_vehicle_asset_id=t.vehicle_asset_id
                       OR NOT EXISTS(SELECT 1 FROM owned_assets a WHERE a.id=t.purchased_vehicle_asset_id AND a.owner_player_id=t.buyer_player_id)
                       OR NOT EXISTS(SELECT 1 FROM asset_transfers a WHERE a.business_operation_id=t.business_operation_id AND a.asset_id=t.purchased_vehicle_asset_id
                         AND a.from_player_id IS NULL AND a.to_player_id=t.buyer_player_id AND a.transfer_type='CREATE')))
                     OR COALESCE((SELECT sum(c.amount) FROM coin_transactions c WHERE c.reason_id=t.id AND c.player_id=t.buyer_player_id AND c.reason_type='MARKET_BUY'),0)<>-t.price
                     OR COALESCE((SELECT sum(c.amount) FROM coin_transactions c WHERE c.reason_id=t.id AND c.player_id=t.seller_player_id AND c.reason_type='MARKET_SELL'),0)<>t.seller_earnings
                   ) AS inconsistent_trades
            FROM vehicle_trades t JOIN vehicle_listings l ON l.id=t.listing_id
            """);
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("activeListings",r.get("active_listings")); result.put("trades",r.get("trades"));
        result.put("spentCoins",r.get("spent_coins")); result.put("sellerEarnings",r.get("seller_earnings"));
        result.put("platformFees",r.get("platform_fees")); result.put("inconsistentTrades",r.get("inconsistent_trades"));
        return result;
    }

    private static void rejected(String action,UUID actor,UUID target,ApiProblem e) {
        log.warn("vehicle_market_rejected action={} actor={} target={} status={} code={}",action,actor,target,e.status(),e.code());
    }
}
