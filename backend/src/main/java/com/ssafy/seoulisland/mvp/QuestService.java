package com.ssafy.seoulisland.mvp;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.function.Function;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import com.ssafy.seoulisland.island.IslandPositions;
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
    private final BusinessOperations operations;
    private final Clock clock;
    private final IslandPositions positions;
    /**
     * 섬 위치 허용치 (월드 단위). 서버가 가진 위치는 브라우저가 0.1초마다 보낸 마지막 값이라
     * 달리거나 차를 타고 지나가며 누른 순간과 몇 칸 어긋날 수 있다.
     */
    static final double POSITION_SLACK=4.0;
    /** 과일을 주울 수 있는 거리 (frontend quest.js 과일 interactable r 과 같다). */
    static final double FRUIT_PICK_RADIUS=1.2;

    /** 콘텐츠별 수입 원장 (없으면 건너뜀). 배달 · 의뢰 급여는 피로도 대상이 아니고 기록만 남긴다. */
    private com.ssafy.seoulisland.economy.IncomeFatigue income;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void incomeFatigue(com.ssafy.seoulisland.economy.IncomeFatigue income) { this.income = income; }

    /** 하루 전체 활동 수입 소프트캡 (13번 10장 #4, 없으면 건너뜀): 오늘 활동 수입 6,000 을 넘은 부분은 50%. */
    private com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap softCap;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void dailyActiveIncomeSoftCap(com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap softCap) { this.softCap = softCap; }

    private long softCapped(UUID p,long amount) { return softCap==null?amount:softCap.apply(p,amount,Instant.now()); }

    private long balance(UUID p) { return db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single(); }

    public QuestService(JdbcClient db, JsonMapper json, BusinessOperations operations, @Value("${app.collection.min-interval-ms:300}") long minInterval,
            ObjectProvider<Clock> clocks, IslandPositions positions) {
        this.db=db; this.json=json; this.operations=operations; this.minInterval=minInterval;
        this.clock=clocks.getIfAvailable(Clock::systemUTC);
        this.positions=positions;
    }

    /** 서버가 섬 WebSocket 으로 받아 둔 지금 바깥 위치. 섬에 없거나 건물 안이면 거절한다 (요청 본문 좌표는 믿지 않음). */
    private double[] islandPosition(UUID player, String what) {
        double[] at=positions.outdoorPositionOf(player);
        if (at==null) throw new ApiProblem(409,"NOT_ON_ISLAND","섬에 접속해 바깥에 있을 때만 "+what+" 수 있어요. 연결을 확인하고 다시 시도해 주세요.");
        return at;
    }

    /** frontend net.islandMinutes 와 같은 섬 시계: 실제 7초 = 게임 10분, 서버 시각 기준. */
    public static double islandHour(Instant now) {
        double sec=now.toEpochMilli()/1000.0;
        return ((7*60 + sec*(10.0/7)) % (24*60))/60;
    }
    /** 화면의 밤(night 0.5 이상)은 약 19.8시~5.1시. 서버는 시계 차이를 감안해 19.5시~5.5시를 밤으로 본다. */
    public static boolean islandNight(Instant now) { double h=islandHour(now); return h>=19.5 || h<5.5; }

    public record Result(int status, JsonNode body) {}

    /** 실제 한국시간 오전 5시에 일일·반복 보상 횟수를 초기화한다. 섬의 빠른 시계와 별개다. */
    public static Instant periodStart(Instant now) {
        var shifted=now.atZone(java.time.ZoneId.of("Asia/Seoul")).minusHours(5);
        return shifted.toLocalDate().atTime(5,0).atZone(shifted.getZone()).toInstant();
    }

    private void expireDailies(UUID p) {
        db.sql("UPDATE quest_runs r SET status='EXPIRED' FROM quest_definitions q WHERE r.quest_definition_id=q.id AND r.player_id=? AND q.repeat_type='DAILY' AND r.status IN "+ACTIVE+" AND r.accepted_at<?")
            .params(p,java.sql.Timestamp.from(periodStart(clock.instant()))).update();
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : ""))
            .param(account).query(UUID.class).optional()
            .orElseThrow(() -> new ApiProblem(401,"AUTH_REQUIRED","플레이어를 찾을 수 없습니다."));
    }

    private Result operation(UUID player, String type, String key, String request, int status, Function<UUID,Object> action) {
        var result=operations.execute(player,type,key,request,status,action);
        return new Result(result.status(),result.body());
    }

    private Set<String> dailySelection(Instant now) {
        return DailyQuestRotation.select(db.sql("SELECT q.code FROM quest_definitions q JOIN content_versions v ON v.id=q.content_version_id WHERE q.repeat_type='DAILY' AND q.status='ACTIVE' AND v.status='PUBLISHED' ORDER BY q.code")
            .query(String.class).list(),now);
    }

    private static final long DAILY_BONUS_COINS=100;

    private Map<String,Object> dailyBonusView(UUID p, Instant now) {
        var start=periodStart(now);
        var selected=dailySelection(now);
        var claimedCodes=new HashSet<>(db.sql("SELECT DISTINCT q.code FROM quest_runs r JOIN quest_definitions q ON q.id=r.quest_definition_id WHERE r.player_id=? AND r.status='CLAIMED' AND q.repeat_type='DAILY' AND r.accepted_at>=? AND r.accepted_at<? AND r.claimed_at>=? AND r.claimed_at<?")
            .params(p,java.sql.Timestamp.from(start),java.sql.Timestamp.from(start.plusSeconds(86400)),java.sql.Timestamp.from(start),java.sql.Timestamp.from(start.plusSeconds(86400))).query(String.class).list());
        int completed=(int)selected.stream().filter(claimedCodes::contains).count();
        boolean claimed=db.sql("SELECT EXISTS(SELECT 1 FROM daily_quest_bonus_claims WHERE player_id=? AND period_start=?)")
            .params(p,java.sql.Timestamp.from(start)).query(Boolean.class).single();
        return Map.of("periodStart",start.toString(),"resetAt",start.plusSeconds(86400).toString(),"completed",completed,
            "total",selected.size(),"rewardCoins",DAILY_BONUS_COINS,"claimed",claimed,"eligible",!selected.isEmpty() && completed==selected.size() && !claimed);
    }

    public Map<String,Object> dailyBonus(UUID account) { return dailyBonusView(player(account,false),clock.instant()); }

    @Transactional
    public Result claimDailyBonus(UUID account,String key) {
        UUID p=player(account,true);
        // 날짜를 요청 시점에 고정하고, 재전송은 기존 응답을 돌려준다.
        Instant now=clock.instant();
        return operation(p,"DAILY_QUEST_BONUS",key,"daily-bonus",201,op -> {
            var state=dailyBonusView(p,now);
            if (Boolean.TRUE.equals(state.get("claimed"))) throw new ApiProblem(409,"DAILY_BONUS_ALREADY_CLAIMED","오늘의 추가 보상을 이미 받았어요.");
            if (!Boolean.TRUE.equals(state.get("eligible"))) throw new ApiProblem(422,"DAILY_BONUS_NOT_READY","오늘의 일일 퀘스트를 모두 완료하고 개별 보상을 먼저 받아주세요.");
            UUID id=UUID.randomUUID();
            db.sql("INSERT INTO daily_quest_bonus_claims(id,player_id,period_start,reward_coins,claimed_at) VALUES(?,?,?,?,?)")
                .params(id,p,java.sql.Timestamp.from(periodStart(now)),DAILY_BONUS_COINS,java.sql.Timestamp.from(now)).update();
            long granted=softCapped(p,com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db,p,
                com.ssafy.seoulisland.economy.CoinReasonType.QUEST_REWARD,DAILY_BONUS_COINS));
            long balance=granted<=0?balance(p):db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(granted,p).query(Long.class).single();
            if (granted>0) db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'QUEST_REWARD',?,?)")
                .params(UUID.randomUUID(),p,granted,balance,id,op).update();
            return Map.of("grantedCoins",granted,"coinBalance",balance,"periodStart",periodStart(now).toString());
        });
    }

    public List<Map<String,Object>> quests() {
        Instant now=clock.instant();
        Set<String> selected=dailySelection(now);
        Map<UUID,List<Map<String,Object>>> checkpoints=new HashMap<>();
        db.sql("SELECT quest_definition_id,code,label,landmark_id,position::text AS position,radius,night_only FROM quest_checkpoints WHERE active ORDER BY quest_definition_id,sort_order")
            .query((rs,n) -> {
                var c=new LinkedHashMap<String,Object>();
                c.put("code",rs.getString("code")); c.put("label",rs.getString("label"));
                c.put("landmarkId",rs.getString("landmark_id"));
                c.put("position",json.readTree(rs.getString("position"))); c.put("radius",rs.getDouble("radius")); c.put("nightOnly",rs.getBoolean("night_only"));
                checkpoints.computeIfAbsent(rs.getObject("quest_definition_id",UUID.class),k -> new ArrayList<>()).add(c);
                return c;
            }).list();
        return db.sql("""
            SELECT q.id,q.code,q.title,q.repeat_type,q.reward_coins,q.objective_config::text AS config,q.description,q.chain_code,q.chain_step,
                   q.dialog::text AS dialog,p.code AS prerequisite_code,
                   n.code AS npc_code,n.name AS npc_name,n.position::text AS npc_position
            FROM quest_definitions q JOIN npc_definitions n ON n.id=q.npc_id
            JOIN content_versions v ON v.id=q.content_version_id
            LEFT JOIN quest_definitions p ON p.id=q.prerequisite_quest_id
            WHERE q.status='ACTIVE' AND v.status='PUBLISHED' ORDER BY q.sort_order,q.code
            """).query((rs,n) -> {
                var q=new LinkedHashMap<String,Object>();
                q.put("code",rs.getString("code")); q.put("title",rs.getString("title")); q.put("description",rs.getString("description"));
                q.put("repeatType",rs.getString("repeat_type")); q.put("rewardCoins",rs.getLong("reward_coins"));
                q.put("dailyAvailable",!"DAILY".equals(rs.getString("repeat_type")) || selected.contains(rs.getString("code")));
                q.put("periodStart",periodStart(now).toString());
                q.put("resetAt",periodStart(now).plus(java.time.Duration.ofDays(1)).toString());
                q.put("objectiveConfig",json.readTree(rs.getString("config")));
                q.put("chainCode",rs.getString("chain_code")); q.put("chainStep",rs.getObject("chain_step"));
                q.put("prerequisiteCode",rs.getString("prerequisite_code")); q.put("dialog",json.readTree(rs.getString("dialog")));
                q.put("checkpoints",checkpoints.getOrDefault(rs.getObject("id",UUID.class),List.of()));
                q.put("npc",Map.of("code",rs.getString("npc_code"),"name",rs.getString("npc_name"),"position",json.readTree(rs.getString("npc_position"))));
                return (Map<String,Object>)q;
            }).list();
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
        var reached=db.sql("SELECT c.code FROM quest_run_checkpoints r JOIN quest_checkpoints c ON c.id=r.checkpoint_id WHERE r.quest_run_id=? ORDER BY c.sort_order")
            .param(run.get("id")).query(String.class).list();
        var view=new LinkedHashMap<String,Object>();
        view.put("questRunId",run.get("id")); view.put("questCode",code); view.put("status",run.get("status"));
        view.put("currentCount",run.get("current_count")); view.put("targetCount",run.get("target_count"));
        view.put("rewardCoins",run.get("reward_coins_snapshot")); view.put("attemptNo",run.get("attempt_no"));
        view.put("reachedCheckpoints",reached);
        view.put("acceptedAt",instant(run.get("accepted_at"))); view.put("claimedAt",instant(run.get("claimed_at")));
        return view;
    }

    private static String instant(Object value) { return value instanceof java.sql.Timestamp t ? t.toInstant().toString() : null; }

    private JsonNode objective(Object questDefinitionId) {
        return json.readTree(db.sql("SELECT objective_config::text FROM quest_definitions WHERE id=?").param(questDefinitionId).query(String.class).single());
    }

    public Map<String,Object> detail(UUID account,UUID id) { return runView(run(player(account,false),id,false)); }

    @Transactional
    public List<Map<String,Object>> runs(UUID account,String status) {
        UUID p=player(account,true); expireDailies(p);
        if (status!=null && !Set.of("ACCEPTED","IN_PROGRESS","READY_TO_CLAIM","CLAIMED","FAILED","EXPIRED","ABANDONED").contains(status))
            throw new ApiProblem(400,"INVALID_REQUEST","올바른 퀘스트 상태를 입력해 주세요.");
        var query=db.sql("SELECT * FROM quest_runs WHERE player_id=?" + (status==null?"":" AND status=?") + " ORDER BY accepted_at DESC,id DESC").param(p);
        if (status!=null) query.param(status);
        return query.query().listOfRows().stream().map(this::runView).toList();
    }

    @Transactional
    public Result accept(UUID account,String code,String key) {
        UUID p=player(account,true);
        expireDailies(p);
        return operation(p,"QUEST_ACCEPT",key,"accept:"+code,201,op -> {
            var q=db.sql("SELECT q.* FROM quest_definitions q JOIN content_versions v ON v.id=q.content_version_id WHERE q.code=? AND q.status='ACTIVE' AND v.status='PUBLISHED'")
                .param(code).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional().orElseThrow(() -> new ApiProblem(404,"QUEST_NOT_FOUND","퀘스트를 찾을 수 없습니다."));
            if("DAILY".equals(q.get("repeat_type")) && !dailySelection(clock.instant()).contains(code))
                throw new ApiProblem(409,"QUEST_NOT_TODAY","오늘 제공되는 일일 퀘스트가 아닙니다. 수첩에서 오늘의 퀘스트를 확인해 주세요.");
            boolean active=db.sql("SELECT EXISTS(SELECT 1 FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND status IN "+ACTIVE+")")
                .params(p,q.get("id")).query(Boolean.class).single();
            if (active) throw new ApiProblem(409,"QUEST_ALREADY_ACTIVE","이미 진행 중인 퀘스트입니다.");
            int attempt=db.sql("SELECT COALESCE(MAX(attempt_no),0)+1 FROM quest_runs WHERE player_id=? AND quest_definition_id=?")
                .params(p,q.get("id")).query(Integer.class).single();
            if ("ONCE".equals(q.get("repeat_type")) && db.sql("SELECT EXISTS(SELECT 1 FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND status<>'ABANDONED')")
                    .params(p,q.get("id")).query(Boolean.class).single())
                throw new ApiProblem(409,"QUEST_ALREADY_COMPLETED","이미 완료한 퀘스트입니다.");
            JsonNode policy=json.readTree(q.get("objective_config").toString());
            int dailyLimit="DAILY".equals(q.get("repeat_type"))?1:policy.path("dailyLimit").asInt(0);
            if(dailyLimit>0) {
                var start=java.sql.Timestamp.from(periodStart(clock.instant()));
                int today=db.sql("SELECT count(*) FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND status<>'ABANDONED' AND (accepted_at>=? OR claimed_at>=?)")
                    .params(p,q.get("id"),start,start).query(Integer.class).single();
                if(today>=dailyLimit) throw new ApiProblem(409,"QUEST_DAILY_LIMIT","오늘 받을 수 있는 횟수를 모두 사용했어요. 오전 5시에 초기화됩니다.");
            }
            int cooldown=policy.path("cooldownSeconds").asInt(0);
            if(cooldown>0 && db.sql("SELECT EXISTS(SELECT 1 FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND claimed_at>?)")
                .params(p,q.get("id"),java.sql.Timestamp.from(clock.instant().minusSeconds(cooldown))).query(Boolean.class).single())
                throw new ApiProblem(409,"QUEST_COOLDOWN","완료 후 "+(cooldown%60==0?cooldown/60+"분":cooldown+"초")+"이 지나면 다시 받을 수 있어요.");
            if (q.get("prerequisite_quest_id")!=null) {
                boolean cleared=db.sql("SELECT EXISTS(SELECT 1 FROM quest_runs WHERE player_id=? AND quest_definition_id=? AND status='CLAIMED')")
                    .params(p,q.get("prerequisite_quest_id")).query(Boolean.class).single();
                if (!cleared) {
                    var pre=db.sql("SELECT code,title FROM quest_definitions WHERE id=?").param(q.get("prerequisite_quest_id")).query().singleRow();
                    throw new ApiProblem(409,"QUEST_LOCKED","먼저 '"+pre.get("title")+"' 퀘스트를 완료해야 합니다.",Map.of("prerequisiteCode",pre.get("code")));
                }
            }
            JsonNode config=json.readTree(q.get("objective_config").toString());
            // VISIT 목표 수는 저장된 (내리지 않은) 도착 지점 수가 기준이다 (설정 값과 어긋나도 진행 불가 상태가 되지 않게).
            int target="VISIT".equals(config.path("type").asText())
                ? db.sql("SELECT count(*) FROM quest_checkpoints WHERE quest_definition_id=? AND active").param(q.get("id")).query(Integer.class).single()
                : config.path("targetCount").asInt();
            if (target<1) throw new ApiProblem(409,"QUEST_NOT_AVAILABLE","지금은 받을 수 없는 퀘스트입니다.");
            int initialCount=0;
            if ("COLLECT_AND_DELIVER".equals(config.path("type").asText())) {
                int available=db.sql("SELECT COALESCE((SELECT GREATEST(s.quantity-s.reserved_quantity,0) FROM inventory_stacks s JOIN item_definitions i ON i.id=s.item_definition_id WHERE s.player_id=? AND i.code=?),0)")
                    .params(p,config.path("itemCode").asText()).query(Integer.class).single();
                initialCount=Math.min(target,available);
            }
            String initialStatus=initialCount>=target?"READY_TO_CLAIM":initialCount>0?"IN_PROGRESS":"ACCEPTED";
            UUID id=UUID.randomUUID();
            db.sql("INSERT INTO quest_runs(id,player_id,quest_definition_id,attempt_no,status,current_count,target_count,reward_coins_snapshot,content_version_id,accepted_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
                .params(id,p,q.get("id"),attempt,initialStatus,initialCount,target,q.get("reward_coins"),q.get("content_version_id"),java.sql.Timestamp.from(clock.instant())).update();
            return runView(run(p,id,false));
        });
    }

    /** 포기는 지급·소비 없이 실행만 닫는다. 플레이어 잠금으로 보상/진행 요청과 직렬화한다. */
    @Transactional
    public Result abandon(UUID account,UUID runId,String key) {
        UUID p=player(account,true);
        expireDailies(p);
        return operation(p,"QUEST_ABANDON",key,"abandon:"+runId,200,op -> {
            var r=run(p,runId,true);
            if (!Set.of("ACCEPTED","IN_PROGRESS","READY_TO_CLAIM","ABANDONED").contains(r.get("status")))
                throw new ApiProblem(409,"QUEST_NOT_ABANDONABLE","이미 완료되었거나 만료된 퀘스트는 포기할 수 없어요.");
            db.sql("UPDATE quest_runs SET status='ABANDONED' WHERE id=? AND player_id=?").params(runId,p).update();
            return runView(run(p,runId,false));
        });
    }

    private UUID fruit() { return db.sql("SELECT id FROM item_definitions WHERE code='FRUIT'").query(UUID.class).single(); }

    @Transactional
    public Result collect(UUID account,UUID spawnId,UUID runId,String key) {
        UUID p=player(account,true);
        expireDailies(p);
        return operation(p,"COLLECT",key,"collect:"+spawnId+":"+runId,200,op -> {
            var r=run(p,runId,true);
            if (!Set.of("ACCEPTED","IN_PROGRESS").contains(r.get("status")))
                throw new ApiProblem(409,"QUEST_NOT_COLLECTIBLE","과일을 수집할 수 없는 퀘스트 상태입니다.");
            JsonNode config=objective(r.get("quest_definition_id"));
            if (!"COLLECT_AND_DELIVER".equals(config.path("type").asText()) || !"FRUIT".equals(config.path("itemCode").asText()))
                throw new ApiProblem(422,"WRONG_QUEST_TYPE","과일을 모으는 퀘스트가 아닙니다.");
            var spawn=db.sql("SELECT *,(position->>'x')::float8 AS px,(position->>'z')::float8 AS pz,floor(extract(epoch FROM clock_timestamp())/respawn_seconds)::bigint::text AS cycle FROM collectible_spawns WHERE id=? AND active=true")
                .param(spawnId).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional().orElseThrow(() -> new ApiProblem(404,"SPAWN_NOT_FOUND","활성 수집물을 찾을 수 없습니다."));
            UUID item=fruit();
            if (!item.equals(spawn.get("item_definition_id")))
                throw new ApiProblem(422,"WRONG_ITEM","이 퀘스트에서 수집할 수 없는 아이템입니다.");
            // 과일 옆에 있어야 줍는다: 서버가 아는 섬 위치 기준 (요청만으로 섬 어디서나 줍지 못하게)
            double[] at=islandPosition(p,"과일을 주울");
            if (Math.hypot(at[0]-((Number)spawn.get("px")).doubleValue(),at[1]-((Number)spawn.get("pz")).doubleValue())>FRUIT_PICK_RADIUS+POSITION_SLACK)
                throw new ApiProblem(422,"SPAWN_TOO_FAR","과일 가까이 가서 주워 주세요.");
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

    /**
     * VISIT 목표 도착 기록. 지점 반경은 요청 본문 x,z 가 아니라 서버가 섬 WebSocket 으로 받아 둔 위치로 확인한다.
     * 본문 x,z 는 예전 브라우저와의 호환 · 같은 키 재전송 구분용으로만 받는다. 밤 조건 · 실행 상태도 서버가 다시 확인한다.
     */
    @Transactional
    public Result checkpoint(UUID account,UUID runId,String code,double x,double z,String key) {
        UUID p=player(account,true);
        expireDailies(p);
        return operation(p,"QUEST_CHECKPOINT",key,"checkpoint:"+runId+":"+code+":"+x+":"+z,200,op -> {
            var r=run(p,runId,true);
            if (!Set.of("ACCEPTED","IN_PROGRESS").contains(r.get("status")))
                throw new ApiProblem(409,"QUEST_NOT_IN_PROGRESS","진행 중인 퀘스트가 아닙니다.");
            if (!"VISIT".equals(objective(r.get("quest_definition_id")).path("type").asText()))
                throw new ApiProblem(422,"WRONG_QUEST_TYPE","장소를 찾아가는 퀘스트가 아닙니다.");
            var c=db.sql("SELECT id,label,(position->>'x')::float8 AS x,(position->>'z')::float8 AS z,radius::float8 AS radius,night_only FROM quest_checkpoints WHERE quest_definition_id=? AND code=? AND active")
                .params(r.get("quest_definition_id"),code).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).optional()
                .orElseThrow(() -> new ApiProblem(404,"CHECKPOINT_NOT_FOUND","이 퀘스트의 목표 장소가 아닙니다."));
            double[] at=islandPosition(p,"장소 도착을 기록할");
            double distance=Math.hypot(at[0]-((Number)c.get("x")).doubleValue(),at[1]-((Number)c.get("z")).doubleValue());
            if (distance>((Number)c.get("radius")).doubleValue()+POSITION_SLACK)
                throw new ApiProblem(422,"CHECKPOINT_TOO_FAR",c.get("label")+" 가까이 가야 기록돼요.");
            if (Boolean.TRUE.equals(c.get("night_only")) && !islandNight(clock.instant()))
                throw new ApiProblem(422,"CHECKPOINT_NOT_NIGHT","해가 진 뒤(저녁 8시~새벽 5시)에 다시 와 주세요.",
                    Map.of("islandHour",Math.floor(islandHour(clock.instant())*10)/10));
            int inserted=db.sql("INSERT INTO quest_run_checkpoints(quest_run_id,checkpoint_id) VALUES(?,?) ON CONFLICT DO NOTHING")
                .params(runId,c.get("id")).update();
            if (inserted==0) throw new ApiProblem(409,"CHECKPOINT_ALREADY_REACHED","이미 기록한 장소입니다.");
            int count=db.sql("SELECT count(*) FROM quest_run_checkpoints r JOIN quest_checkpoints c ON c.id=r.checkpoint_id WHERE r.quest_run_id=? AND c.active").param(runId).query(Integer.class).single();
            String state=count>=((Number)r.get("target_count")).intValue()?"READY_TO_CLAIM":"IN_PROGRESS";
            db.sql("UPDATE quest_runs SET current_count=?,status=? WHERE id=?").params(count,state,runId).update();
            var result=new LinkedHashMap<String,Object>();
            result.put("checkpointCode",code); result.put("questRun",runView(run(p,runId,false)));
            return result;
        });
    }

    @Transactional
    public Result claim(UUID account,UUID runId,String key) {
        UUID p=player(account,true);
        expireDailies(p);
        return operation(p,"QUEST_CLAIM",key,"claim:"+runId,201,op -> {
            var r=run(p,runId,true);
            if ("CLAIMED".equals(r.get("status"))) throw new ApiProblem(409,"QUEST_ALREADY_CLAIMED","이미 보상을 받은 퀘스트입니다.");
            int target=((Number)r.get("target_count")).intValue();
            boolean deliver="COLLECT_AND_DELIVER".equals(objective(r.get("quest_definition_id")).path("type").asText());
            if (!"READY_TO_CLAIM".equals(r.get("status")))
                throw new ApiProblem(422,"QUEST_NOT_READY",deliver?"과일 "+target+"개를 모두 모아야 합니다.":"목표 장소를 모두 찾아가야 합니다.",
                    Map.of("currentCount",r.get("current_count"),"targetCount",target));
            List<Map<String,Object>> consumed=List.of();
            if (deliver) {
                UUID item=fruit();
                var stock=db.sql("SELECT quantity,reserved_quantity FROM inventory_stacks WHERE player_id=? AND item_definition_id=? FOR UPDATE")
                    .params(p,item).query().singleRow();
                if (((Number)stock.get("quantity")).intValue()-((Number)stock.get("reserved_quantity")).intValue()<target)
                    throw new ApiProblem(422,"INSUFFICIENT_FRUIT","전달할 과일이 부족합니다.");
                db.sql("UPDATE inventory_stacks SET quantity=quantity-?,row_version=row_version+1 WHERE player_id=? AND item_definition_id=?")
                    .params(target,p,item).update();
                db.sql("INSERT INTO item_transactions(id,player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'QUEST_CONSUME',?,?)")
                    .params(UUID.randomUUID(),p,item,-target,runId,op).update();
                consumed=List.of(Map.of("itemCode","FRUIT","quantity",target));
            }
            long reward=com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db,p,
                com.ssafy.seoulisland.economy.CoinReasonType.QUEST_REWARD,((Number)r.get("reward_coins_snapshot")).longValue());
            long granted=softCapped(p,reward);
            long balance=granted<=0?balance(p):db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                .params(granted,p).query(Long.class).single();
            if (granted>0) db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'QUEST_REWARD',?,?)")
                .params(UUID.randomUUID(),p,granted,balance,runId,op).update();
            if (income!=null&&reward>0) income.record(p,com.ssafy.seoulisland.economy.IncomeSource.DELIVERY,reward,granted,com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS,clock.instant());
            db.sql("UPDATE quest_runs SET status='CLAIMED',claimed_at=? WHERE id=?").params(java.sql.Timestamp.from(clock.instant()),runId).update();
            return Map.of("operationId",op,"questRunStatus","CLAIMED","consumedItems",consumed,"grantedCoins",granted,"coinBalance",balance);
        });
    }

    public Map<String,Object> inventory(UUID account) {
        UUID p=player(account,false);
        var items=db.sql("SELECT i.code,s.quantity,s.reserved_quantity FROM inventory_stacks s JOIN item_definitions i ON i.id=s.item_definition_id WHERE s.player_id=? AND i.code NOT IN ('PROPERTY_BREAD','PROPERTY_FLOWER','PROPERTY_BOOK') UNION ALL SELECT item_code AS code,quantity,0 AS reserved_quantity FROM customization_stock WHERE player_id=? ORDER BY code")
            .params(p,p).query((rs,n) -> Map.<String,Object>of("itemCode",rs.getString("code"),"quantity",rs.getInt("quantity"),"reservedQuantity",rs.getInt("reserved_quantity"))).list();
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
        // reason_id 는 NULL 일 수 있다 (ADMIN_ADJUSTMENT 등). Map.of 는 null 값을 거부하므로 LinkedHashMap 을 쓴다.
        var items=page.stream().map(r -> {
            var item=new LinkedHashMap<String,Object>();
            item.put("id",r.get("id")); item.put("amount",r.get("amount")); item.put("balanceAfter",r.get("balance_after"));
            item.put("reasonType",r.get("reason_type")); item.put("reasonId",r.get("reason_id"));
            item.put("createdAt",((java.sql.Timestamp)r.get("created_at")).toInstant().toString());
            return item;
        }).toList();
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
