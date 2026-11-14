package com.ssafy.seoulisland.survival;

import java.util.*;
import java.io.ByteArrayOutputStream;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@com.ssafy.seoulisland.ops.role.ConditionalOnAppRole(com.ssafy.seoulisland.ops.role.AppRole.ARENA)
@Component
public class BattleStore {
    /** 경기 요약 (5번 추가할 일 B-2): 모드 · 사람 수는 서버 메모리의 방에서만 만든다 */
    public record Start(UUID id,String ruleVersion,String gameMode,int humans) {
        public Start(UUID id,String ruleVersion){this(id,ruleVersion,null,0);}
    }
    /** battle_matches.end_reason 값 (CHECK 제약과 같은 목록) */
    static final String COUNTDOWN_CANCEL="countdown_cancel",SERVER_STOP="server_stop",ALL_LEFT=BattleMatch.ALL_LEFT;
    /** left = 경기 중에 나간 참가자 (공통 경험치 0), engaged = 총을 줍거나 쏘거나 피해를 줌 (잠수 아님 · 스토리 여권 판정) */
    public record Row(UUID playerId,int placement,int kills,long damage,double survived,boolean left,boolean engaged) {
        public Row(UUID playerId,int placement,int kills,long damage,double survived,boolean left){this(playerId,placement,kills,damage,survived,left,true);}
        public Row(UUID playerId,int placement,int kills,long damage,double survived){this(playerId,placement,kills,damage,survived,false);}
    }
    /** 친구와 연습 경기의 사람 결과 (경험치 · 냥 없음, 스토리 판정용). participants = 봇 포함 */
    public record PracticeResult(UUID id,String difficulty,int participants,List<Row> rows,double elapsedSeconds) {
        public PracticeResult { rows=List.copyOf(rows); }
        public PracticeResult(UUID id,String difficulty,int participants,List<Row> rows){this(id,difficulty,participants,rows,0);}
    }
    static boolean engaged(BattleMatch.Fighter p){return p.telemetry.firstWeaponAt!=null||p.telemetry.shotsFired>0||p.damage>0||p.kills>0;}
    static Row rowOf(BattleMatch.Fighter p){return new Row(p.id,Math.max(1,p.placement),p.kills,Math.round(p.damage),p.survived,p.left,engaged(p));}
    /** elapsedSeconds = 서버가 센 경기 초 (match.elapsed), endReason = 서버가 정한 끝난 이유 (match.endReason) */
    /** simulated = 사람이 안 와서 에이전트끼리 돌린 가상 경기 (경험치 · 냥 절반, 시즌 순위 제외) */
    public record Result(UUID id,List<Row> rows,double elapsedSeconds,String endReason,boolean simulated) {
        public Result { rows=List.copyOf(rows); }
        public Result(UUID id,List<Row> rows,double elapsedSeconds,String endReason){this(id,rows,elapsedSeconds,endReason,false);}
        public Result(UUID id,List<Row> rows){this(id,rows,0,null);}
    }
    static Start startOf(BattleMatch match){
        synchronized(match){
            BattleMatch.require(!match.practice,"친구와 연습 경기는 대전 기록에 저장하지 않아요");
            int humans=0;for(BattleMatch.Fighter p:match.players.values())if(!p.bot)humans++;
            return new Start(match.id,BattleRules.DATA.path("version").asText(),match.gameMode,humans);
        }
    }
    static Result resultOf(BattleMatch match){
        synchronized(match){
            BattleMatch.require(!match.practice,"친구와 연습 경기는 대전 기록에 저장하지 않아요");
            List<Row> rows=new ArrayList<>(match.players.size());
            for(BattleMatch.Fighter p:match.players.values())rows.add(rowOf(p));
            return new Result(match.id,rows,match.elapsed,match.endReason);
        }
    }
    static PracticeResult practiceResultOf(BattleMatch match){
        synchronized(match){
            BattleMatch.require(match.practice,"친구와 연습 경기만 연습 기록으로 저장해요");
            List<Row> rows=new ArrayList<>();
            for(BattleMatch.Fighter p:match.players.values())if(!p.bot)rows.add(rowOf(p));
            return new PracticeResult(match.id,match.difficulty,match.players.size(),rows,match.elapsed);
        }
    }
    private final JdbcClient db;
    private final JsonMapper mapper;
    final UUID runId=UUID.randomUUID();
    public BattleStore(JdbcClient db,JsonMapper mapper){this.db=db;this.mapper=mapper;}
    /** 공통 숙련 경험치 (없으면 건너뜀) */
    private com.ssafy.seoulisland.game.xp.GameXpService gameXp;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void gameXpService(com.ssafy.seoulisland.game.xp.GameXpService gameXp){this.gameXp=gameXp;}
    /** 배틀로얄 순위 코인 (13번 7장, 없으면 건너뜀) */
    private BattleRewards rewards;
    @org.springframework.beans.factory.annotation.Autowired(required=false) void battleRewards(BattleRewards rewards){this.rewards=rewards;}
    @Transactional
    public void abortPreviousRun(){
        db.sql("UPDATE battle_matches SET status='aborted',finished_at=now(),end_reason=:reason WHERE status='playing' AND server_run_id<>:run").param("run",runId).param("reason",SERVER_STOP).update();
    }
    public Object artworks(UUID player){
        Map<String,Object> out=new LinkedHashMap<>();
        db.sql("SELECT category_id,revision,art_data FROM battle_artworks WHERE player_id=:p").param("p",player)
          .query((r,n)->{out.put(r.getString(1),BattleMatch.map("revision",r.getInt(2),"art",mapper.readTree(r.getString(3))));return true;}).list();
        return out;
    }
    public JsonNode bank(UUID player){
        JsonNode full=mapper.valueToTree(artworks(player));Map<String,Object> compact=new LinkedHashMap<>();
        full.properties().forEach(entry->compact.put(entry.getKey(),BattleMatch.map("revision",entry.getValue().path("revision").asInt(),"art",compactArt(entry.getValue().path("art")))));
        return mapper.valueToTree(compact);
    }
    // Cosmetic-only roster data. Category rules still own zoom, spread and damage.
    static Map<String,Object> compactArt(JsonNode art){
        JsonNode pixels=art.path("pixels");byte[] bytes=new byte[pixels.size()];
        for(int i=0;i<bytes.length;i++)bytes[i]=(byte)pixels.get(i).asInt();
        Map<String,Object> out=BattleMatch.map("pixels64",Base64.getEncoder().encodeToString(bytes),"grip",art.path("grip"),"muzzle",art.path("muzzle"));
        JsonNode scope=art.path("scope");
        if(scope.isObject()){
            Map<String,Object> optic=BattleMatch.map("enabled",scope.path("enabled").asBoolean(),"integrated",scope.path("integrated").asBoolean(),"reticle",pixelRuns(scope.path("pixels")));
            if(scope.has("anchor"))optic.put("anchor",scope.path("anchor"));
            if(scope.path("bodyPixels").isArray())optic.put("body",pixelRuns(scope.path("bodyPixels")));
            out.put("scope",optic);
        }
        return out;
    }
    private static Object pixelRuns(JsonNode pixels){
        if(!pixels.isArray()||pixels.size()%4!=0)return null;
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        for(int start=0;start<pixels.size();){
            int count=1;
            while(count<65535&&start+(count+1)*4<=pixels.size()){
                boolean same=true;
                for(int channel=0;channel<4;channel++)if(pixels.get(start+channel).asInt()!=pixels.get(start+count*4+channel).asInt()){same=false;break;}
                if(!same)break;count++;
            }
            bytes.write(count>>>8);bytes.write(count&255);
            for(int channel=0;channel<4;channel++)bytes.write(pixels.get(start+channel).asInt());
            start+=count*4;
        }
        return BattleMatch.map("pixelCount",pixels.size()/4,"runs64",Base64.getEncoder().encodeToString(bytes.toByteArray()));
    }
    @Transactional
    public void startedSnapshot(Start match){
        Integer humans=match.gameMode()==null?null:match.humans();
        int changed=db.sql("UPDATE battle_matches SET status='playing',server_run_id=:run,started_at=now(),finished_at=NULL,end_reason=NULL,game_mode=:mode,humans=:humans WHERE id=:id AND status<>'finished'")
          .param("id",match.id()).param("run",runId).param("mode",match.gameMode()).param("humans",humans).update();
        if(changed==0)changed=db.sql("INSERT INTO battle_matches(id,rule_version,server_run_id,status,game_mode,humans) VALUES(:id,:v,:run,'playing',:mode,:humans) ON CONFLICT DO NOTHING")
          .param("id",match.id()).param("v",match.ruleVersion()).param("run",runId).param("mode",match.gameMode()).param("humans",humans).update();
        BattleMatch.require(changed==1,"이미 확정된 경기는 다시 시작할 수 없어요");
    }
    @Transactional
    public void aborted(UUID id,String reason){
        BattleMatch.require(COUNTDOWN_CANCEL.equals(reason)||SERVER_STOP.equals(reason)||ALL_LEFT.equals(reason),"알 수 없는 중단 이유예요");
        db.sql("UPDATE battle_matches SET status='aborted',finished_at=now(),end_reason=:reason WHERE id=:id AND status='playing'").param("id",id).param("reason",reason).update();
    }
    /**
     * 관리자 강제 종료 기록 (5번 추가할 일 A-3). auditId 는 arena 가 정하고 재시도해도 같다.
     * hasRow = 대전 경기 (battle_matches 행이 있을 수 있음). 연습판 · 행 없는 대기실은 감사 로그만.
     */
    public record AdminEndRecord(UUID matchId,UUID adminPlayerId,String reason,String requestIp,String requestId,Map<String,Object> payload,UUID auditId,boolean hasRow) {
        public AdminEndRecord { payload=payload==null?Map.of():Collections.unmodifiableMap(new LinkedHashMap<>(payload)); }
    }
    /** 한 트랜잭션: 경기 행을 aborted · admin 으로 (아직 playing 일 때만, 결과 · 경험치는 쓰지 않는다) + 감사 로그 한 줄 (같은 auditId 는 한 줄) */
    @Transactional
    public void adminEnded(AdminEndRecord e){
        if(e.hasRow())db.sql("UPDATE battle_matches SET status='aborted',end_reason='admin',ended_by=:admin,finished_at=now() WHERE id=:id AND status='playing'")
            .param("id",e.matchId()).param("admin",e.adminPlayerId()).update();
        db.sql("INSERT INTO admin_actions(id,admin_player_id,action,target_type,target_id,reason,payload,request_ip,request_id) VALUES(:audit,:admin,'BATTLE_FORCE_END','battle_match',:target,:reason,CAST(:payload AS jsonb),:ip,:requestId) ON CONFLICT (id) DO NOTHING")
            .param("audit",e.auditId()).param("admin",e.adminPlayerId()).param("target",e.matchId().toString()).param("reason",e.reason())
            .param("payload",mapper.writeValueAsString(e.payload())).param("ip",e.requestIp()).param("requestId",e.requestId()).update();
    }
    @Transactional
    public void finishedSnapshot(Result match){
        String status=db.sql("SELECT status FROM battle_matches WHERE id=:id FOR UPDATE").param("id",match.id()).query(String.class).single();
        if(status.equals("finished"))return;
        BattleMatch.require(status.equals("playing"),"종료된 경기를 다시 확정할 수 없어요");
        for(Row p:match.rows()){
            db.sql("INSERT INTO battle_results(match_id,player_id,placement,kills,damage,survived,left_match,engaged) VALUES(:m,:p,:rank,:kills,:damage,:time,:left,:engaged) ON CONFLICT DO NOTHING")
              .param("m",match.id()).param("p",p.playerId()).param("rank",p.placement()).param("kills",p.kills()).param("damage",p.damage()).param("time",p.survived()).param("left",p.left()).param("engaged",p.engaged()).update();
            if(gameXp!=null)gameXp.grant(match.simulated()?BattleXp.simulated(match.id(),p,match.rows().size()):BattleXp.award(match.id(),p,match.rows().size()));
        }
        db.sql("UPDATE battle_matches SET status='finished',finished_at=now(),elapsed_seconds=:elapsed,end_reason=:reason WHERE id=:id")
          .param("id",match.id()).param("elapsed",match.elapsedSeconds()).param("reason",match.endReason()).update();
        // 13번 7장: 확정된(finished) 경기만 순위 코인 — 같은 트랜잭션 · 경기 행 잠금 뒤 (두 번 확정돼도 위에서 돌아감)
        if(rewards!=null)rewards.pay(match.id(),match.rows(),match.simulated());
    }
    /** 에이전트끼리 가상 경기: 경기 행을 simulated 로 만들고 보통 끝난 경기와 같은 길로 결과 · 경험치 · 냥 (절반) */
    @Transactional
    public void simulatedSnapshot(Result match,String gameMode){
        BattleMatch.require(match.simulated(),"가상 경기만 저장해요");
        db.sql("INSERT INTO battle_matches(id,rule_version,server_run_id,status,game_mode,humans,simulated) VALUES(:id,:v,:run,'playing',:mode,0,true)")
          .param("id",match.id()).param("v",BattleRules.DATA.path("version").asText()).param("run",runId).param("mode",gameMode).update();
        finishedSnapshot(match);
    }
    /** 친구와 연습 경기 결과: 사람 줄만, 같은 경기는 한 번만. 경험치 · 시즌 점수 · 냥은 없다 */
    @Transactional
    public void practiceFinished(PracticeResult match){
        for(Row p:match.rows())
            db.sql("INSERT INTO battle_practice_results(match_id,player_id,difficulty,placement,participants,kills,damage,survived,engaged,left_match,match_elapsed_seconds) VALUES(:m,:p,:d,:rank,:n,:kills,:damage,:time,:engaged,:left,:elapsed) ON CONFLICT DO NOTHING")
              .param("m",match.id()).param("p",p.playerId()).param("d",match.difficulty()).param("rank",p.placement()).param("n",match.participants())
              .param("kills",p.kills()).param("damage",p.damage()).param("time",p.survived()).param("engaged",p.engaged()).param("left",p.left()).param("elapsed",match.elapsedSeconds()).update();
    }
    public Object history(UUID player){
        return db.sql("SELECT r.match_id,r.placement,r.kills,r.damage,r.survived,m.finished_at FROM battle_results r JOIN battle_matches m ON m.id=r.match_id WHERE r.player_id=:p AND m.status='finished' ORDER BY m.finished_at DESC LIMIT 20").param("p",player).query().listOfRows();
    }
}
