package com.ssafy.seoulisland.mvp;

import java.util.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.function.Function;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.ssafy.seoulisland.mvp.ApiProblem;

@Service
@Transactional
public class CustomizationService {
    private final JdbcClient db;
    private final JsonMapper json;
    private final CustomizationCatalog catalog;
    public CustomizationService(JdbcClient db, JsonMapper json, CustomizationCatalog catalog) {
        this.db=db; this.json=json; this.catalog=catalog;
    }
    private UUID player(UUID account) {
        UUID p=db.sql("SELECT id FROM players WHERE account_id=? FOR UPDATE").param(account).query(UUID.class).optional()
            .orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","로그인이 필요합니다."));
        db.sql("INSERT INTO player_customization(player_id) VALUES (?) ON CONFLICT DO NOTHING").param(p).update();
        return p;
    }
    private JsonNode column(UUID p,String name) {
        return json.readTree(db.sql("SELECT "+name+"::text FROM player_customization WHERE player_id=?").param(p).query(String.class).single());
    }
    private Map<String,Integer> stock(UUID p) {
        Map<String,Integer> result=new LinkedHashMap<>();
        db.sql("SELECT item_code,quantity FROM customization_stock WHERE player_id=? ORDER BY item_code").param(p)
            .query((rs,n)-> { result.put(rs.getString(1),rs.getInt(2)); return 0; }).list();
        return result;
    }
    private Map<String,Object> view(UUID p) {
        var base=column(p,"base_look"); var equipped=column(p,"equipped"); var look=json.createObjectNode();
        base.properties().forEach(e->look.set(e.getKey(),e.getValue()));
        equipped.properties().forEach(e->{
            var item=catalog.item(e.getValue().asText());
            if (item.has("patch")) item.path("patch").properties().forEach(v->look.set(v.getKey(),v.getValue()));
            look.put(e.getKey(),e.getValue().asText());
        });
        return Map.of("look",look,"configured",!base.isEmpty(),"equipped",equipped,"inventory",stock(p),"house",column(p,"house"),
            "revision",db.sql("SELECT revision FROM player_customization WHERE player_id=?").param(p).query(Long.class).single(),
            "coins",db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single());
    }
    private void update(UUID p,String column,Object value) {
        db.sql("UPDATE player_customization SET "+column+"=CAST(? AS jsonb),revision=revision+1,updated_at=now() WHERE player_id=?")
            .params(json.writeValueAsString(value),p).update();
    }
    private JsonNode canonical(JsonNode node) {
        if(node.isObject()) {
            var result=json.createObjectNode(); var entries=new TreeMap<String,JsonNode>();
            node.properties().forEach(e->entries.put(e.getKey(),e.getValue())); entries.forEach((k,v)->result.set(k,canonical(v))); return result;
        }
        if(node.isArray()) { var result=json.createArrayNode(); node.forEach(v->result.add(canonical(v))); return result; }
        return node;
    }
    private Object once(UUID p,String type,String key,Object request,Function<UUID,Object> action) {
        if(key==null || !key.matches("[A-Za-z0-9_.:-]{1,100}")) throw new ApiProblem(400,"INVALID_IDEMPOTENCY_KEY","요청 키가 필요합니다.");
        String hash;
        try { hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(canonical(json.valueToTree(request))).getBytes(StandardCharsets.UTF_8))); }
        catch(java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        var old=db.sql("SELECT request_hash,response_body_json::text AS body FROM business_operations WHERE actor_player_id=? AND operation_type=? AND idempotency_key=?")
            .params(p,type,key).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional();
        if(old.isPresent()) {
            if(!hash.equals(old.get().get("request_hash"))) throw new ApiProblem(409,"IDEMPOTENCY_KEY_REUSED","요청 키를 다른 내용에 사용할 수 없습니다.");
            return json.readTree((String)old.get().get("body"));
        }
        UUID operation=UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES(?,?,?,?,?,'STARTED')")
            .params(operation,p,type,key,hash).update();
        Object result=action.apply(operation);
        db.sql("UPDATE business_operations SET status='COMMITTED',response_status=200,response_body_json=CAST(? AS jsonb),completed_at=now() WHERE id=?")
            .params(json.writeValueAsString(result),operation).update();
        return result;
    }
    public Object state(UUID account) { return view(player(account)); }
    public Object initialize(UUID account,Map<String,Object> supplied) {
        UUID p=player(account);
        if(!column(p,"base_look").isEmpty()) return view(p);
        Set<String> types=Set.of("human","bunny","cat","bear","dog","squirrel","sheep","deer");
        if(!types.contains(String.valueOf(supplied.get("type")))) throw new ApiProblem(400,"INVALID_LOOK","캐릭터 종류가 올바르지 않습니다.");
        Map<String,Object> base=new LinkedHashMap<>(); base.put("type",supplied.get("type"));
        base.put("gender","f".equals(supplied.get("gender"))?"f":"m");
        for(String k:List.of("skin","hair","fur","shirt","pants","ribbon")) {
            Object v=supplied.get(k); if(v instanceof String s && s.matches("#[0-9a-fA-F]{6}")) base.put(k,v);
        }
        base.put("top","tee"); base.put("bottom","pants"); base.put("hat","none"); base.put("acc","none");
        base.put("faceAcc","none"); base.put("backAcc","none"); base.put("hairItem","none"); base.put("faceItem","none");
        base.put("hairStyle","f".equals(base.get("gender"))?"bob":"short");
        base.put("eyes","dot");base.put("mouth","small");base.put("brows","none");base.put("cheek","blush");
        update(p,"base_look",base); return view(p);
    }
    public Object purchase(UUID account,String id,int count,String key) {
        UUID p=player(account); var item=catalog.item(id);
        if(count<1 || count>20) throw new ApiProblem(400,"INVALID_COUNT","구매 수량은 1~20개입니다.");
        boolean furniture="furniture".equals(item.path("kind").asText());
        if(!furniture && count!=1) throw new ApiProblem(400,"INVALID_COUNT","치장 아이템은 한 개만 소유할 수 있습니다.");
        return once(p,"CUSTOMIZATION_BUY",key,Map.of("itemId",id,"count",count),operation->{
            if(!furniture && stock(p).containsKey(id)) return view(p);
            long cost=item.path("price").asLong()*count;
            int changed=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? AND coin_balance>=?").params(cost,p,cost).update();
            if(changed!=1) throw new ApiProblem(422,"INSUFFICIENT_COINS","벨이 모자라요.");
            db.sql("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,?) ON CONFLICT(player_id,item_code) DO UPDATE SET quantity=customization_stock.quantity+EXCLUDED.quantity").params(p,id,count).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) SELECT ?,id,?,coin_balance,'SHOP_PURCHASE',?,?,'PRIMARY' FROM players WHERE id=?")
                .params(UUID.randomUUID(),-cost,operation,operation,p).update();
            return view(p);
        });
    }
    public Object equip(UUID account,String slot,String id,String key) {
        UUID p=player(account);
        if(!Set.of("top","hat","faceAcc","backAcc","hairItem","faceItem").contains(slot)) throw new ApiProblem(400,"INVALID_SLOT","지원하지 않는 장착 부위입니다.");
        return once(p,"CUSTOMIZATION_EQUIP",key,Map.of("slot",slot,"itemId",id),operation->{
            if(column(p,"base_look").isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped");
            if("none".equals(id) || ("top".equals(slot) && "tee".equals(id))) equipped.remove(slot);
            else {
                var item=catalog.item(id);
                if(!slot.equals(item.path("slot").asText()) || !stock(p).containsKey(id)) throw new ApiProblem(422,"NOT_OWNED","보유한 아이템만 맞는 부위에 장착할 수 있습니다.");
                if(slot.equals("hairItem") && !column(p,"base_look").path("type").asText().equals("human")) throw new ApiProblem(422,"HUMAN_ONLY","헤어는 사람 캐릭터 전용입니다.");
                equipped.put(slot,id);
            }
            update(p,"equipped",equipped);return view(p);
        });
    }
    public Object house(UUID account,JsonNode items,long revision,String key) {
        UUID p=player(account);
        return once(p,"CUSTOMIZATION_HOUSE",key,Map.of("items",items,"revision",revision),operation->{
            long current=db.sql("SELECT revision FROM player_customization WHERE player_id=?").param(p).query(Long.class).single();
            if(current!=revision) throw new ApiProblem(409,"LAYOUT_CHANGED","저장 상태가 바뀌었어요. 다시 불러온 뒤 배치해 주세요.");
            validateLayout(items,stock(p)); update(p,"house",items);return view(p);
        });
    }
    public void validateLayout(JsonNode items,Map<String,Integer> stock) {
        if(!items.isArray() || items.size()>100) throw new ApiProblem(400,"INVALID_LAYOUT","가구는 최대 100개까지 배치할 수 있습니다.");
        Map<String,Integer> used=new HashMap<>(); List<double[]> boxes=new ArrayList<>();
        // Built-in wardrobe and entrance must remain accessible.
        boxes.add(new double[]{-4.25,-2.75,-3.6,-2.7}); boxes.add(new double[]{-0.9,0.9,2.5,3.6});
        for(var h:items) {
            String id=h.path("itemId").asText(); var item=catalog.item(id);
            if(!item.path("kind").asText().equals("furniture") || used.merge(id,1,Integer::sum)>stock.getOrDefault(id,0)) throw new ApiProblem(422,"NOT_OWNED","보유 수량보다 많이 배치할 수 없습니다.");
            if(!h.path("x").isNumber() || !h.path("z").isNumber() || !h.path("rot").isIntegralNumber()) throw new ApiProblem(400,"INVALID_LAYOUT","위치와 방향이 올바르지 않습니다.");
            double x=h.path("x").asDouble(), z=h.path("z").asDouble(); int rot=h.path("rot").asInt();
            if(!Double.isFinite(x)||!Double.isFinite(z)||rot<0||rot>3||Math.abs(x*2-Math.rint(x*2))>0.0001||Math.abs(z*2-Math.rint(z*2))>0.0001) throw new ApiProblem(400,"INVALID_LAYOUT","반 칸 격자와 90도 회전만 사용할 수 있습니다.");
            double w=item.path("size").path(rot%2==0?0:1).asDouble()/2,d=item.path("size").path(rot%2==0?1:0).asDouble()/2;
            double[] b={x-w,x+w,z-d,z+d};
            if(b[0]<-4.6||b[1]>4.6||b[2]<-3.6||b[3]>3.6) throw new ApiProblem(422,"OUTSIDE_ROOM","가구가 방 밖으로 나갑니다.");
            for(var other:boxes) if(b[0]<other[1]-0.001&&b[1]>other[0]+0.001&&b[2]<other[3]-0.001&&b[3]>other[2]+0.001) throw new ApiProblem(422,"FURNITURE_OVERLAP","가구가 겹치거나 출입구를 막습니다.");
            boxes.add(b);
        }
    }
}
