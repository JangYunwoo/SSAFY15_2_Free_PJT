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
    private final com.ssafy.seoulisland.shop.ItemCatalog shapes; // 얼굴 부위 · 머리 모양 목록 (shared/items.json)
    public CustomizationService(JdbcClient db, JsonMapper json, CustomizationCatalog catalog, com.ssafy.seoulisland.shop.ItemCatalog shapes) {
        this.db=db; this.json=json; this.catalog=catalog; this.shapes=shapes;
    }
    static final int MAX_OUTFITS=10;
    private static final java.util.regex.Pattern HEX=java.util.regex.Pattern.compile("#[0-9a-fA-F]{6}");
    private static final java.util.regex.Pattern PNG_DATA=java.util.regex.Pattern.compile("^data:image/png;base64,([A-Za-z0-9+/=]+)$");
    private static final Set<String> FACE=Set.of("eyes","mouth","brows","cheek"), COLORS=Set.of("skin","fur","hair","shoe","pants");
    /** 옷 부위 (겹쳐 입기 · 안 → 밖: 스타킹 → 양말 → 하의 → 신발 · 하의 → 벨트 → 상의 → 목 소품 → 니트 → 아우터 → 등 소품 · 가방 · 손 소품) · 한벌옷은 상의 · 하의와 함께 입지 않는다 · 벨트는 한벌옷 · 코스튬 · 멜빵을 입으면 그리지만 않고 그대로 둔다 */
    private static final List<String> OUTFIT_SLOTS=List.of("top","bottom","belt","onepiece","knit","outer","neckAcc","hat","faceAcc","faceDeco","backAcc","stocking","socks","shoes","bag","handAcc");
    /** 전신 코스튬(아이템 costume: true · 한벌옷 부위)을 입으면 함께 벗는 부위 (니트 포함) · 이 중 하나를 입으면 코스튬을 벗는다 */
    private static final Set<String> COSTUME_CLEARS=Set.of("top","bottom","knit","outer","hat","socks","shoes");
    /** 벗으면 돌아가는 기본 옷 (기본 티셔츠 · 기본 청바지) → equipped 에는 남기지 않는다 */
    private static final Map<String,String> BARE=Map.of("top","tee","bottom","pants");
    /** 성형외과 눈썹 · 눈 · 코 · 입 · 볼은 따로 장착 · 옷장에서 기본 눈썹 · 눈 · 입 · 볼을 고르면 그 부위 아이템만 벗는다 */
    private static final Map<String,String> FACE_ITEM=Map.of("brows","browItem","eyes","eyeItem","mouth","mouthItem","cheek","cheekItem");
    private static final Set<String> SLOTS=Set.of("top","bottom","belt","onepiece","knit","outer","neckAcc","hat","faceAcc","faceDeco","backAcc","stocking","socks","shoes","bag","handAcc","hairItem","browItem","eyeItem","noseItem","mouthItem","cheekItem");
    private static boolean bare(String slot,String id) { return "none".equals(id) || id.equals(BARE.get(slot)); }
    // 수영복 (category swim) 을 하나씩 입으면 모자 · 얼굴 소품 · 얼굴 꾸밈만 두고 몸에 입은 옷 · 소품은 모두 벗음 (프런트 wearPatch SWIM_CLEARS 와 같은 규칙)
    private static final Set<String> SWIM_KEEPS=Set.of("hat","faceAcc","faceDeco");
    private boolean swim(String slot,String id) { return !bare(slot,id) && "swim".equals(catalog.item(id).path("category").asText()); }
    private boolean costume(String id) { return id!=null && !id.isBlank() && !"none".equals(id) && catalog.item(id).path("costume").asBoolean(false); }
    /**
     * 부위 id 를 입을 때 함께 벗는 것: 한벌옷을 입으면 상의 · 하의 (코스튬이면 아우터 · 모자 · 양말 · 신발까지),
     * 상의나 하의를 입으면 한벌옷, 아우터 · 모자 · 양말 · 신발을 입으면 입고 있던 코스튬 (프런트 customization.js wearPatch 와 같은 규칙)
     */
    private void exclusive(tools.jackson.databind.node.ObjectNode equipped,String slot,String id) {
        if("onepiece".equals(slot)) {
            equipped.remove("top"); equipped.remove("bottom");
            if(costume(id)) COSTUME_CLEARS.forEach(equipped::remove);
        }
        else if("top".equals(slot) || "bottom".equals(slot)) equipped.remove("onepiece");
        else if(COSTUME_CLEARS.contains(slot) && costume(equipped.path("onepiece").asText(null))) equipped.remove("onepiece");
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
        var base=column(p,"base_look"); var equipped=column(p,"equipped");
        return Map.of("look",look(base,equipped,p),"configured",!base.isEmpty(),"equipped",equipped,"inventory",stock(p),"house",column(p,"house"),
            "revision",db.sql("SELECT revision FROM player_customization WHERE player_id=?").param(p).query(Long.class).single(),
            "coins",db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single());
    }
    /**
     * 시연: 왼쪽 닉네임 주민은 남에게 오른쪽 닉네임 유저와 똑같은 생김새로 보인다 (섬 · 레이싱 · 배틀 · 친구 목록).
     * 데이터는 바꾸지 않고 보여 줄 때만 바꾼다. 오른쪽 유저가 없거나 캐릭터를 안 만들었으면 원래 생김새.
     */
    static final Map<String,String> DEMO_LOOK_FROM=Map.of("나현","뿌꾸");
    /** 이 플레이어의 생김새를 가져올 플레이어 (시연 대상이 아니면 자기 자신) */
    UUID lookSource(UUID playerId) {
        String nickname=db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).optional().orElse(null);
        String from=nickname==null?null:DEMO_LOOK_FROM.get(nickname);
        if(from==null) return playerId;
        return db.sql("SELECT id FROM players WHERE nickname=?").param(from).query(UUID.class).optional().orElse(playerId);
    }
    /** 남에게 보여 줄 생김새 (폰 친구 목록 프로필) · 아직 캐릭터를 안 만들었으면 null · 읽기만 함 (줄을 만들지 않음) */
    @Transactional(readOnly=true)
    public JsonNode lookOf(UUID playerId) {
        UUID source=lookSource(playerId);
        if(!source.equals(playerId)) { JsonNode borrowed=ownLookOf(source); if(borrowed!=null) return borrowed; }
        return ownLookOf(playerId);
    }
    private JsonNode ownLookOf(UUID playerId) {
        String base=db.sql("SELECT base_look::text FROM player_customization WHERE player_id=?").param(playerId).query(String.class).optional().orElse(null);
        if(base==null) return null;
        var baseLook=json.readTree(base);
        return baseLook.isEmpty() ? null : look(baseLook,column(playerId,"equipped"),playerId);
    }
    /** 섬에서 이 회원이 보일 생김새 (자기 줄은 만들어 둠). 시연 대상이면 빌려 온 생김새 */
    @Transactional
    public JsonNode islandLook(UUID playerId) {
        Object own=viewForPlayer(playerId).get("look");
        UUID source=lookSource(playerId);
        if(!source.equals(playerId)) { JsonNode borrowed=ownLookOf(source); if(borrowed!=null) return borrowed; }
        return own instanceof JsonNode node ? node : null;
    }
    /** 기본 생김새 + 입은 아이템 + 거래소 작품 → 실제로 보이는 생김새 */
    private JsonNode look(JsonNode base,JsonNode equipped,UUID p) {
        var look=dressed(base,equipped);
        db.sql("""
            SELECT v.id FROM design_applications application
            JOIN design_targets target ON target.id=application.target_id
            JOIN design_versions v ON v.id=application.design_version_id
            JOIN design_templates template ON template.id=v.template_id
            WHERE target.player_id=? AND target.slot='TOP' AND target.character_type='human'
              AND v.scan_status='PASSED' AND v.moderation_status='APPROVED'
              AND v.preview IS NOT NULL AND template.enabled=true
            """).param(p).query(UUID.class).optional().ifPresent(version->topPrint(look,version));
        // 거래소 헤어 작품: 머리 겉면 그림 (머리 모양은 착용할 때 base_look.hairStyle 로 맞춰 둠)
        db.sql("""
            SELECT v.id,v.hair_style FROM design_applications application
            JOIN design_targets target ON target.id=application.target_id
            JOIN design_versions v ON v.id=application.design_version_id
            JOIN design_templates template ON template.id=v.template_id
            WHERE target.player_id=? AND target.slot='HAIR' AND target.character_type='human'
              AND v.scan_status='PASSED' AND v.moderation_status='APPROVED'
              AND v.preview IS NOT NULL AND v.hair_style IS NOT NULL AND template.enabled=true
            """).param(p).query((rs,n)->new String[]{rs.getString(1),rs.getString(2)}).optional().ifPresent(hair->hairPrint(look,hair));
        return look;
    }
    // look 의 조립 조각 (DB 를 읽지 않음) · 한 명씩 읽는 look 과 한꺼번에 읽는 looksOf 가 같이 쓴다
    private tools.jackson.databind.node.ObjectNode dressed(JsonNode base,JsonNode equipped) {
        var look=json.createObjectNode();
        base.properties().forEach(e->look.set(e.getKey(),e.getValue()));
        equipped.properties().forEach(e->{
            var item=catalog.item(e.getValue().asText());
            if (item.has("patch")) item.path("patch").properties().forEach(v->look.set(v.getKey(),v.getValue()));
            look.put(e.getKey(),e.getValue().asText());
        });
        return look;
    }
    private static void topPrint(tools.jackson.databind.node.ObjectNode look,UUID version) {
        look.put("top","tee");
        look.put("print",version.toString());
    }
    private static void hairPrint(tools.jackson.databind.node.ObjectNode look,String[] hair) {
        if(!look.path("type").asText().equals("human")) return;
        look.put("hairPrint",hair[0]); look.put("hairPrintStyle",hair[1]); // 그림은 이 머리 모양의 겉면에만 맞음
    }
    /**
     * 여러 주민의 남에게 보여 줄 생김새를 한꺼번에 (폰 친구 목록). 값은 {@link #lookOf} 를 한 명씩 부른 것과 같고,
     * 아직 캐릭터를 안 만든 주민은 null 이다. 주민 수와 상관없이 쿼리 3번(시연 대상이 섞여 있으면 4번)만 쓴다 —
     * 한 명씩 부르면 주민마다 5번이라 친구 100명이면 500번이 된다.
     */
    @Transactional(readOnly=true)
    public Map<UUID,JsonNode> looksOf(Collection<UUID> playerIds) {
        Map<UUID,JsonNode> result=new HashMap<>();
        Set<UUID> ids=new LinkedHashSet<>(playerIds);
        if(ids.isEmpty()) return result;
        // 시연 대상 (lookSource 와 같은 규칙): 닉네임이 DEMO_LOOK_FROM 에 있고 빌려 올 유저가 있으면 그 유저의 생김새
        Map<UUID,String> borrowFrom=new HashMap<>();
        if(!DEMO_LOOK_FROM.isEmpty()) db.sql("SELECT id,nickname FROM players WHERE id IN (:ids) AND nickname IN (:names)")
            .param("ids",ids).param("names",DEMO_LOOK_FROM.keySet())
            .query((rs,n)->borrowFrom.put(rs.getObject(1,UUID.class),DEMO_LOOK_FROM.get(rs.getString(2)))).list();
        Map<UUID,UUID> source=new HashMap<>();
        if(!borrowFrom.isEmpty()) {
            Map<String,UUID> byName=new HashMap<>();
            db.sql("SELECT nickname,id FROM players WHERE nickname IN (:names)").param("names",new HashSet<>(borrowFrom.values()))
                .query((rs,n)->byName.put(rs.getString(1),rs.getObject(2,UUID.class))).list();
            borrowFrom.forEach((id,name)->{ if(byName.containsKey(name)) source.put(id,byName.get(name)); });
        }
        Set<UUID> wanted=new LinkedHashSet<>(ids);
        wanted.addAll(source.values());
        Map<UUID,JsonNode[]> rows=new HashMap<>(); // 캐릭터를 만든 주민만 · [base_look, equipped]
        db.sql("SELECT player_id,base_look::text,equipped::text FROM player_customization WHERE player_id IN (:ids)").param("ids",wanted)
            .query((rs,n)->{
                JsonNode base=json.readTree(rs.getString(2));
                if(!base.isEmpty()) rows.put(rs.getObject(1,UUID.class),new JsonNode[]{base,json.readTree(rs.getString(3))});
                return 0;
            }).list();
        Map<UUID,UUID> tops=new HashMap<>();
        Map<UUID,String[]> hairs=new HashMap<>();
        // look 의 두 쿼리(TOP · HAIR)와 조건이 같다. 주민 한 명의 부위 하나에는 적용된 작품이 많아야 하나다 (uq_design_target_resident_slot)
        if(!rows.isEmpty()) db.sql("""
            SELECT target.player_id,target.slot,v.id,v.hair_style FROM design_applications application
            JOIN design_targets target ON target.id=application.target_id
            JOIN design_versions v ON v.id=application.design_version_id
            JOIN design_templates template ON template.id=v.template_id
            WHERE target.player_id IN (:ids) AND target.slot IN ('TOP','HAIR') AND target.character_type='human'
              AND v.scan_status='PASSED' AND v.moderation_status='APPROVED'
              AND v.preview IS NOT NULL AND template.enabled=true
              AND (target.slot='TOP' OR v.hair_style IS NOT NULL)
            """).param("ids",rows.keySet()).query((rs,n)->{
                UUID player=rs.getObject(1,UUID.class);
                if("TOP".equals(rs.getString(2))) tops.put(player,rs.getObject(3,UUID.class));
                else hairs.put(player,new String[]{rs.getString(3),rs.getString(4)});
                return 0;
            }).list();
        Function<UUID,JsonNode> own=p->{
            JsonNode[] row=rows.get(p);
            if(row==null) return null;
            var look=dressed(row[0],row[1]);
            if(tops.containsKey(p)) topPrint(look,tops.get(p));
            if(hairs.containsKey(p)) hairPrint(look,hairs.get(p));
            return look;
        };
        for(UUID id:ids) {
            UUID from=source.getOrDefault(id,id);
            JsonNode look=from.equals(id) ? null : own.apply(from);
            result.put(id,look!=null ? look : own.apply(id));
        }
        return result;
    }
    public Map<String,Object> viewForPlayer(UUID playerId) {
        db.sql("INSERT INTO player_customization(player_id) VALUES (?) ON CONFLICT DO NOTHING").param(playerId).update();
        return view(playerId);
    }
    public boolean validHairStyle(String id) { return shapes.validHairStyle(id); }
    // 처음 주는 머리 (남자=짧은 머리 · 여자=단발) · 옷장에서 공짜로 고를 수 있는 건 자기 성별 것뿐, 나머지는 미용실에서 사서 헤어 아이템으로
    private static String baseHair(String gender) { return "f".equals(gender)?"bob":"short"; }
    private void clearGeneratedSlot(UUID p,String slot) {
        db.sql("DELETE FROM design_applications WHERE target_id IN (SELECT id FROM design_targets WHERE player_id=? AND slot=?)")
            .params(p,slot).update();
    }
    private void clearDrawnTop(UUID p) {
        db.sql("UPDATE player_customization SET base_look=base_look-'drawnTop'-'drawnTopMode' WHERE player_id=?").param(p).update();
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
        base.put("faceAcc","none"); base.put("faceDeco","none"); base.put("backAcc","none"); base.put("handAcc","none"); base.put("hairItem","none");
        base.put("browItem","none"); base.put("eyeItem","none"); base.put("noseItem","none"); base.put("mouthItem","none"); base.put("cheekItem","none");
        base.put("hairStyle",baseHair((String)base.get("gender")));
        base.put("eyes","dot");base.put("mouth","small");base.put("brows","none");base.put("cheek","blush");
        update(p,"base_look",base); return view(p);
    }
    /**
     * 👕 옷장에서 기본 모습을 무료로 바꾼다: 얼굴 부위(eyes · mouth · brows · cheek), 머리 모양(사람만),
     * 색(skin · fur · hair · shoe · pants). 눈썹 · 눈 · 입 · 볼을 바꾸면 그 부위 성형외과 아이템을, 머리 모양을 바꾸면 헤어 아이템을 벗는다.
     */
    public Object base(UUID account,Map<String,Object> patch,String key) {
        UUID p=player(account);
        if(patch==null || patch.isEmpty() || patch.size()>8) throw new ApiProblem(400,"INVALID_LOOK","바꿀 모습을 보내 주세요.");
        return once(p,"CUSTOMIZATION_BASE",key,patch,operation->{
            var base=(tools.jackson.databind.node.ObjectNode)column(p,"base_look");
            if(base.isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
            boolean human="human".equals(base.path("type").asText());
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped");
            boolean equipChanged=false;
            for(var e:patch.entrySet()) {
                String k=e.getKey(); String v=e.getValue() instanceof String s?s:null;
                if(v==null) throw new ApiProblem(400,"INVALID_LOOK","모습 값이 올바르지 않습니다: "+k);
                if(FACE.contains(k)) {
                    if(!shapes.validFace(k,v)) throw new ApiProblem(400,"INVALID_LOOK","없는 얼굴 모양입니다: "+v);
                    if(FACE_ITEM.containsKey(k) && equipped.remove(FACE_ITEM.get(k))!=null) equipChanged=true;
                } else if(k.equals("hairStyle")) {
                    if(!human) throw new ApiProblem(422,"HUMAN_ONLY","머리 모양은 사람 캐릭터만 바꿀 수 있어요.");
                    if(!shapes.validHairStyle(v)) throw new ApiProblem(400,"INVALID_LOOK","없는 머리 모양입니다: "+v);
                    if(!v.equals(baseHair(base.path("gender").asText()))) throw new ApiProblem(422,"NOT_OWNED","미용실에서 사야 하는 머리 모양이에요: "+v);
                    if(equipped.remove("hairItem")!=null) equipChanged=true;
                    clearGeneratedSlot(p,"HAIR"); // 머리 모양을 바꾸면 그 모양에 맞춘 거래소 헤어도 벗음
                    base.remove("drawnHair");
                    base.remove("drawnHairMode");
                } else if(COLORS.contains(k)) {
                    if(!HEX.matcher(v).matches()) throw new ApiProblem(400,"INVALID_LOOK","색은 #RRGGBB 로 보내 주세요.");
                    if(k.equals("skin")&&!human || k.equals("fur")&&human) throw new ApiProblem(422,"INVALID_LOOK","이 캐릭터에는 없는 색이에요.");
                } else throw new ApiProblem(400,"INVALID_LOOK","옷장에서 바꿀 수 없는 항목입니다: "+k);
                base.put(k,v);
            }
            update(p,"base_look",base);
            if(equipChanged) update(p,"equipped",equipped);
            return view(p);
        });
    }

    // --- 코디 (V35 player_outfits) -------------------------------------------------

    public Map<String,Object> outfits(UUID account) {
        UUID p=player(account);
        return Map.of("items",db.sql("SELECT id,name,outfit::text AS outfit,created_at FROM player_outfits WHERE player_id=? ORDER BY created_at,id").param(p)
            .query((rs,i)->Map.of("id",rs.getObject("id"),"name",rs.getString("name"),"outfit",json.readTree(rs.getString("outfit")),
                "at",rs.getTimestamp("created_at").toInstant())).list(),"limit",MAX_OUTFITS);
    }
    /** 지금 입은 옷(상의 · 하의 · 한벌옷 · 아우터 · 목/얼굴/등 소품 · 모자 · 신발/바지 색)을 코디로 저장 */
    public Map<String,Object> saveOutfit(UUID account,String name) {
        UUID p=player(account);
        String n=name==null?"":name.strip();
        if(n.isEmpty() || n.codePointCount(0,n.length())>20) throw new ApiProblem(400,"INVALID_NAME","코디 이름은 1~20자예요.");
        var base=column(p,"base_look"); var equipped=column(p,"equipped");
        if(base.isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
        int count=db.sql("SELECT count(*) FROM player_outfits WHERE player_id=?").param(p).query(Integer.class).single();
        if(count>=MAX_OUTFITS) throw new ApiProblem(422,"OUTFIT_LIMIT","코디는 "+MAX_OUTFITS+"개까지 저장할 수 있어요. 안 쓰는 코디를 지워 주세요.");
        var outfit=json.createObjectNode();
        for(String s:OUTFIT_SLOTS) outfit.put(s,equipped.has(s)?equipped.path(s).asText():BARE.getOrDefault(s,"none"));
        for(String c:List.of("shoe","pants")) if(base.has(c)) outfit.put(c,base.path(c).asText());
        var id=db.sql("INSERT INTO player_outfits(player_id,name,outfit) VALUES(?,?,CAST(? AS jsonb)) RETURNING id").params(p,n,json.writeValueAsString(outfit)).query(UUID.class).single();
        return Map.of("id",id,"name",n,"outfit",outfit);
    }
    public void deleteOutfit(UUID account,UUID id) {
        UUID p=player(account);
        db.sql("DELETE FROM player_outfits WHERE id=? AND player_id=?").params(id,p).update();
    }
    /** 코디 입기: 가진 아이템만 입고, 이제 없는 아이템은 건너뛴다 → { ...view, missing: [아이템 id] } */
    public Object wearOutfit(UUID account,UUID id,String key) {
        UUID p=player(account);
        return once(p,"CUSTOMIZATION_OUTFIT",key,Map.of("outfitId",id),operation->{
            var row=db.sql("SELECT outfit::text FROM player_outfits WHERE id=? AND player_id=?").params(id,p).query(String.class).optional()
                .orElseThrow(()->new ApiProblem(404,"OUTFIT_NOT_FOUND","코디를 찾지 못했어요."));
            var outfit=json.readTree(row); var stock=stock(p);
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped");
            var base=(tools.jackson.databind.node.ObjectNode)column(p,"base_look");
            List<String> missing=new ArrayList<>();
            for(String s:OUTFIT_SLOTS) {
                String item=outfit.path(s).asText("none");
                if(bare(s,item)) equipped.remove(s);
                else if(stock.containsKey(item) && s.equals(catalog.item(item).path("slot").asText())) equipped.put(s,item);
                else missing.add(item);
            }
            if(equipped.has("onepiece")) exclusive(equipped,"onepiece",equipped.path("onepiece").asText());
            for(String c:List.of("shoe","pants")) { String v=outfit.path(c).asText(""); if(HEX.matcher(v).matches()) base.put(c,v); }
            clearGeneratedSlot(p,"TOP");
            base.remove("drawnTop"); base.remove("drawnTopMode");
            update(p,"equipped",equipped); update(p,"base_look",base);
            Map<String,Object> r=new LinkedHashMap<>(view(p)); r.put("missing",missing);
            return r;
        });
    }

    public Object purchase(UUID account,String id,int count,String key) {
        UUID p=player(account); var item=catalog.item(id);
        if(count<1 || count>20) throw new ApiProblem(400,"INVALID_COUNT","구매 수량은 1~20개입니다.");
        if(item.path("reward").asBoolean(false)) throw new ApiProblem(422,"REWARD_ONLY","보상으로만 받는 아이템이에요.");
        boolean furniture="furniture".equals(item.path("kind").asText());
        if(!furniture && count!=1) throw new ApiProblem(400,"INVALID_COUNT","치장 아이템은 한 개만 소유할 수 있습니다.");
        return once(p,"CUSTOMIZATION_BUY",key,Map.of("itemId",id,"count",count),operation->{
            if(!furniture && stock(p).containsKey(id)) return view(p);
            long cost=item.path("price").asLong()*count;
            int changed=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? AND coin_balance>=?").params(cost,p,cost).update();
            if(changed!=1) throw new ApiProblem(422,"INSUFFICIENT_COINS","냥이 모자라요.");
            db.sql("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,?) ON CONFLICT(player_id,item_code) DO UPDATE SET quantity=customization_stock.quantity+EXCLUDED.quantity").params(p,id,count).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) SELECT ?,id,?,coin_balance,'SHOP_PURCHASE',?,?,'PRIMARY' FROM players WHERE id=?")
                .params(UUID.randomUUID(),-cost,operation,operation,p).update();
            return view(p);
        });
    }
    /**
     * 👗 피팅룸 한 번에 구매: 입어 본 착장 { 부위: 아이템 id } 중 없는 것을 모두 사고, 착장 그대로 장착한다 (한 트랜잭션 · 같은 키는 처음 응답).
     * 부위는 옷 부위(OUTFIT_SLOTS)만 · 벗은 부위는 기본 옷(tee · pants · none) · 한벌옷과 상의/하의를 같이 입은 착장은 거절.
     * 냥이 모자라면 아무것도 사거나 바꾸지 않고 INSUFFICIENT_COINS (details: total 합계 · coins 가진 냥 · shortfall 모자란 냥).
     */
    public Object checkout(UUID account,Map<String,String> outfit,String key) {
        UUID p=player(account);
        if(outfit==null || outfit.isEmpty() || outfit.size()>OUTFIT_SLOTS.size()) throw new ApiProblem(400,"INVALID_OUTFIT","입어 본 옷이 없어요.");
        for(var e:outfit.entrySet()) {
            String slot=e.getKey(), id=e.getValue();
            if(!OUTFIT_SLOTS.contains(slot) || id==null || id.isBlank()) throw new ApiProblem(400,"INVALID_OUTFIT","옷 부위가 올바르지 않습니다: "+slot);
            if(!bare(slot,id) && !slot.equals(catalog.item(id).path("slot").asText())) throw new ApiProblem(400,"INVALID_OUTFIT","부위에 맞지 않는 아이템입니다: "+id);
        }
        String onepiece=outfit.getOrDefault("onepiece","none");
        if(!bare("onepiece",onepiece) && (!bare("top",outfit.getOrDefault("top","tee")) || !bare("bottom",outfit.getOrDefault("bottom","pants"))))
            throw new ApiProblem(400,"INVALID_OUTFIT","한벌옷은 상의 · 하의와 함께 입을 수 없어요.");
        if(costume(onepiece) && COSTUME_CLEARS.stream().anyMatch(s->!bare(s,outfit.getOrDefault(s,"none"))))
            throw new ApiProblem(400,"INVALID_OUTFIT","전신 코스튬은 니트 · 아우터 · 모자 · 양말 · 신발과 함께 입을 수 없어요.");
        return once(p,"CUSTOMIZATION_CHECKOUT",key,new TreeMap<>(outfit),operation->{
            if(column(p,"base_look").isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
            var stock=stock(p);
            List<String> buy=outfit.entrySet().stream().filter(e->!bare(e.getKey(),e.getValue()) && !stock.containsKey(e.getValue())).map(Map.Entry::getValue).distinct().toList();
            long total=0;
            for(String id:buy) {
                var item=catalog.item(id);
                if(item.path("reward").asBoolean(false)) throw new ApiProblem(422,"REWARD_ONLY","보상으로만 받는 아이템이에요: "+item.path("name").asText());
                total+=item.path("price").asLong();
            }
            if(total>0) {
                int changed=db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? AND coin_balance>=?").params(total,p,total).update();
                if(changed!=1) {
                    long coins=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
                    throw new ApiProblem(422,"INSUFFICIENT_COINS",(total-coins)+"냥이 모자라요.",Map.of("total",total,"coins",coins,"shortfall",total-coins));
                }
                for(String id:buy) db.sql("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,1) ON CONFLICT(player_id,item_code) DO NOTHING").params(p,id).update();
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type) SELECT ?,id,?,coin_balance,'SHOP_PURCHASE',?,?,'PRIMARY' FROM players WHERE id=?")
                    .params(UUID.randomUUID(),-total,operation,operation,p).update();
            }
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped");
            // 한벌옷을 먼저 (입으면 상의 · 하의를 벗김) → 나머지 부위
            List<String> order=new ArrayList<>(outfit.keySet()); order.sort(Comparator.comparing(s->!s.equals("onepiece")));
            for(String slot:order) {
                String id=outfit.get(slot);
                if(bare(slot,id)) equipped.remove(slot);
                else { exclusive(equipped,slot,id); equipped.put(slot,id); }
            }
            update(p,"equipped",equipped);
            if(!bare("top",outfit.getOrDefault("top","tee")) || !bare("onepiece",onepiece) || outfit.entrySet().stream().anyMatch(e->swim(e.getKey(),e.getValue()))) { clearGeneratedSlot(p,"TOP"); clearDrawnTop(p); } // 그려 입던 윗옷은 벗음
            Map<String,Object> r=new LinkedHashMap<>(view(p)); r.put("bought",buy); r.put("spent",total);
            return r;
        });
    }
    public Object equip(UUID account,String slot,String id,String key) {
        UUID p=player(account);
        if(!SLOTS.contains(slot)) throw new ApiProblem(400,"INVALID_SLOT","지원하지 않는 장착 부위입니다.");
        return once(p,"CUSTOMIZATION_EQUIP",key,Map.of("slot",slot,"itemId",id),operation->{
            if(column(p,"base_look").isEmpty()) throw new ApiProblem(409,"LOOK_REQUIRED","먼저 캐릭터를 만들어 주세요.");
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped");
            if(bare(slot,id)) equipped.remove(slot);
            else {
                var item=catalog.item(id);
                if(!slot.equals(item.path("slot").asText()) || !stock(p).containsKey(id)) throw new ApiProblem(422,"NOT_OWNED","보유한 아이템만 맞는 부위에 장착할 수 있습니다.");
                if(slot.equals("hairItem") && !column(p,"base_look").path("type").asText().equals("human")) throw new ApiProblem(422,"HUMAN_ONLY","헤어는 사람 캐릭터 전용입니다.");
                exclusive(equipped,slot,id);
                if(swim(slot,id)) for(String s:OUTFIT_SLOTS) if(!SWIM_KEEPS.contains(s) && !s.equals(slot)) equipped.remove(s);
                equipped.put(slot,id);
            }
            if(slot.equals("top") || slot.equals("onepiece") || swim(slot,id)) { clearGeneratedSlot(p,"TOP"); clearDrawnTop(p); } // 그려 입던 윗옷은 다른 상의 · 한벌옷 · 수영복을 입으면 벗음
            if(slot.equals("hairItem")) {
                clearGeneratedSlot(p,"HAIR");
                var base=(tools.jackson.databind.node.ObjectNode)column(p,"base_look"); base.remove("drawnHair"); base.remove("drawnHairMode");
                db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb),base_look=CAST(? AS jsonb),revision=revision+1,updated_at=now() WHERE player_id=?")
                    .params(json.writeValueAsString(equipped),json.writeValueAsString(base),p).update();
            } else update(p,"equipped",equipped);
            return view(p);
        });
    }

    public Object applyDrawnHair(UUID account,UUID creationId,long expectedRevision,String key) {
        UUID p=player(account);
        return once(p,"CUSTOMIZATION_DRAWN_HAIR",key,Map.of("creationId",creationId,"expectedRevision",expectedRevision),operation->{
            long revision=db.sql("SELECT revision FROM player_customization WHERE player_id=? FOR UPDATE").param(p).query(Long.class).single();
            if(revision!=expectedRevision) throw new ApiProblem(409,"CUSTOMIZATION_CHANGED","꾸미기 상태가 바뀌었어요. 다시 불러와 주세요.");
            var base=(tools.jackson.databind.node.ObjectNode)column(p,"base_look");
            if(!"human".equals(base.path("type").asText())) throw new ApiProblem(422,"HUMAN_ONLY","그린 헤어는 사람 캐릭터 전용입니다.");
            String drawing=db.sql("SELECT data::text FROM player_creations WHERE player_id=? AND kind='drawing' AND slot=? AND data->>'kind'='hair' AND data->>'art' LIKE 'data:image/png;base64,%'")
                .params(p,creationId.toString()).query(String.class).optional().orElseThrow(()->new ApiProblem(404,"DRAWING_NOT_FOUND","보관한 헤어 그림을 찾지 못했어요."));
            var data=json.readTree(drawing); String mode=data.path("paintMode").asText("");
            if("surface".equals(mode)) {
                String style=data.path("hairStyle").asText("");
                if(!shapes.validHairStyle(style)) throw new ApiProblem(422,"INVALID_DRAWING","헤어 템플릿이 올바르지 않습니다.");
                base.put("hairStyle",style); base.put("drawnHairMode","surface");
            } else base.remove("drawnHairMode");
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped"); equipped.remove("hairItem");
            clearGeneratedSlot(p,"HAIR");
            base.put("drawnHair",creationId.toString());
            db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb),base_look=CAST(? AS jsonb),revision=revision+1,updated_at=now() WHERE player_id=?")
                .params(json.writeValueAsString(equipped),json.writeValueAsString(base),p).update();
            return view(p);
        });
    }

    @Transactional(readOnly=true)
    public byte[] drawnHairImage(UUID creationId) {
        String art=db.sql("SELECT data->>'art' FROM player_creations WHERE kind='drawing' AND slot=? AND data->>'kind'='hair' ORDER BY updated_at DESC LIMIT 1")
            .param(creationId.toString()).query(String.class).optional()
            .orElseThrow(()->new ApiProblem(404,"DRAWING_NOT_FOUND","헤어 그림을 찾지 못했어요."));
        var match=PNG_DATA.matcher(art);
        if(!match.matches()) throw new ApiProblem(422,"INVALID_DRAWING","헤어 그림 형식이 올바르지 않습니다.");
        try {
            byte[] png=Base64.getDecoder().decode(match.group(1));
            byte[] signature={(byte)0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a};
            if(png.length<signature.length || !Arrays.equals(signature,Arrays.copyOf(png,signature.length)))
                throw new ApiProblem(422,"INVALID_DRAWING","헤어 그림이 PNG 파일이 아닙니다.");
            return png;
        } catch(IllegalArgumentException e) { throw new ApiProblem(422,"INVALID_DRAWING","헤어 그림을 읽지 못했어요."); }
    }
    public Object applyDrawnTop(UUID account,UUID creationId,long expectedRevision,String key) {
        UUID p=player(account);
        return once(p,"CUSTOMIZATION_DRAWN_TOP",key,Map.of("creationId",creationId,"expectedRevision",expectedRevision),operation->{
            long revision=db.sql("SELECT revision FROM player_customization WHERE player_id=? FOR UPDATE").param(p).query(Long.class).single();
            if(revision!=expectedRevision) throw new ApiProblem(409,"CUSTOMIZATION_CHANGED","꾸미기 상태가 바뀌었어요. 다시 불러와 주세요.");
            var base=(tools.jackson.databind.node.ObjectNode)column(p,"base_look");
            if(!"human".equals(base.path("type").asText())) throw new ApiProblem(422,"HUMAN_ONLY","그린 상의는 사람 캐릭터 전용입니다.");
            String drawing=db.sql("SELECT data::text FROM player_creations WHERE player_id=? AND kind='drawing' AND slot=? AND data->>'kind'='top' AND data->>'art' LIKE 'data:image/png;base64,%'")
                .params(p,creationId.toString()).query(String.class).optional().orElseThrow(()->new ApiProblem(404,"DRAWING_NOT_FOUND","보관한 상의 그림을 찾지 못했어요."));
            var data=json.readTree(drawing);
            if(!"surface".equals(data.path("paintMode").asText()) || !"tee-v1".equals(data.path("clothingTemplate").asText()))
                throw new ApiProblem(422,"INVALID_DRAWING","상의 템플릿이 올바르지 않습니다.");
            var equipped=(tools.jackson.databind.node.ObjectNode)column(p,"equipped"); equipped.remove("top"); equipped.remove("onepiece");
            clearGeneratedSlot(p,"TOP"); base.put("top","tee"); base.put("drawnTop",creationId.toString()); base.put("drawnTopMode","surface");
            db.sql("UPDATE player_customization SET equipped=CAST(? AS jsonb),base_look=CAST(? AS jsonb),revision=revision+1,updated_at=now() WHERE player_id=?")
                .params(json.writeValueAsString(equipped),json.writeValueAsString(base),p).update();
            return view(p);
        });
    }

    @Transactional(readOnly=true)
    public byte[] drawnTopImage(UUID creationId) {
        String art=db.sql("SELECT data->>'art' FROM player_creations WHERE kind='drawing' AND slot=? AND data->>'kind'='top' ORDER BY updated_at DESC LIMIT 1")
            .param(creationId.toString()).query(String.class).optional().orElseThrow(()->new ApiProblem(404,"DRAWING_NOT_FOUND","상의 그림을 찾지 못했어요."));
        var match=PNG_DATA.matcher(art);
        if(!match.matches()) throw new ApiProblem(422,"INVALID_DRAWING","상의 그림 형식이 올바르지 않습니다.");
        try {
            byte[] png=Base64.getDecoder().decode(match.group(1)); byte[] signature={(byte)0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a};
            if(png.length<signature.length || !Arrays.equals(signature,Arrays.copyOf(png,signature.length))) throw new ApiProblem(422,"INVALID_DRAWING","상의 그림은 PNG 파일이 아닙니다.");
            return png;
        } catch(IllegalArgumentException e) { throw new ApiProblem(422,"INVALID_DRAWING","상의 그림을 읽지 못했어요."); }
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
        Map<String,Integer> used=new HashMap<>(); List<double[]> boxes=new ArrayList<>(); List<String> layers=new ArrayList<>();
        // Built-in wardrobe and entrance must remain accessible (모든 층). 가구끼리는 같은 층(floor · wall · ceiling · 받침 위 top)만 겹침을 본다 · 러그(rug)는 러그끼리도 겹쳐 깔 수 있다.
        boxes.add(new double[]{-4.25,-2.75,-3.6,-2.7}); boxes.add(new double[]{-0.9,0.9,2.5,3.6}); layers.add("*"); layers.add("*");
        // 받침 위 소품인지는 배치 전체로 정한다 (놓는 순서와 상관없음) · 모르는 가구는 아래 고리에서 걸러짐
        Map<String,com.ssafy.seoulisland.shop.ItemCatalog.Item> known=new HashMap<>(); for(var c:shapes.all()) if(c.furnitureKind()) known.put(c.id(),c);
        List<com.ssafy.seoulisland.shop.ItemCatalog.Placed> placed=new ArrayList<>(); List<Integer> at=new ArrayList<>();
        for(var h:items) { var k=known.get(h.path("itemId").asText()); at.add(k==null?-1:placed.size()); if(k!=null) placed.add(new com.ssafy.seoulisland.shop.ItemCatalog.Placed(k,h.path("x").asDouble(),h.path("z").asDouble(),Math.floorMod(h.path("rot").asInt(),4),0,h.path("shelf").asInt(0))); }
        int n=0;
        for(var h:items) {
            int idx=at.get(n++);
            String id=h.path("itemId").asText(); var item=catalog.item(id);
            if(!item.path("kind").asText().equals("furniture") || used.merge(id,1,Integer::sum)>stock.getOrDefault(id,0)) throw new ApiProblem(422,"NOT_OWNED","보유 수량보다 많이 배치할 수 없습니다.");
            if(!h.path("x").isNumber() || !h.path("z").isNumber() || !h.path("rot").isIntegralNumber()) throw new ApiProblem(400,"INVALID_LAYOUT","위치와 방향이 올바르지 않습니다.");
            double x=h.path("x").asDouble(), z=h.path("z").asDouble(); int rot=h.path("rot").asInt();
            if(!Double.isFinite(x)||!Double.isFinite(z)||rot<0||rot>3||Math.abs(x*2-Math.rint(x*2))>0.0001||Math.abs(z*2-Math.rint(z*2))>0.0001) throw new ApiProblem(400,"INVALID_LAYOUT","반 칸 격자와 90도 회전만 사용할 수 있습니다.");
            double w=item.path("size").path(rot%2==0?0:1).asDouble()/2,d=item.path("size").path(rot%2==0?1:0).asDouble()/2;
            double[] b={x-w,x+w,z-d,z+d};
            if(b[0]<-4.6||b[1]>4.6||b[2]<-3.6||b[3]>3.6) throw new ApiProblem(422,"OUTSIDE_ROOM","가구가 방 밖으로 나갑니다.");
            String layer=idx<0?item.path("mount").asText("floor"):com.ssafy.seoulisland.shop.ItemCatalog.placedLayer(placed,idx);
            if(shapes.item(id).wallGap(x,z,rot,4.6,3.6)>com.ssafy.seoulisland.shop.ItemCatalog.Item.WALL_REACH+1e-6) throw new ApiProblem(422,"NOT_ON_WALL","벽걸이 가구는 벽에 붙여 걸어 주세요.");
            for(int i=0;i<boxes.size();i++) { var other=boxes.get(i); if((layers.get(i).equals("*")||com.ssafy.seoulisland.shop.ItemCatalog.clashes(layers.get(i),layer))&&b[0]<other[1]-0.001&&b[1]>other[0]+0.001&&b[2]<other[3]-0.001&&b[3]>other[2]+0.001) throw new ApiProblem(422,"FURNITURE_OVERLAP","가구가 겹치거나 출입구를 막습니다."); }
            boxes.add(b); layers.add(layer);
        }
    }
}
