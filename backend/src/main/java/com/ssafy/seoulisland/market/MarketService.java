package com.ssafy.seoulisland.market;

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
    private static final String VERSION_SELECT="""
        SELECT v.id,v.design_id,v.version_no,v.template_id,v.checksum,v.scan_status,v.moderation_status,v.created_at,
               d.creator_player_id,d.title,d.description,t.category,t.version AS template_version,t.slot,t.enabled
        FROM design_versions v JOIN designs d ON d.id=v.design_id JOIN design_templates t ON t.id=v.template_id
        """;
    private static final String LISTING_SELECT="""
        SELECT l.id,l.design_version_id,l.seller_player_id,l.price,l.listing_version,l.status,l.created_at,
               d.title,d.description,p.nickname AS creator_nickname,t.category,t.id AS template_id,t.slot,
               v.checksum,v.moderation_status
        FROM market_listings l JOIN design_versions v ON v.id=l.design_version_id
        JOIN designs d ON d.id=v.design_id JOIN design_templates t ON t.id=v.template_id
        JOIN players p ON p.id=l.seller_player_id
        """;

    public MarketService(JdbcClient db,JsonMapper json,BusinessOperations operations,GlbValidator files,
                         @Value("${app.market.fee-bps:500}") int feeBps) {
        if (feeBps<0 || feeBps>10000) throw new IllegalArgumentException("market fee-bps must be 0..10000");
        this.db=db; this.json=json; this.operations=operations; this.files=files; this.feeBps=feeBps;
    }

    private Map<String,Object> row(String sql,Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
            .orElseThrow(()->new ApiProblem(404,"NOT_FOUND","대상을 찾을 수 없습니다."));
    }
    private List<Map<String,Object>> rows(String sql,Object... args) { return db.sql(sql).params(args).query().listOfRows(); }
    private boolean exists(String sql,Object... args) { return db.sql(sql).params(args).query(Boolean.class).single(); }
    private void update(String sql,Object... args) { db.sql(sql).params(args).update(); }
    private UUID player(UUID account,boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?"+(lock?" FOR UPDATE":""))
            .param(account).query(UUID.class).optional().orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
    }
    private void admin(UUID account) {
        if (!exists("SELECT EXISTS(SELECT 1 FROM accounts WHERE id=? AND role='ADMIN' AND status='ACTIVE')",account))
            throw new ApiProblem(403,"ADMIN_REQUIRED","관리자 권한이 필요합니다.");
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
    public Result uploadVersion(UUID account,UUID design,String templateId,byte[] artifact,String key) {
        // 검사 실패는 DB에 저장하지 않는다. 사용자 제출 파일은 승인 전에는 제작자/관리자만 볼 수 있다.
        String checksum=files.validate(artifact);
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_VERSION_UPLOAD",key,design+":"+templateId+":"+checksum,201,op->{
            row("SELECT id FROM designs WHERE id=? AND creator_player_id=? FOR UPDATE",design,actor);
            var template=row("SELECT id,category,rules FROM design_templates WHERE id=? AND enabled=true",templateId);
            if(exists("SELECT EXISTS(SELECT 1 FROM design_versions v JOIN design_templates t ON t.id=v.template_id WHERE v.design_id=? AND t.category<>?)",design,template.get("category")))
                throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE","같은 디자인의 카테고리는 변경할 수 없습니다.");
            files.compatible(artifact,json.readTree(template.get("rules").toString()));
            int number=db.sql("SELECT COALESCE(MAX(version_no),0)+1 FROM design_versions WHERE design_id=?").param(design).query(Integer.class).single();
            UUID id=UUID.randomUUID();
            update("INSERT INTO design_versions(id,design_id,version_no,template_id,artifact,checksum,scan_status) VALUES(?,?,?,?,?,?,'PASSED')",
                id,design,number,templateId,artifact,checksum);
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

    public byte[] artifact(UUID account,UUID versionId) {
        UUID actor=player(account,false); var v=version(versionId,false);
        boolean isAdmin=exists("SELECT EXISTS(SELECT 1 FROM accounts WHERE id=? AND role='ADMIN' AND status='ACTIVE')",account);
        if(!actor.equals(v.get("creator_player_id")) && !isAdmin) {
            if(!exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,versionId))
                throw new ApiProblem(403,"LICENSE_REQUIRED","사용권이 필요합니다.");
            approved(v);
        }
        return db.sql("SELECT artifact FROM design_versions WHERE id=?").param(versionId).query(byte[].class).single();
    }
    @Transactional
    public Result report(UUID account,Report input,String key) {
        UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_REPORT",key,json.writeValueAsString(input),201,op->{
            var v=version(input.designVersionId(),false);
            boolean visible=actor.equals(v.get("creator_player_id")) || exists("SELECT EXISTS(SELECT 1 FROM asset_licenses WHERE player_id=? AND design_version_id=?)",actor,input.designVersionId())
                || exists("SELECT EXISTS(SELECT 1 FROM market_listings WHERE design_version_id=? AND status='ACTIVE')",input.designVersionId());
            if(!visible) throw new ApiProblem(404,"NOT_FOUND","공개되거나 구매한 디자인만 신고할 수 있습니다.");
            UUID id=UUID.randomUUID(); update("INSERT INTO content_reports(id,reporter_player_id,design_version_id,reason) VALUES(?,?,?,?)",id,actor,input.designVersionId(),input.reason().strip());
            return Map.of("id",id,"status","OPEN");
        });
    }
    public Object reports(UUID account,String after,int size) {
        admin(account); var args=new ArrayList<Object>(); String filter=cursor(after,"r",args,size); args.add(size+1);
        return page(rows("SELECT r.* FROM content_reports r WHERE true"+filter+" ORDER BY r.created_at DESC,r.id DESC LIMIT ?",args.toArray()),size);
    }
    public Object reviewQueue(UUID account,String after,int size) {
        admin(account); var args=new ArrayList<Object>(); String filter=cursor(after,"v",args,size); args.add(size+1);
        return page(rows(VERSION_SELECT+" WHERE v.moderation_status='PENDING_REVIEW'"+filter+" ORDER BY v.created_at DESC,v.id DESC LIMIT ?",args.toArray()),size);
    }
    @Transactional
    public Result moderate(UUID account,UUID versionId,Moderate input,String key) {
        admin(account); UUID actor=player(account,true);
        return operations.execute(actor,"MARKET_MODERATE",key,versionId+":"+json.writeValueAsString(input),200,op->{
            var v=version(versionId,true); String before=(String)v.get("moderation_status"); String next=input.status().name();
            if(actor.equals(v.get("creator_player_id"))) throw new ApiProblem(403,"SELF_REVIEW_DENIED","자신의 디자인을 검수할 수 없습니다.");
            boolean valid=switch(input.status()) {
                case APPROVED -> Set.of("PENDING_REVIEW","SUSPENDED").contains(before);
                case REJECTED -> before.equals("PENDING_REVIEW");
                case SUSPENDED -> before.equals("APPROVED");
            };
            if(!valid) throw new ApiProblem(409,"INVALID_DESIGN_STATE","허용되지 않은 검수 상태 변경입니다.");
            if(input.reportId()!=null) row("SELECT id FROM content_reports WHERE id=? AND design_version_id=? FOR UPDATE",input.reportId(),versionId);
            update("INSERT INTO design_moderations(id,design_version_id,moderator_player_id,previous_status,new_status,reason,report_id) VALUES(?,?,?,?,?,?,?)",
                UUID.randomUUID(),versionId,actor,before,next,input.reason().strip(),input.reportId());
            update("UPDATE design_versions SET moderation_status=? WHERE id=?",next,versionId);
            if(input.reportId()!=null) update("UPDATE content_reports SET status='RESOLVED' WHERE id=?",input.reportId());
            // ETag도 갱신해 정지/복원 중의 오래된 결제를 막는다.
            update("UPDATE market_listings SET listing_version=listing_version+1 WHERE design_version_id=? AND status='ACTIVE'",versionId);
            return view(version(versionId,false));
        });
    }
}
