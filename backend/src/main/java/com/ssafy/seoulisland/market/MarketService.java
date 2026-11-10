package com.ssafy.seoulisland.market;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.mvp.BusinessOperations.Result;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static com.ssafy.seoulisland.market.MarketDtos.*;

@Service
@Transactional(readOnly=true)
public class MarketService {
    private final JdbcClient db;
    private final JsonMapper json;
    private final BusinessOperations operations;
    private final GlbValidator files;
    private final int feeBps;
    private static final String HAIR_TEMPLATE="hair-v1";
    // 주민 외형 자리 → 그 자리에 입는 템플릿 (상의: 앞판 그림 · 헤어: 머리 겉면 그림)
    private static final Map<String,String> SLOT_TEMPLATES=Map.of("TOP","top-v1","HAIR",HAIR_TEMPLATE);
    private static final String VERSION_SELECT="""
        SELECT v.id,v.design_id,v.version_no,v.template_id,v.checksum,v.scan_status,v.moderation_status,v.created_at,
               d.creator_player_id,d.title,d.description,t.category,t.version AS template_version,t.slot,t.enabled,(v.preview IS NOT NULL) AS has_preview,v.hair_style
        FROM design_versions v JOIN designs d ON d.id=v.design_id JOIN design_templates t ON t.id=v.template_id
        """;
    private static final String LISTING_SELECT="""
        SELECT l.id,l.design_version_id,l.seller_player_id,l.price,l.listing_version,l.status,l.created_at,
               d.title,d.description,p.nickname AS creator_nickname,t.category,t.id AS template_id,t.slot,
               v.checksum,v.moderation_status,(v.preview IS NOT NULL) AS has_preview,v.hair_style,
               (SELECT count(*) FROM market_trades m WHERE m.listing_id=l.id) AS sold_count
        FROM market_listings l JOIN design_versions v ON v.id=l.design_version_id
        JOIN designs d ON d.id=v.design_id JOIN design_templates t ON t.id=v.template_id
        JOIN players p ON p.id=l.seller_player_id
        """;

    private final com.ssafy.seoulisland.mail.MailService mail;
    private final com.ssafy.seoulisland.mvp.CustomizationService customizations;
    private final AdminGuard admins;
    private final AdminAuditLog audit;
    private final com.ssafy.seoulisland.economy.CoinLedger ledger;
    public MarketService(JdbcClient db,JsonMapper json,BusinessOperations operations,GlbValidator files,
                         com.ssafy.seoulisland.mail.MailService mail,com.ssafy.seoulisland.mvp.CustomizationService customizations,
                         AdminGuard admins,AdminAuditLog audit,com.ssafy.seoulisland.economy.CoinLedger ledger,
                         @Value("${app.market.fee-bps:500}") int feeBps) {
        if (feeBps<0 || feeBps>10000) throw new IllegalArgumentException("market fee-bps must be 0..10000");
        this.db=db; this.json=json; this.operations=operations; this.files=files; this.mail=mail; this.customizations=customizations; this.admins=admins; this.audit=audit; this.feeBps=feeBps;
        this.ledger=ledger;
    }

    /** 운영 기능 스위치 MARKET_TRADE (9번 2-d): 꺼지면 새 등록 · 구매만 503 FEATURE_DISABLED. 같은 키 재전송은 처음 응답 그대로 */
    private com.ssafy.seoulisland.admin.ops.FeatureSwitches switches;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    void switches(com.ssafy.seoulisland.admin.ops.FeatureSwitches switches) { this.switches=switches; }
    private void requireTrade() {
        if (switches!=null) switches.require(com.ssafy.seoulisland.admin.ops.FeatureSwitch.MARKET_TRADE);
    }

    private Map<String,Object> row(String sql,Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
            .orElseThrow(()->new ApiProblem(404,"NOT_FOUND","대상을 찾을 수 없습니다."));
    }
    private List<Map<String,Object>> rows(String sql,Object... args) { return db.sql(sql).params(args).query().listOfRows(); }
    private boolean exists(String sql,Object... args) { return db.sql(sql).params(args).query(Boolean.class).single(); }
    private void update(String sql,Object... args) { db.sql(sql).params(args).update(); }
    private UUID player(UUID account,boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?"+(lock?" FOR NO KEY UPDATE":""))
            .param(account).query(UUID.class).optional().orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
    }
    private Map<String,Object> view(Map<String,Object> raw) {
        Map<String,Object> result=new LinkedHashMap<>();
        raw.forEach((key,value)-> {
            StringBuilder name=new StringBuilder(); boolean upper=false;
            for(char c:key.toCharArray()) { if(c=='_') upper=true; else { name.append(upper?Character.toUpperCase(c):c); upper=false; } }
            Object output=value instanceof Timestamp time?time.toInstant().toString():value;
            if(key.equals("rules")) output=json.readTree(value.toString());
            result.put(name.toString(),output);
        });
        return result;
    }
    private Map<String,Object> version(UUID id,boolean lock) {
        return row(VERSION_SELECT+" WHERE v.id=?"+(lock?" FOR UPDATE OF v":""),id);
    }
    private void approved(Map<String,Object> v) {
        if (!"APPROVED".equals(v.get("moderation_status")) || !"PASSED".equals(v.get("scan_status")))
            throw new ApiProblem(409,"DESIGN_NOT_APPROVED","검수 승인된 디자인만 사용할 수 있습니다.");
        if (!Boolean.TRUE.equals(v.get("enabled"))) throw new ApiProblem(409,"INCOMPATIBLE_TEMPLATE","비활성 템플릿입니다.");
    }
    public static String etag(long version) { return "\""+version+"\""; }
    private long match(String header) {
        if(header==null) throw new ApiProblem(428,"IF_MATCH_REQUIRED","상세 응답의 ETag를 If-Match로 보내 주세요.");
        if(!header.matches("\"[1-9][0-9]{0,18}\"")) throw new ApiProblem(400,"INVALID_REQUEST","If-Match는 큰따옴표로 감싼 판매 글 버전입니다.");
        try { return Long.parseLong(header.substring(1,header.length()-1)); }
        catch(NumberFormatException e) { throw new ApiProblem(400,"INVALID_REQUEST","올바른 판매 글 버전을 입력해 주세요."); }
    }
    private void current(Map<String,Object> listing,long expected) {
        if(!"ACTIVE".equals(listing.get("status"))) throw new ApiProblem(409,"LISTING_NOT_ACTIVE","판매가 중단되었습니다.");
        if(((Number)listing.get("listing_version")).longValue()!=expected)
            throw new ApiProblem(412,"PRICE_CHANGED","가격 또는 판매 글이 변경되었습니다. 상세를 다시 확인해 주세요.");
    }

