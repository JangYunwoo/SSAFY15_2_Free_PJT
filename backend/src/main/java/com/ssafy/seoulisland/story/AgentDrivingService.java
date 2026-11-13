package com.ssafy.seoulisland.story;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.security.SecureRandom;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import com.ssafy.seoulisland.agent.AgentAccounts;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.island.IslandDrivingObserver;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;

@Service
public class AgentDrivingService implements IslandDrivingObserver {
    private final JdbcClient db;
    private final AgentAccounts agents;
    private final IslandPositions positions;
    private final JsonMapper json;
    private final TransactionTemplate transactions;
    private final SecureRandom random = new SecureRandom();
    private final Map<UUID,Session> sessions = new ConcurrentHashMap<>();
    private static final class Session {
        final UUID id,player; String nickname; double x,z,heading; final AgentDrivingExam exam; final long started;
        volatile long lastPose; long saved; volatile boolean closed, overflow, drivingStarted;
        final java.util.concurrent.ConcurrentLinkedQueue<AgentDrivingExam.Pose> pending = new java.util.concurrent.ConcurrentLinkedQueue<>();
        Session(UUID id,UUID player,AgentDrivingExam exam,long now){this.id=id;this.player=player;this.exam=exam;this.started=now;this.lastPose=now;}
    }
    public AgentDrivingService(JdbcClient db,AgentAccounts agents,IslandPositions positions,JsonMapper json,PlatformTransactionManager tm){
        this.db=db;this.agents=agents;this.positions=positions;this.json=json;this.transactions=new TransactionTemplate(tm);
    }
    void requireAgent(UUID player){if(!agents.isAgent(player))throw new ApiProblem(403,"AGENT_REQUIRED","에이전트 계정만 사용할 수 있어요.");}
    public Map<String,Object> profile(UUID player){
        requireAgent(player);
        db.sql("""
            INSERT INTO agent_driving_skills(player_id,steering,braking,parking,reaction,speed_control)
            VALUES (?,?,?,?,?,?) ON CONFLICT(player_id) DO NOTHING
            """).params(player,.15+random.nextDouble()*.65,.15+random.nextDouble()*.65,.15+random.nextDouble()*.65,.15+random.nextDouble()*.65,.15+random.nextDouble()*.65).update();
        recoverInterrupted(player);
        var out=new LinkedHashMap<String,Object>(db.sql("SELECT steering,braking,parking,reaction,speed_control AS \"speedControl\",attempts,next_attempt_at AS \"nextAttemptAt\" FROM agent_driving_skills WHERE player_id=?").param(player).query((rs,i)->{
            var m=new LinkedHashMap<String,Object>();for(String key:List.of("steering","braking","parking","reaction","speedControl"))m.put(key,rs.getDouble(key));m.put("attempts",rs.getInt("attempts"));var next=rs.getTimestamp("nextAttemptAt");m.put("nextAttemptAt",next==null?null:next.toInstant().toString());return m;
        }).single());
        out.put("licensed",db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(player).query(Boolean.class).single());return out;
    }
    public synchronized Map<String,Object> start(UUID player){
        requireAgent(player);
        double[] at=positions.outdoorPositionOf(player);var pose=AgentDrivingExam.SPEC.path("start");
        if(at==null||Math.hypot(at[0]-pose.path("x").asDouble(),at[1]-pose.path("z").asDouble())>4)throw new ApiProblem(409,"LICENSE_START_POSITION","출발선 근처에서 접수해 주세요.");
        profile(player);
        return transactions.execute(tx->{
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
            if(db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(player).query(Boolean.class).single())throw new ApiProblem(409,"ALREADY_LICENSED","이미 면허를 취득했어요.");
            var next=db.sql("SELECT next_attempt_at FROM agent_driving_skills WHERE player_id=?").param(player).query(Timestamp.class).optional().orElse(null);
            if(next!=null&&next.toInstant().isAfter(Instant.now()))throw new ApiProblem(409,"LICENSE_RETRY_LATER","다른 생활을 한 뒤 다시 응시해 주세요.");
            Session old=sessions.get(player);if(old!=null&&!old.closed)throw new ApiProblem(409,"LICENSE_ALREADY_RUNNING","진행 중인 시험이 있어요.");
            UUID id=UUID.randomUUID();var exam=new AgentDrivingExam(random.nextInt(3),random.nextInt(Integer.MAX_VALUE));
            db.sql("INSERT INTO driving_license_tests(id,player_id,started_at,agent_exam) VALUES (?,?,clock_timestamp(),?::jsonb)").params(id,player,json.writeValueAsString(exam.view())).update();
            var session=new Session(id,player,exam,System.currentTimeMillis());session.nickname=db.sql("SELECT nickname FROM players WHERE id=?").param(player).query(String.class).single();sessions.put(player,session);
            var out=view(session);out.put("profile",profile(player));return out;
        });
    }
    @Override public void moved(UUID player,double x,double z,double heading,boolean driving,long at){
        Session s=sessions.get(player);if(s==null)return;
        if(s.closed)return;
        if(!s.drivingStarted){if(!driving)return;s.drivingStarted=true;}
        s.lastPose=at;
        if(s.pending.size()>=40){s.overflow=true;return;}
        s.pending.add(new AgentDrivingExam.Pose(x,z,heading,driving,at));
    }
    public Map<String,Object> get(UUID player,UUID id){
        requireAgent(player);Session s=sessions.get(player);
        if(s!=null&&s.id.equals(id)){synchronized(s){return view(s);}}
        profile(player);
        String data=db.sql("SELECT agent_exam::text FROM driving_license_tests WHERE id=? AND player_id=? AND agent_exam IS NOT NULL").params(id,player).query(String.class).optional().orElseThrow(()->new ApiProblem(404,"LICENSE_TEST_NOT_FOUND","시험 기록이 없어요."));
        var out=new LinkedHashMap<String,Object>();out.put("attemptId",id);out.put("exam",json.readTree(data));out.put("committed",true);return out;
    }
    public void cancel(UUID player,UUID id){requireAgent(player);Session s=sessions.get(player);if(s!=null&&s.id.equals(id))synchronized(s){if(!s.closed&&s.exam.status.equals("running")){s.exam.status="interrupted";s.exam.reason="cancelled";}}}
    private void recoverInterrupted(UUID player){
        transactions.executeWithoutResult(tx->{
            db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
            Session active=sessions.get(player);if(active!=null&&!active.closed)return;
            int recovered=db.sql("UPDATE driving_license_tests SET status='ABANDONED',finished_at=now(),reject_reason='executor_restart',agent_exam=jsonb_set(jsonb_set(agent_exam,'{status}',to_jsonb('interrupted'::text)),'{reason}',to_jsonb('executor_restart'::text)) WHERE player_id=? AND status='OPEN' AND agent_exam IS NOT NULL").param(player).update();
            if(recovered>0)db.sql("UPDATE agent_driving_skills SET next_attempt_at=GREATEST(next_attempt_at,?) WHERE player_id=?").params(Timestamp.from(Instant.now().plusSeconds(120)),player).update();
        });
    }
    private Map<String,Object> view(Session s){var out=new LinkedHashMap<String,Object>();out.put("attemptId",s.id);out.put("exam",s.exam.view());out.put("committed",s.closed);return out;}
    public List<Map<String,Object>> active(){var out=new ArrayList<Map<String,Object>>();for(var s:sessions.values())synchronized(s){if(!s.closed){var v=view(s);v.put("playerId",s.player);v.put("nickname",s.nickname);v.put("x",s.x);v.put("z",s.z);v.put("heading",s.heading);out.add(v);}}return out;}
    @Scheduled(fixedDelay=500)
    public void flush(){
        long now=System.currentTimeMillis();
        for(Session s:sessions.values()){
            final boolean ended;final String status,reason,trained;final Map<String,Object> state;
            synchronized(s){
                if(s.closed){if(now-s.lastPose>60_000)sessions.remove(s.player,s);continue;}
                AgentDrivingExam.Pose pose;
                while((pose=s.pending.poll())!=null){s.x=pose.x();s.z=pose.z();s.heading=pose.heading();s.exam.accept(pose);}
                if(s.exam.status.equals("running")&&(s.overflow||now-s.lastPose>3000)){s.exam.status="interrupted";s.exam.reason="connection_gap";}
                if(s.exam.status.equals("running")&&now-s.started>185_000)s.exam.fail("time_limit");
                ended=!s.exam.status.equals("running");if(!ended&&now-s.saved<1000)continue;
                state=s.exam.view();reason=s.exam.reason;trained=s.exam.section();
                status=!ended?"OPEN":s.exam.status.equals("passed")?"PASSED":s.exam.status.equals("failed")?"REJECTED":"ABANDONED";
            }
            // No island/session monitor may be held across database work.
            transactions.executeWithoutResult(tx->{
                int changed=db.sql("UPDATE driving_license_tests SET agent_exam=?::jsonb,status=?,finished_at=CASE WHEN ? THEN now() ELSE NULL END,reject_reason=? WHERE id=? AND status='OPEN'")
                    .params(json.writeValueAsString(state),status,ended,reason,s.id).update();
                if(changed==0)return;
                if(ended){
                    if(status.equals("PASSED"))db.sql("INSERT INTO player_driving_licenses(player_id) VALUES (?) ON CONFLICT(player_id) DO NOTHING").param(s.player).update();
                    if(!status.equals("ABANDONED")){
                        double steer=trained.equals("curve")?.12:.04,brake=trained.equals("stop")||trained.equals("light")?.15:.04,park=trained.equals("park")?.15:.03;
                        db.sql("UPDATE agent_driving_skills SET attempts=attempts+1,steering=LEAST(1,steering+?),braking=LEAST(1,braking+?),parking=LEAST(1,parking+?),reaction=LEAST(1,reaction+.06),speed_control=LEAST(1,speed_control+.06),next_attempt_at=? WHERE player_id=?")
                            .params(steer,brake,park,Timestamp.from(Instant.now().plusSeconds(600+random.nextInt(1200))),s.player).update();
                    }else db.sql("UPDATE agent_driving_skills SET next_attempt_at=? WHERE player_id=?").params(Timestamp.from(Instant.now().plusSeconds(120)),s.player).update();
                }
            });
            synchronized(s){s.saved=now;if(ended)s.closed=true;}
        }
    }
}
