package com.ssafy.seoulisland.mvp;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.function.Function;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 새 경제 경로. 계정별 player 잠금을 먼저 획득해 모든 쓰기의 잠금 순서를 통일한다. */
@Service
@Transactional(readOnly = true)
public class QuestService {
    private static final String ACTIVE = "('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM')";
    private final JdbcClient db;
    private final JsonMapper json;
    private final long minInterval;

    public QuestService(JdbcClient db, JsonMapper json, @Value("${app.collection.min-interval-ms:300}") long minInterval) {
        this.db=db; this.json=json; this.minInterval=minInterval;
    }

    public record Result(int status, JsonNode body) {}

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : ""))
            .param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
    }

    private String hash(String text) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private Result operation(UUID player, String type, String key, String request, int status, Function<UUID,Object> action) {
        if (key == null || !key.matches("[A-Za-z0-9_.:-]{1,100}"))
            throw new ApiProblem(400,"INVALID_IDEMPOTENCY_KEY","Idempotency-Key는 영문·숫자 및 _ . : - 1~100자입니다.");
        String fingerprint=hash(request);
        var old=db.sql("SELECT request_hash,response_status,response_body::text AS body FROM business_operations WHERE actor_player_id=? AND operation_type=? AND idempotency_key=?")
            .params(player,type,key).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional();
        if (old.isPresent()) {
            if (!fingerprint.equals(old.get().get("request_hash")))
                throw new ApiProblem(409,"IDEMPOTENCY_KEY_REUSED","같은 키를 다른 요청에 사용할 수 없습니다.");
            return new Result(((Number)old.get().get("response_status")).intValue(),json.readTree((String)old.get().get("body")));
        }
        UUID id=UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status) VALUES(?,?,?,?,?,'STARTED')")
            .params(id,player,type,key,fingerprint).update();
        JsonNode body=json.valueToTree(action.apply(id));
        db.sql("UPDATE business_operations SET status='COMMITTED',response_status=?,response_body=CAST(? AS jsonb),completed_at=now() WHERE id=?")
            .params(status,json.writeValueAsString(body),id).update();
        return new Result(status,body);
    }

    public List<Map<String,Object>> quests() {
        return db.sql("""
            SELECT q.code,q.title,q.repeat_type,q.reward_coins,q.objective_config::text AS config,
                   n.code AS npc_code,n.name AS npc_name,n.position::text AS npc_position
            FROM quest_definitions q JOIN npc_definitions n ON n.id=q.npc_id
            JOIN content_versions v ON v.id=q.content_version_id
            WHERE q.status='ACTIVE' AND v.status='ACTIVE' ORDER BY q.code
            """).query((rs,n) -> Map.<String,Object>of(
                "code",rs.getString("code"),"title",rs.getString("title"),"repeatType",rs.getString("repeat_type"),
                "rewardCoins",rs.getLong("reward_coins"),"objectiveConfig",json.readTree(rs.getString("config")),
                "npc",Map.of("code",rs.getString("npc_code"),"name",rs.getString("npc_name"),"position",json.readTree(rs.getString("npc_position")))))
            .list();
    }

    public List<Map<String,Object>> collectibles(UUID account) {
        UUID p=player(account,false);
        return db.sql("""
            SELECT s.id,s.spawn_code,s.position::text AS position,s.respawn_seconds,
                NOT EXISTS(SELECT 1 FROM player_collect_events e WHERE e.player_id=? AND e.spawn_id=s.id
                    AND e.spawn_cycle_key=floor(extract(epoch FROM clock_timestamp())/s.respawn_seconds)::bigint::text) AS available
            FROM collectible_spawns s WHERE active=true ORDER BY spawn_code
            """).param(p).query((rs,n) -> Map.<String,Object>of("id",rs.getObject("id",UUID.class),
                "spawnCode",rs.getString("spawn_code"),"itemCode","FRUIT","position",json.readTree(rs.getString("position")),
                "respawnSeconds",rs.getInt("respawn_seconds"),"available",rs.getBoolean("available"))).list();
    }

    private Map<String,Object> run(UUID player, UUID id, boolean lock) {
        return db.sql("SELECT * FROM quest_runs WHERE id=? AND player_id=?" + (lock?" FOR UPDATE":""))
            .params(id,player).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional()
            .orElseThrow(() -> new ApiProblem(404,"QUEST_RUN_NOT_FOUND","퀘스트 실행을 찾을 수 없습니다."));
    }

    private Map<String,Object> runView(Map<String,Object> run) {
        String code=db.sql("SELECT code FROM quest_definitions WHERE id=?").param(run.get("quest_definition_id")).query(String.class).single();
        return Map.of("questRunId",run.get("id"),"questCode",code,"status",run.get("status"),
            "currentCount",run.get("current_count"),"targetCount",run.get("target_count"),
            "rewardCoins",run.get("reward_coins_snapshot"),"attemptNo",run.get("attempt_no"));
    }

    public Map<String,Object> detail(UUID account,UUID id) { return runView(run(player(account,false),id,false)); }

    public List<Map<String,Object>> runs(UUID account,String status) {
        UUID p=player(account,false);
        if (status!=null && !Set.of("ACCEPTED","IN_PROGRESS","READY_TO_CLAIM","CLAIMED","FAILED","EXPIRED").contains(status))
            throw new ApiProblem(400,"INVALID_REQUEST","올바른 퀘스트 상태를 입력해 주세요.");
        var query=db.sql("SELECT * FROM quest_runs WHERE player_id=?" + (status==null?"":" AND status=?") + " ORDER BY accepted_at DESC,id DESC").param(p);
        if (status!=null) query.param(status);
        return query.query().listOfRows().stream().map(this::runView).toList();
    }

    @Transactional
    public Result accept(UUID account,String code,String key) {
        UUID p=player(account,true);
        return operation(p,"QUEST_ACCEPT",key,"accept:"+code,201,op -> {
            var q=db.sql("SELECT q.* FROM quest_definitions q JOIN content_versions v ON v.id=q.content_version_id WHERE q.code=? AND q.status='ACTIVE' AND v.status='ACTIVE'")
                .param(code).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional().orElseThrow(() -> new ApiProblem(404,"QUEST_NOT_FOUND","퀘스트를 찾을 수 없습니다."));
            boolean active=db.sql("SELECT EXISTS(SELECT 1 FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND status IN "+ACTIVE+")")
                .params(p,q.get("id")).query(Boolean.class).single();
            if (active) throw new ApiProblem(409,"QUEST_ALREADY_ACTIVE","이미 진행 중인 퀘스트입니다.");
            int attempt=db.sql("SELECT COALESCE(MAX(attempt_no),0)+1 FROM quest_runs WHERE player_id=? AND quest_definition_id=?")
                .params(p,q.get("id")).query(Integer.class).single();
            if (attempt>1 && !"UNLIMITED".equals(q.get("repeat_type")))
                throw new ApiProblem(409,"QUEST_ALREADY_COMPLETED","이미 완료한 퀘스트입니다.");
            JsonNode config=json.readTree(q.get("objective_config").toString());
            UUID id=UUID.randomUUID();
            db.sql("INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,target_count,reward_coins_snapshot,content_version_id) VALUES(?,?,?,?,'ACCEPTED',?,?,?)")
                .params(id,p,q.get("id"),attempt,config.path("targetCount").asInt(),q.get("reward_coins"),q.get("content_version_id")).update();
            return runView(run(p,id,false));
        });
    }

    private UUID fruit() { return db.sql("SELECT id FROM item_definitions WHERE code='FRUIT'").query(UUID.class).single(); }

    @Transactional
    public Result collect(UUID account,UUID spawnId,UUID runId,String key) {
        UUID p=player(account,true);
        return operation(p,"COLLECT",key,"collect:"+spawnId+":"+runId,200,op -> {
            var r=run(p,runId,true);
            if (!Set.of("ACCEPTED","IN_PROGRESS").contains(r.get("status")))
                throw new ApiProblem(409,"QUEST_NOT_COLLECTIBLE","과일을 수집할 수 없는 퀘스트 상태입니다.");
            var spawn=db.sql("SELECT *,floor(extract(epoch FROM clock_timestamp())/respawn_seconds)::bigint::text AS cycle FROM collectible_spawns WHERE id=? AND active=true")
                .param(spawnId).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional().orElseThrow(() -> new ApiProblem(404,"SPAWN_NOT_FOUND","활성 수집물을 찾을 수 없습니다."));
            UUID item=fruit();
            if (!item.equals(spawn.get("item_definition_id")))
                throw new ApiProblem(422,"WRONG_ITEM","이 퀘스트에서 수집할 수 없는 아이템입니다.");
            boolean duplicate=db.sql("SELECT EXISTS(SELECT 1 FROM player_collect_events WHERE player_id=? AND spawn_id=? AND spawn_cycle_key=?)")
                .params(p,spawnId,spawn.get("cycle")).query(Boolean.class).single();
            if (duplicate) throw new ApiProblem(409,"SPAWN_ALREADY_COLLECTED","이번 회차에 이미 수집한 과일입니다.");
            boolean tooFast=db.sql("SELECT EXISTS(SELECT 1 FROM player_collect_events WHERE player_id=? AND collected_at > clock_timestamp() - (? * interval '1 millisecond'))")
                .params(p,minInterval).query(Boolean.class).single();
            if (tooFast) throw new ApiProblem(429,"COLLECT_TOO_FAST","잠시 후에 다음 과일을 수집해 주세요.");
            db.sql("SELECT quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=? FOR UPDATE").params(p,item).query(Integer.class).single();
            UUID event=UUID.randomUUID();
            db.sql("INSERT INTO player_collect_events(id,player_id,spawn_id,spawn_cycle_key,quest_run_id) VALUES(?,?,?,?,?)")
                .params(event,p,spawnId,spawn.get("cycle"),runId).update();
            int quantity=db.sql("UPDATE inventory_stacks SET quantity=quantity+1,row_version=row_version+1 WHERE player_id=? AND item_definition_id=? RETURNING quantity")
                .params(p,item).query(Integer.class).single();
            db.sql("INSERT INTO item_transactions(id,player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id) VALUES(?,?,?,1,'WORLD_COLLECT',?,?)")
                .params(UUID.randomUUID(),p,item,event,op).update();
            int count=((Number)r.get("current_count")).intValue()+1;
            String state=count>=((Number)r.get("target_count")).intValue()?"READY_TO_CLAIM":"IN_PROGRESS";
            db.sql("UPDATE quest_runs SET current_count=?,status=? WHERE id=?").params(count,state,runId).update();
            return Map.of("itemCode","FRUIT","inventoryQuantity",quantity,"questRun",Map.of("id",runId,"status",state,"currentCount",count,"targetCount",r.get("target_count")));
        });
    }

    @Transactional
    public Result claim(UUID account,UUID runId,String key) {
        UUID p=player(account,true);
        return operation(p,"QUEST_CLAIM",key,"claim:"+runId,201,op -> {
            var r=run(p,runId,true);
            if ("CLAIMED".equals(r.get("status"))) throw new ApiProblem(409,"QUEST_ALREADY_CLAIMED","이미 보상을 받은 퀘스트입니다.");
            int target=((Number)r.get("target_count")).intValue();
            if (!"READY_TO_CLAIM".equals(r.get("status")))
                throw new ApiProblem(422,"QUEST_NOT_READY","과일 10개를 모두 모아야 합니다.",Map.of("currentCount",r.get("current_count"),"targetCount",target));
            UUID item=fruit();
            var stock=db.sql("SELECT quantity,reserved_quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=? FOR UPDATE")
                .params(p,item).query().singleRow();
            if (((Number)stock.get("quantity")).intValue()-((Number)stock.get("reserved_quantity")).intValue()<target)
                throw new ApiProblem(422,"INSUFFICIENT_FRUIT","전달할 과일이 부족합니다.");
            db.sql("UPDATE inventory_stacks SET quantity=quantity-?,row_version=row_version+1 WHERE player_id=? AND item_definition_id=?")
                .params(target,p,item).update();
            db.sql("INSERT INTO item_transactions(id,player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'QUEST_CONSUME',?,?)")
                .params(UUID.randomUUID(),p,item,-target,runId,op).update();
            long reward=((Number)r.get("reward_coins_snapshot")).longValue();
            long balance=db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(reward,p).query(Long.class).single();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'QUEST_REWARD',?,?)")
                .params(UUID.randomUUID(),p,reward,balance,runId,op).update();
            db.sql("UPDATE quest_runs SET status='CLAIMED',claimed_at=now() WHERE id=?").param(runId).update();
            return Map.of("operationId",op,"questRunStatus","CLAIMED","consumedItems",List.of(Map.of("itemCode","FRUIT","quantity",target)),"grantedCoins",reward,"coinBalance",balance);
        });
    }

    public Map<String,Object> inventory(UUID account) {
        UUID p=player(account,false);
        var items=db.sql("SELECT i.code,s.quantity,s.reserved_quantity FROM inventory_stacks s JOIN item_definitions i ON i.id=s.item_definition_id WHERE s.player_id=? ORDER BY i.code")
            .param(p).query((rs,n) -> Map.<String,Object>of("itemCode",rs.getString("code"),"quantity",rs.getInt("quantity"),"reservedQuantity",rs.getInt("reserved_quantity"))).list();
        return Map.of("items",items);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Map<String,Object> wallet(UUID account) {
        UUID p=player(account,false);
        long balance=db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
        return Map.of("coinBalance",balance,"recentTransactions",transactions(p,null,20).get("items"));
    }

    public Map<String,Object> history(UUID account,String cursor,int size) { return transactions(player(account,false),cursor,size); }

    private Map<String,Object> transactions(UUID p,String cursor,int size) {
        if (size<1 || size>100) throw new ApiProblem(400,"INVALID_REQUEST","size는 1~100입니다.");
        OffsetDateTime time=null;
        UUID id=null;
        if (cursor!=null) {
            try {
                String[] parts=new String(Base64.getUrlDecoder().decode(cursor),StandardCharsets.UTF_8).split("\\|",-1);
                if (parts.length!=2) throw new IllegalArgumentException();
                time=OffsetDateTime.parse(parts[0]); id=UUID.fromString(parts[1]);
            } catch (RuntimeException e) { throw new ApiProblem(400,"INVALID_CURSOR","올바르지 않은 커서입니다."); }
        }
        var query=db.sql("SELECT * FROM coin_transactions WHERE player_id=?"+(time==null?"":" AND (created_at,id)<(?,?)")+" ORDER BY created_at DESC,id DESC LIMIT ?").param(p);
        if (time!=null) query.params(time,id);
        var rows=query.param(size+1).query().listOfRows();
        boolean more=rows.size()>size;
        var page=rows.subList(0,Math.min(rows.size(),size));
        var items=page.stream().map(r -> Map.<String,Object>of("id",r.get("id"),"amount",r.get("amount"),"balanceAfter",r.get("balance_after"),
            "reasonType",r.get("reason_type"),"reasonId",r.get("reason_id"),"createdAt",((java.sql.Timestamp)r.get("created_at")).toInstant().toString())).toList();
        String next=null;
        if (more) {
            var last=page.getLast();
            String text=((java.sql.Timestamp)last.get("created_at")).toInstant().toString()+"|"+last.get("id");
            next=Base64.getUrlEncoder().withoutPadding().encodeToString(text.getBytes(StandardCharsets.UTF_8));
        }
        var result=new LinkedHashMap<String,Object>();
        result.put("items",items); result.put("nextCursor",next);
        return result;
    }
}