    // 모든 페이지는 생성 시각+UUID로 정렬한다. 큰 offset이나 클라이언트 SQL 조각을 받지 않는다.
    private String cursor(String cursor,String alias,List<Object> args,int size) {
        if(size<1 || size>100) throw new ApiProblem(400,"INVALID_REQUEST","size는 1~100입니다.");
        if(cursor==null) return "";
        try {
            if(cursor.length()>200) throw new IllegalArgumentException();
            String[] parts=new String(Base64.getUrlDecoder().decode(cursor),StandardCharsets.UTF_8).split("\\|",-1);
            if(parts.length!=2) throw new IllegalArgumentException();
            OffsetDateTime time=OffsetDateTime.parse(parts[0]); UUID id=UUID.fromString(parts[1]);
            args.add(time); args.add(time); args.add(id);
            return " AND ("+alias+".created_at<? OR ("+alias+".created_at=? AND "+alias+".id<?))";
        } catch(IllegalArgumentException|java.time.DateTimeException e) {
            throw new ApiProblem(400,"INVALID_REQUEST","올바른 cursor를 입력해 주세요.");
        }
    }
    private Map<String,Object> page(List<Map<String,Object>> raw,int size) {
        var items=raw.stream().limit(size).map(this::view).toList();
        String next=null;
        if(raw.size()>size) {
            var last=items.getLast();
            next=Base64.getUrlEncoder().withoutPadding().encodeToString((last.get("createdAt")+"|"+last.get("id")).getBytes(StandardCharsets.UTF_8));
        }
        Map<String,Object> result=new LinkedHashMap<>(); result.put("items",items); result.put("nextCursor",next); return result;
    }

    public Object templates() { return rows("SELECT id,category,version,slot,name,rules FROM design_templates WHERE enabled=true ORDER BY id").stream().map(this::view).toList(); }

    @Transactional
    public Result createDesign(UUID account,CreateDesign input,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_DESIGN_CREATE",key,json.writeValueAsString(input),201,op->{
            UUID id=UUID.randomUUID();
            update("INSERT INTO designs(id,creator_player_id,title,description) VALUES(?,?,?,?)",id,actor,input.title().strip(),input.description()==null?"":input.description().strip());
            return view(row("SELECT * FROM designs WHERE id=?",id));
        });
    }

    @Transactional
    public Result uploadVersion(UUID account,UUID design,String templateId,byte[] artifact,byte[] preview,String key) {
        return uploadVersion(account,design,templateId,artifact,preview,null,key);
    }
    // hairStyle: 헤어(hair-v1) 그림이 맞춰진 머리 모양 · 겉면 그림은 머리 모양마다 펼친 자리가 달라서 함께 저장
    @Transactional
    public Result uploadVersion(UUID account,UUID design,String templateId,byte[] artifact,byte[] preview,String hairStyle,String key) {
        // 검사 실패는 DB에 저장하지 않는다. 사용자 제출 파일은 승인 전에는 제작자/관리자만 볼 수 있다.
        String checksum=files.validate(artifact);
        if(preview!=null && (preview.length<8 || preview.length>524288 || !png(preview)))
            throw new ApiProblem(422,"INVALID_PREVIEW","미리보기는 512KB 이하의 PNG만 등록할 수 있습니다.");
        boolean hair=HAIR_TEMPLATE.equals(templateId);
        if(hair && (preview==null || hairStyle==null || !customizations.validHairStyle(hairStyle)))
            throw new ApiProblem(422,"INVALID_HAIR_DESIGN","헤어 작품은 머리 겉면 그림과 머리 모양이 필요합니다.");
        String style=hair?hairStyle:null;
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_VERSION_UPLOAD",key,design+":"+templateId+":"+checksum+(style==null?"":":"+style),201,op->{
            row("SELECT id FROM designs WHERE id=? AND creator_player_id=? FOR UPDATE",design,actor);
            var template=row("SELECT id,category,rules FROM design_templates WHERE id=? AND enabled=true",templateId);
            if(exists("SELECT EXISTS(SELECT 1 FROM design_versions v JOIN design_templates t ON t.id=v.template_id WHERE v.design_id=? AND t.category<>?)",design,template.get("category")))
                throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE","같은 디자인의 카테고리는 변경할 수 없습니다.");
            files.compatible(artifact,json.readTree(template.get("rules").toString()));
            int number=db.sql("SELECT COALESCE(MAX(version_no),0)+1 FROM design_versions WHERE design_id=?").param(design).query(Integer.class).single();
            UUID id=UUID.randomUUID();
            update("INSERT INTO design_versions(id,design_id,version_no,template_id,artifact,checksum,scan_status,preview,hair_style) VALUES(?,?,?,?,?,?,'PASSED',?,?)",
                id,design,number,templateId,artifact,checksum,preview,style);
            return view(version(id,false));
        });
    }

    public Object designs(UUID account,String after,int size) {
        UUID actor=player(account,false); var args=new ArrayList<Object>(); args.add(actor);
        String filter=cursor(after,"d",args,size); args.add(size+1);
        var raw=rows("SELECT d.* FROM designs d WHERE creator_player_id=?"+filter+" ORDER BY d.created_at DESC,d.id DESC LIMIT ?",args.toArray());
        var result=page(raw,size);
        var items=new ArrayList<Map<String,Object>>();
        for(var design:raw.stream().limit(size).toList()) {
            var item=view(design);
            item.put("versions",rows(VERSION_SELECT+" WHERE v.design_id=? ORDER BY v.version_no DESC",design.get("id")).stream().map(this::view).toList());
            item.put("listings",rows(LISTING_SELECT+" WHERE d.id=? ORDER BY l.created_at DESC,l.id DESC",design.get("id")).stream().map(this::view).toList());
            items.add(item);
        }
        result.put("items",items); return result;
    }
    public Object designDrafts(UUID account,String after,int size) {
        UUID actor=player(account,false); var args=new ArrayList<Object>(); args.add(actor);
        String filter=cursor(after,"d",args,size); args.add(size+1);
        return page(rows("SELECT d.* FROM designs d WHERE creator_player_id=?"+filter+" ORDER BY d.created_at DESC,d.id DESC LIMIT ?",args.toArray()),size);
    }

    @Transactional
    public Result submit(UUID account,UUID design,UUID versionId,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_DESIGN_SUBMIT",key,design+":"+versionId,200,op->{
            row("SELECT id FROM designs WHERE id=? AND creator_player_id=?",design,actor);
            Map<String,Object> v;
            if(versionId==null) {
                UUID latest=db.sql("SELECT id FROM design_versions WHERE design_id=? ORDER BY version_no DESC LIMIT 1").param(design).query(UUID.class).optional()
                    .orElseThrow(()->new ApiProblem(409,"VERSION_REQUIRED","먼저 GLB 디자인 버전을 등록해 주세요."));
                v=version(latest,true);
            } else v=version(versionId,true);
            if(!design.equals(v.get("design_id"))) throw new ApiProblem(404,"NOT_FOUND","디자인 버전을 찾을 수 없습니다.");
            if(!Set.of("DRAFT","REJECTED").contains(v.get("moderation_status")))
                throw new ApiProblem(409,"INVALID_DESIGN_STATE","초안 또는 거절 상태만 검수에 제출할 수 있습니다.");
            update("UPDATE design_versions SET moderation_status='PENDING_REVIEW' WHERE id=?",v.get("id"));
            return view(version((UUID)v.get("id"),false));
        });
    }

    public Object listings(String query,Category category,String templateId,String after,int size) {
        if(query!=null && query.length()>100 || templateId!=null && templateId.length()>60)
            throw new ApiProblem(400,"INVALID_REQUEST","검색어는 100자, 템플릿 ID는 60자 이하입니다.");
        var args=new ArrayList<Object>(); String filter="";
        if(query!=null && !query.isBlank()) { filter+=" AND strpos(lower(d.title || ' ' || d.description),lower(?))>0"; args.add(query.strip()); }
        if(category!=null) { filter+=" AND t.category=?"; args.add(category.name()); }
        if(templateId!=null) { filter+=" AND t.id=?"; args.add(templateId); }
        filter+=cursor(after,"l",args,size); args.add(size+1);
        return page(rows(LISTING_SELECT+" WHERE l.status='ACTIVE' AND v.moderation_status='APPROVED' AND v.scan_status='PASSED' AND t.enabled=true"+filter+" ORDER BY l.created_at DESC,l.id DESC LIMIT ?",args.toArray()),size);
    }
    public Map<String,Object> listing(UUID id) { return view(row(LISTING_SELECT+" WHERE l.id=?",id)); }

    public Map<String,Object> listingDetail(UUID account,UUID id) {
        UUID actor=player(account,false); var l=listing(id);
        boolean publicListing="ACTIVE".equals(l.get("status")) && "APPROVED".equals(l.get("moderationStatus"));
        if(!publicListing && !actor.equals(l.get("sellerPlayerId")) && !exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,l.get("designVersionId")))
            throw new ApiProblem(404,"NOT_FOUND","판매 글을 찾을 수 없습니다.");
        return l;
    }

    @Transactional
    public Result list(UUID account,CreateListing input,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_LIST",key,json.writeValueAsString(input),201,op->{
            requireTrade();
            var v=version(input.designVersionId(),true);
            if(!actor.equals(v.get("creator_player_id"))) throw new ApiProblem(403,"NOT_CREATOR","제작자만 판매할 수 있습니다.");
            approved(v);
            if(exists("SELECT EXISTS(SELECT 1 FROM design_versions original JOIN retired_design_custody c ON c.resource_kind='DESIGN' AND c.resource_id=original.design_id WHERE original.checksum=? AND c.custodian_player_id<>?)",v.get("checksum"),actor))
                throw new ApiProblem(409,"DESIGN_NOT_SELLABLE","서버가 보관 중인 다른 주민의 디자인은 다시 판매할 수 없어요.");
            if(exists("SELECT EXISTS(SELECT 1 FROM market_listings WHERE design_version_id=? AND status='ACTIVE')",input.designVersionId()))
                throw new ApiProblem(409,"ALREADY_LISTED","이미 판매 중인 디자인 버전입니다.");
            UUID id=UUID.randomUUID();
            update("INSERT INTO market_listings(id,design_version_id,seller_player_id,price,status) VALUES(?,?,?,?,'ACTIVE')",id,input.designVersionId(),actor,input.price());
            return listing(id);
        });
    }

    @Transactional
    public Result changeListing(UUID account,UUID id,Long price,String ifMatch,String key) {
        long expected=match(ifMatch); UUID actor=player(account,true);
        return operations.execute(actor,price==null?"MARKET_CANCEL":"MARKET_PRICE",key,id+":"+expected+":"+price,200,op->{
            var original=row("SELECT * FROM market_listings WHERE id=? AND seller_player_id=?",id,actor);
            version((UUID)original.get("design_version_id"),true);
            var l=row("SELECT * FROM market_listings WHERE id=? FOR UPDATE",id); current(l,expected);
            if(price==null) update("UPDATE market_listings SET status='CANCELLED',cancelled_at=now(),listing_version=listing_version+1 WHERE id=?",id);
            else update("UPDATE market_listings SET price=?,listing_version=listing_version+1 WHERE id=?",price,id);
            return listing(id);
        });
    }

    @Transactional
    public Result purchase(UUID account,UUID id,String ifMatch,String key) {
        long expected=match(ifMatch); UUID actor=player(account,false);
        var original=row("SELECT seller_player_id,design_version_id FROM market_listings WHERE id=?",id);
        UUID seller=(UUID)original.get("seller_player_id");
        // 잔액 변경은 직렬화하되 검수 메일의 외래 키 확인은 막지 않는다.
        rows("SELECT id FROM players WHERE id IN (?,?) ORDER BY id FOR NO KEY UPDATE",actor,seller);
        return operations.execute(actor,"MARKET_BUY",key,id+":"+expected,201,op->{
                com.ssafy.seoulisland.loan.LoanPurchaseGuard.requireRepaid(db, actor);
                if (!seller.equals(row("SELECT seller_player_id FROM market_listings WHERE id=?",id).get("seller_player_id"))) throw new com.ssafy.seoulisland.mvp.ApiProblem(409,"LISTING_CHANGED","판매자가 변경됐어요. 판매 글을 다시 열어 주세요.");
            requireTrade();
            var v=version((UUID)original.get("design_version_id"),true);
            var l=row("SELECT * FROM market_listings WHERE id=? FOR UPDATE",id); current(l,expected); approved(v);
            if(actor.equals(seller)) throw new ApiProblem(409,"OWN_DESIGN","자신의 디자인은 구매할 수 없습니다.");
            if(exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,v.get("id")))
                throw new ApiProblem(409,"ALREADY_LICENSED","이미 구매한 디자인 버전입니다.");
            long price=((Number)l.get("price")).longValue(); long fee=price*feeBps/10000; long earnings=price-fee;
            long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(actor).query(Long.class).single();
            if(balance<price) throw new ApiProblem(422,"INSUFFICIENT_COIN","구매할 코인이 부족합니다.");
            long sellerBalance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(seller).query(Long.class).single();
            long sellerReceives=com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db,seller,com.ssafy.seoulisland.economy.CoinReasonType.MARKET_SELL,earnings);
            if(sellerBalance>Long.MAX_VALUE-sellerReceives) throw new ApiProblem(409,"WALLET_LIMIT","제작자 지갑의 잔액 한도를 초과합니다.");
            UUID trade=UUID.randomUUID(),license=UUID.randomUUID();
            update("""
                INSERT INTO market_trades(id,listing_id,design_version_id,buyer_player_id,seller_player_id,listing_version,
                    price,creator_earnings,platform_fee,fee_bps,business_operation_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """,trade,id,v.get("id"),actor,seller,expected,price,earnings,fee,feeBps,op);
            moveCoins(actor,-price,balance-price,"MARKET_BUY",trade,op);
            if(earnings>0) moveCoins(seller,earnings,sellerBalance+earnings,"MARKET_SELL",trade,op);
            long developmentBonus=ledger.creditDevelopmentBonus(seller,earnings,com.ssafy.seoulisland.economy.CoinReasonType.MARKET_SELL,trade,op);
            long paidEarnings=Math.addExact(earnings,developmentBonus);
            if(income!=null&&paidEarnings>0)
                income.record(seller,com.ssafy.seoulisland.economy.IncomeSource.MARKET,paidEarnings,paidEarnings,
                    com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS,java.time.Instant.now());
            if(fee>0) update("INSERT INTO platform_fee_transactions(id,trade_id,amount,business_operation_id) VALUES(?,?,?,?)",UUID.randomUUID(),trade,fee,op);
            update("INSERT INTO asset_licenses(id,trade_id,design_version_id,player_id) VALUES(?,?,?,?)",license,trade,v.get("id"),actor);
            // 📱 판 사람 메일함
            String buyer=db.sql("SELECT nickname FROM players WHERE id=?").param(actor).query(String.class).single(), title=String.valueOf(v.get("title"));
            mail.send(seller,com.ssafy.seoulisland.mail.MailService.Kind.MARKET_SOLD,"작품이 팔렸어요",
                buyer+"님이 '"+title+"'을(를) "+price+"냥에 샀어요. 수수료와 칭호 혜택을 반영해 "+paidEarnings+"냥이 들어왔어요.",
                Map.of("title",title,"buyer",buyer,"price",price,"earnings",paidEarnings,"developmentBonusCoins",developmentBonus),"market-sale:"+trade);
            return Map.of("tradeId",trade,"licenseId",license,"designVersionId",v.get("id"),"paidCoins",price,
                "creatorEarnings",paidEarnings,"developmentBonusCoins",developmentBonus,"platformFee",fee,"coinBalance",balance-price);
        });
    }
    /** 📱 작품 검수 결과를 만든 사람 메일함에 (자동 검수 MarketAutoReview 도 같이 씀) */
    public void reviewed(UUID creator,String title,String status,String reason,UUID versionId,Object op) {
        String[] say=switch(status) {
            case "APPROVED" -> new String[] {"작품이 거래소에 올라갔어요","'"+title+"' 검수가 끝나 지금부터 판매돼요."};
            case "REJECTED" -> new String[] {"작품이 반려됐어요","'"+title+"'을(를) 올리지 못했어요."+(reason==null||reason.isBlank()?"":" 사유: "+reason)+" 고쳐서 다시 올릴 수 있어요."};
            case "SUSPENDED" -> new String[] {"작품 판매가 멈췄어요","'"+title+"' 판매를 잠시 멈췄어요."+(reason==null||reason.isBlank()?"":" 사유: "+reason)};
            default -> null;
        };
        if(say==null) return;
        Map<String,Object> data=new java.util.LinkedHashMap<>();
        data.put("title",title); data.put("status",status); if(reason!=null&&!reason.isBlank()) data.put("reason",reason);
        mail.send(creator,com.ssafy.seoulisland.mail.MailService.Kind.DESIGN_REVIEWED,say[0],say[1],data,"design-review:"+versionId+":"+status+":"+(op==null?"auto":op));
    }

    private void moveCoins(UUID player,long delta,long balance,String reason,UUID trade,UUID op) {
        update("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?",balance,player);
        update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) VALUES(?,?,?,?,?,?,?,?)",
            UUID.randomUUID(),player,delta,balance,reason,trade,op,delta<0?"BUYER_DEBIT":"CREATOR_CREDIT");
    }

    /** 콘텐츠별 수입 원장 (없으면 건너뜀) */
    private com.ssafy.seoulisland.economy.IncomeFatigue income;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void incomeFatigue(com.ssafy.seoulisland.economy.IncomeFatigue income) { this.income = income; }

    public Object trades(UUID account,boolean sales,String after,int size) {
        UUID actor=player(account,false); var args=new ArrayList<Object>(); args.add(actor);
        String filter=cursor(after,"m",args,size); args.add(size+1);
        return page(rows("""
            SELECT m.id,m.listing_id,m.design_version_id,m.buyer_player_id,m.seller_player_id,m.price,m.creator_earnings,
                   m.platform_fee,m.fee_bps,m.created_at,d.title,v.template_id,bp.nickname AS buyer_nickname FROM market_trades m
            JOIN design_versions v ON v.id=m.design_version_id JOIN designs d ON d.id=v.design_id
            JOIN players bp ON bp.id=m.buyer_player_id WHERE
            """+(sales?" m.seller_player_id=?":" m.buyer_player_id=?")+filter+" ORDER BY m.created_at DESC,m.id DESC LIMIT ?",args.toArray()),size);
    }
    public Object earnings(UUID account) {
        UUID actor=player(account,false);
        return view(row("SELECT count(*) AS sale_count,COALESCE(sum(price),0) AS gross_coins,COALESCE(sum(creator_earnings),0) AS earned_coins,COALESCE(sum(platform_fee),0) AS platform_fees FROM market_trades WHERE seller_player_id=?",actor));
    }
    public Object licenses(UUID account,String after,int size) {
        UUID actor=player(account,false); var args=new ArrayList<Object>(); args.add(actor);
        String filter=cursor(after,"a",args,size); args.add(size+1);
        return page(rows("""
            SELECT a.id,a.trade_id,a.design_version_id,a.license_type,a.created_at,d.title,t.id AS template_id,t.category,t.slot,
                   (v.moderation_status='APPROVED' AND t.enabled=true) AS usable,(v.preview IS NOT NULL) AS has_preview,v.hair_style
            FROM asset_licenses a JOIN design_versions v ON v.id=a.design_version_id
            JOIN designs d ON d.id=v.design_id JOIN design_templates t ON t.id=v.template_id WHERE a.player_id=?
            """+filter+" ORDER BY a.created_at DESC,a.id DESC LIMIT ?",args.toArray()),size);
    }

    private static boolean png(byte[] b) {
        byte[] magic={(byte)0x89,'P','N','G',0x0D,0x0A,0x1A,0x0A};
        for(int i=0;i<magic.length;i++) if(b[i]!=magic[i]) return false;
        return true;
    }
    // 판매 중인 승인 버전의 그림은 로그인한 누구나 본다. 그 밖에는 GLB 와 같은 권한을 따른다.
    public byte[] preview(UUID account,UUID versionId) {
        UUID actor=player(account,false); var v=version(versionId,false);
        boolean listed="APPROVED".equals(v.get("moderation_status"))
            && exists("SELECT EXISTS(SELECT 1 FROM market_listings WHERE design_version_id=? AND status='ACTIVE')",versionId);
        boolean isAdmin=admins.isActiveAdmin(account);
        if(!listed && !actor.equals(v.get("creator_player_id")) && !isAdmin
                && !exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,versionId))
            throw new ApiProblem(404,"NOT_FOUND","미리보기를 찾을 수 없습니다.");
        var image=db.sql("SELECT preview FROM design_versions WHERE id=?").param(versionId).query(byte[].class).list();
        if(image.isEmpty() || image.getFirst()==null) throw new ApiProblem(404,"NOT_FOUND","미리보기가 없는 버전입니다.");
        return image.getFirst();
    }

    /** Runtime art is public only while an approved version is actually equipped. */
    public byte[] runtimePreview(UUID versionId) {
        var v=version(versionId,false);
        if(!"APPROVED".equals(v.get("moderation_status")) || !"PASSED".equals(v.get("scan_status"))
                || !Boolean.TRUE.equals(v.get("enabled"))
                || !exists("SELECT EXISTS(SELECT 1 FROM design_applications WHERE design_version_id=?)",versionId))
            throw new ApiProblem(404,"NOT_FOUND","현재 착용 중인 디자인이 아닙니다.");
        var image=db.sql("SELECT preview FROM design_versions WHERE id=?").param(versionId).query(byte[].class).list();
        if(image.isEmpty() || image.getFirst()==null) throw new ApiProblem(404,"NOT_FOUND","미리보기가 없는 버전입니다.");
        return image.getFirst();
    }

    public byte[] artifact(UUID account,UUID versionId) {
        UUID actor=player(account,false); var v=version(versionId,false);
        boolean isAdmin=admins.isActiveAdmin(account);
        if(!actor.equals(v.get("creator_player_id")) && !isAdmin) {
            if(!exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,versionId))
                throw new ApiProblem(403,"LICENSE_REQUIRED","사용권이 필요합니다.");
            approved(v);
        }
        return db.sql("SELECT artifact FROM design_versions WHERE id=?").param(versionId).query(byte[].class).single();
    }
    private Map<String,Object> target(UUID actor,String type,UUID id,boolean lock) {
        var target=row("SELECT a.id,a.template_id,t.category FROM design_targets a JOIN design_templates t ON t.id=a.template_id WHERE a.id=? AND a.player_id=?"+(lock?" FOR UPDATE OF a":""),id,actor);
        if(!target.get("category").equals(type)) throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE","대상 종류가 일치하지 않습니다.");
        return target;
    }
    public Object targets(UUID account,String after,int size) {
        UUID actor=player(account,false); var args=new ArrayList<Object>(); args.add(actor);
        String filter=cursor(after,"a",args,size); args.add(size+1);
        return page(rows("""
            SELECT a.id,a.template_id,a.created_at,t.category,t.slot,t.rules,
                x.design_version_id,x.applied_at,(v.moderation_status='APPROVED' AND t.enabled=true) AS design_usable
            FROM design_targets a JOIN design_templates t ON t.id=a.template_id
            LEFT JOIN design_applications x ON x.target_id=a.id LEFT JOIN design_versions v ON v.id=x.design_version_id
            WHERE a.player_id=?
            """+filter+" ORDER BY a.created_at DESC,a.id DESC LIMIT ?",args.toArray()),size);
    }
    @Transactional
    public Result apply(UUID account,String type,UUID targetId,UUID versionId,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,versionId==null?"MARKET_UNAPPLY":"MARKET_APPLY",key,type+":"+targetId+":"+versionId,200,op->{
            // 적용도 버전 -> 대상 순서로 잠근다. 검수 정지와 경합하면 한쪽 상태만 관찰한다.
            Map<String,Object> v=versionId==null?null:version(versionId,true);
            var target=target(actor,type,targetId,true);
            if("CHARACTER".equals(target.get("category")))
                throw new ApiProblem(409,"SLOT_API_REQUIRED","주민 외형은 revision을 확인하는 슬롯 API로 착용해 주세요.");
            if(v==null) update("DELETE FROM design_applications WHERE target_id=?",targetId);
            else {
                approved(v);
                if(!actor.equals(v.get("creator_player_id")) && !exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,versionId))
                    throw new ApiProblem(403,"LICENSE_REQUIRED","사용권이 필요합니다.");
                if(!target.get("template_id").equals(v.get("template_id"))) throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE","카테고리·템플릿 버전·슬롯이 일치해야 합니다.");
                update("INSERT INTO design_applications(target_id,player_id,design_version_id) VALUES(?,?,?) ON CONFLICT(target_id) DO UPDATE SET design_version_id=excluded.design_version_id,applied_at=now()",targetId,actor,versionId);
            }
            Map<String,Object> result=new LinkedHashMap<>(); result.put("targetId",targetId); result.put("designVersionId",versionId); return result;
        });
    }

    @Transactional
    public Result applySlot(UUID account,String rawSlot,UUID versionId,long expectedRevision,String rawShirt,String key) {
        String slot=rawSlot==null?"":rawSlot.toUpperCase(Locale.ROOT);
        String templateId=SLOT_TEMPLATES.get(slot);
        if(templateId==null) throw new ApiProblem(400,"INVALID_SLOT","현재는 TOP · HAIR 슬롯만 지원합니다.");
        boolean hair="HAIR".equals(slot);
        String shirt=hair?null:rawShirt; // 바탕색은 상의 그림에만
        UUID actor=player(account,true);
        return operations.execute(actor,versionId==null?"RESIDENT_DESIGN_UNEQUIP":"RESIDENT_DESIGN_EQUIP",key,
                slot+":"+versionId+":"+expectedRevision+":"+shirt,200,operation->{
            update("INSERT INTO player_customization(player_id) VALUES (?) ON CONFLICT DO NOTHING",actor);
            var customization=row("SELECT revision,base_look::text AS base_look FROM player_customization WHERE player_id=? FOR UPDATE",actor);
            long current=((Number)customization.get("revision")).longValue();
            if(current!=expectedRevision) throw new ApiProblem(409,"CUSTOMIZATION_CHANGED","외형이 다른 곳에서 변경되었습니다. 다시 불러와 주세요.");
            JsonNode base=json.readTree((String)customization.get("base_look"));
            if(base.isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
            if(!"human".equals(base.path("type").asString())) throw new ApiProblem(422,"HUMAN_ONLY",hair?"그린 헤어는 사람형 주민만 쓸 수 있습니다.":"그린 상의는 사람형 주민만 입을 수 있습니다.");

            UUID targetId=db.sql("SELECT id FROM design_targets WHERE player_id=? AND slot=? FOR UPDATE")
                    .params(actor,slot).query(UUID.class).optional().orElseGet(()->{
                        UUID created=UUID.randomUUID();
                        update("INSERT INTO design_targets(id,player_id,template_id,slot,character_type) VALUES(?,?,?,?,'human')",created,actor,templateId,slot);
                        return created;
                    });
            UUID applied=db.sql("SELECT design_version_id FROM design_applications WHERE target_id=?")
                    .param(targetId).query(UUID.class).optional().orElse(null);
            String normalizedShirt=shirt==null?null:shirt.toUpperCase(Locale.ROOT);
            boolean sameShirt=normalizedShirt==null || normalizedShirt.equals(base.path("shirt").asString().toUpperCase(Locale.ROOT));
            boolean drawn=hair?base.has("drawnHair"):base.has("drawnTop");
            if(Objects.equals(applied,versionId) && sameShirt && !drawn) return customizations.viewForPlayer(actor);

            if(versionId==null) update("DELETE FROM design_applications WHERE target_id=?",targetId);
            else {
                Map<String,Object> v=version(versionId,true);
                approved(v);
                if(!templateId.equals(v.get("template_id")) || !Boolean.TRUE.equals(v.get("has_preview")) || hair && v.get("hair_style")==null)
                    throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE",hair?"머리 겉면 그림이 있는 헤어 작품만 쓸 수 있습니다.":"앞판 이미지가 있는 사람형 상의만 착용할 수 있습니다.");
                if(!actor.equals(v.get("creator_player_id")) && !exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,versionId))
                    throw new ApiProblem(403,"LICENSE_REQUIRED","사용권이 필요합니다.");
                update("INSERT INTO design_applications(target_id,player_id,design_version_id) VALUES(?,?,?) ON CONFLICT(target_id) DO UPDATE SET design_version_id=excluded.design_version_id,applied_at=now()",targetId,actor,versionId);
                if(hair) // 헤어 작품은 머리 자리 → 미용실 헤어 · 직접 그린 헤어는 벗고, 그림이 맞춰진 머리 모양으로 바꿈
                    update("UPDATE player_customization SET equipped=equipped-'hairItem',base_look=jsonb_set(base_look-'drawnHair'-'drawnHairMode','{hairStyle}',to_jsonb(CAST(? AS text))) WHERE player_id=?",v.get("hair_style"),actor);
                // 그린 상의는 상의 자리 → 상의 · 하의를 함께 차지하던 한벌옷은 벗음 (CustomizationService.exclusive 와 같은 규칙)
                else update("UPDATE player_customization SET equipped=equipped-'onepiece',base_look=base_look-'drawnTop'-'drawnTopMode' WHERE player_id=?",actor);
            }
            if(versionId!=null && shirt!=null)
                update("UPDATE player_customization SET base_look=jsonb_set(base_look,'{shirt}',to_jsonb(CAST(? AS text))),revision=revision+1,updated_at=now() WHERE player_id=?",normalizedShirt,actor);
            else update("UPDATE player_customization SET revision=revision+1,updated_at=now() WHERE player_id=?",actor);
            return customizations.viewForPlayer(actor);
        });
    }
    @Transactional
    public Result provision(UUID account,UUID owner,String templateId,String rawReason,String key) {
        UUID actor=player(account,true);
        String reason=AdminReason.require(rawReason);
        return operations.execute(actor,"MARKET_PROVISION",key,owner+":"+templateId,201,op->{
            row("SELECT id FROM players WHERE id=?",owner);
            var template=row("SELECT id,category,slot FROM design_templates WHERE id=? AND enabled=true",templateId);
            if("CHARACTER".equals(template.get("category")))
                throw new ApiProblem(409,"SLOT_API_REQUIRED","주민 외형 대상은 최초 착용 시 자동으로 만들어집니다.");
            UUID id=UUID.randomUUID(); update("INSERT INTO design_targets(id,player_id,template_id,slot,character_type) VALUES(?,?,?,?,'any')",id,owner,templateId,template.get("slot"));
            audit.record(actor,"DESIGN_TARGET_PROVISION","PLAYER",owner,reason,Map.of("templateId",templateId,"targetId",id));
            return Map.of("id",id,"playerId",owner,"templateId",templateId);
        });
    }

    @Transactional
    public Result report(UUID account,Report input,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_REPORT",key,json.writeValueAsString(input),201,op->{
            var v=version(input.designVersionId(),true);
            boolean visible=actor.equals(v.get("creator_player_id")) || exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,input.designVersionId())
                || exists("SELECT EXISTS(SELECT 1 FROM market_listings WHERE design_version_id=? AND status='ACTIVE')",input.designVersionId());
            if(!visible) throw new ApiProblem(404,"NOT_FOUND","공개되거나 구매한 디자인만 신고할 수 있습니다.");
            String status=String.valueOf(v.get("moderation_status"));
            if(!"APPROVED".equals(status))
                throw new ApiProblem(409,"CONTENT_NOT_USABLE","이미 사용 중지되었거나 검토 중인 콘텐츠입니다.");
            UUID id=UUID.randomUUID(); update("INSERT INTO content_reports(id,reporter_player_id,design_version_id,reason) VALUES(?,?,?,?)",id,actor,input.designVersionId(),input.reason().strip());
            status="SUSPENDED";
            update("UPDATE design_versions SET moderation_status='SUSPENDED' WHERE id=?",input.designVersionId());
            // 공개 목록과 구매 요청의 ETag를 즉시 무효화한다. 기존 적용도 조회 시 APPROVED가 아니면 렌더링되지 않는다.
            update("UPDATE market_listings SET listing_version=listing_version+1 WHERE design_version_id=? AND status='ACTIVE'",input.designVersionId());
            reviewed((UUID)v.get("creator_player_id"),String.valueOf(v.get("title")),status,
                "콘텐츠 신고가 접수되어 관리자 검토 전까지 사용이 중지되었습니다.",input.designVersionId(),op);
            return Map.of("id",id,"status","OPEN","contentStatus",status);
        });
    }
    public Object reports(UUID account,String after,int size) {
        var args=new ArrayList<Object>(); String filter=cursor(after,"r",args,size); args.add(size+1);
        return page(rows("SELECT r.* FROM content_reports r WHERE true"+filter+" ORDER BY r.created_at DESC,r.id DESC LIMIT ?",args.toArray()),size);
    }
    public Object reviewQueue(UUID account,String after,int size) {
        var args=new ArrayList<Object>(); String filter=cursor(after,"v",args,size); args.add(size+1);
        return page(rows(VERSION_SELECT+" WHERE v.moderation_status='PENDING_REVIEW'"+filter+" ORDER BY v.created_at DESC,v.id DESC LIMIT ?",args.toArray()),size);
    }
    @Transactional
    public Result moderate(UUID account,UUID versionId,Moderate input,String key) {
        UUID actor=player(account,true);
        AdminReason.require(input.reason());
        return operations.execute(actor,"MARKET_MODERATE",key,versionId+":"+json.writeValueAsString(input),200,op->{
            var v=version(versionId,true); String before=(String)v.get("moderation_status"); String next=input.status().name();
            if(actor.equals(v.get("creator_player_id"))) throw new ApiProblem(403,"SELF_REVIEW_DENIED","자신의 디자인을 검수할 수 없습니다.");
            boolean valid=switch(input.status()) {
                case APPROVED -> Set.of("PENDING_REVIEW","SUSPENDED").contains(before);
                case REJECTED -> before.equals("PENDING_REVIEW");
                // 신고 접수 시 이미 SUSPENDED다. 관리자는 같은 상태로 확정하며 신고를 닫는다.
                case SUSPENDED -> before.equals("APPROVED") || before.equals("SUSPENDED") && input.reportId()!=null;
            };
            if(!valid) throw new ApiProblem(409,"INVALID_DESIGN_STATE","허용되지 않은 검수 상태 변경입니다.");
            if(input.reportId()!=null) row("SELECT id FROM content_reports WHERE id=? AND design_version_id=? FOR UPDATE",input.reportId(),versionId);
            update("INSERT INTO design_moderations(id,design_version_id,moderator_player_id,previous_status,new_status,reason,report_id) VALUES(?,?,?,?,?,?,?)",
                UUID.randomUUID(),versionId,actor,before,next,input.reason().strip(),input.reportId());
            if(!before.equals(next)) {
                update("UPDATE design_versions SET moderation_status=? WHERE id=?",next,versionId);
                reviewed((UUID)v.get("creator_player_id"),String.valueOf(v.get("title")),next,input.reason().strip(),versionId,op);
            }
            if(input.reportId()!=null) update("UPDATE content_reports SET status='RESOLVED' WHERE id=?",input.reportId());
            audit.record(actor,"DESIGN_MODERATE","DESIGN_VERSION",versionId,input.reason().strip(),Map.of("from",before,"to",next,
                "before",Map.of("status",before),"after",Map.of("status",next)));
            // ETag도 갱신해 정지/복원 중의 오래된 결제를 막는다.
            update("UPDATE market_listings SET listing_version=listing_version+1 WHERE design_version_id=? AND status='ACTIVE'",versionId);
            return view(version(versionId,false));
        });
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Object metrics(UUID account) {
        return Map.of("economy",view(row("""
            SELECT count(*) AS trades,COALESCE(sum(price),0) AS spent_coins,COALESCE(sum(creator_earnings),0) AS creator_earnings,
                COALESCE(sum(platform_fee),0) AS platform_fees FROM market_trades
            """)),"integrity",view(row("""
            SELECT count(*) AS inconsistent_trades FROM market_trades t WHERE
              NOT EXISTS(SELECT 1 FROM asset_licenses a WHERE a.trade_id=t.id AND a.player_id=t.buyer_player_id AND a.design_version_id=t.design_version_id)
              OR COALESCE((SELECT sum(c.amount) FROM coin_transactions c WHERE c.reason_id=t.id AND c.player_id=t.buyer_player_id AND c.reason_type='MARKET_BUY'),0)<>-t.price
              OR COALESCE((SELECT sum(c.amount) FROM coin_transactions c WHERE c.reason_id=t.id AND c.player_id=t.seller_player_id AND c.reason_type='MARKET_SELL'),0)<>t.creator_earnings
              OR COALESCE((SELECT sum(f.amount) FROM platform_fee_transactions f WHERE f.trade_id=t.id),0)<>t.platform_fee
            """)),"operations",rows("""
            SELECT operation_type,count(*) AS completed_count,avg(extract(epoch FROM (completed_at-created_at))*1000) AS average_ms
            FROM business_operations WHERE operation_type LIKE 'MARKET_%' AND status='COMMITTED' GROUP BY operation_type ORDER BY operation_type
            """).stream().map(this::view).toList());
    }
}
