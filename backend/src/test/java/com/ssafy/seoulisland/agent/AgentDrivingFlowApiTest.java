package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.context.annotation.Import;
import com.ssafy.seoulisland.support.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.story.AgentDrivingService;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
@Import(FakeIslandPositions.Config.class)
class AgentDrivingFlowApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate db;
    @Autowired FakeIslandPositions positions;
    @Autowired AgentDrivingService exams;
    @Autowired AgentShowroom showroom;
    private record Actor(ApiClient api,String cookie,UUID player,UUID account){}
    private Actor actor(){
        var api=new ApiClient(port);String login="dr"+UUID.randomUUID().toString().replace("-","").substring(0,12);
        db.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,'{}'::jsonb)",login,login.substring(0,8));
        api.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",login.substring(0,8)),null);
        String cookie=api.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        UUID p=UUID.fromString((String)api.send("GET","/api/v1/me",null,cookie).child("player").get("id"));
        UUID a=db.queryForObject("SELECT account_id FROM players WHERE id=?",UUID.class,p);
        return new Actor(api,cookie,p,a);
    }
    @Test void skillsAreStableAndLegacyFastPassIsBlocked(){
        var a=actor();positions.put(a.player,47.5,-98.1);
        var first=exams.profile(a.player);var second=exams.profile(a.player);
        assertThat(first).isEqualTo(second);
        assertThat((double)first.get("parking")).isBetween(.15,.8);
        assertThat(a.api.send("POST","/api/v1/me/main-story/license/test",null,a.cookie).status()).isEqualTo(422);
        var started=exams.start(a.player);UUID id=(UUID)started.get("attemptId");
        exams.cancel(a.player,id);exams.flush();
        assertThat(db.queryForObject("SELECT status FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("ABANDONED");
        assertThat(db.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?",Long.class,a.player)).isZero();
        assertThat(exams.profile(a.player).get("attempts")).isEqualTo(0);
    }
    @Test void restartCannotReturnRunningCommittedExam(){
        var a=actor();UUID id=UUID.randomUUID();
        db.update("INSERT INTO driving_license_tests(id,player_id,agent_exam) VALUES (?,?,'{\"status\":\"running\"}'::jsonb)",id,a.player);
        var result=exams.get(a.player,id);
        assertThat(result.get("committed")).isEqualTo(true);
        assertThat(db.queryForObject("SELECT status FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("ABANDONED");
        assertThat(db.queryForObject("SELECT agent_exam->>'status' FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("interrupted");
        assertThat(exams.profile(a.player).get("attempts")).isEqualTo(0);
        assertThat(exams.profile(a.player).get("nextAttemptAt")).isNotNull();
    }
    @Test void restartThenStartPersistsRecoveryAndCooldownBeforeRejectingRetry(){
        var a=actor();positions.put(a.player,47.5,-98.1);UUID id=UUID.randomUUID();
        db.update("INSERT INTO driving_license_tests(id,player_id,agent_exam) VALUES (?,?,'{\"status\":\"running\"}'::jsonb)",id,a.player);
        org.assertj.core.api.Assertions.assertThatThrownBy(()->exams.start(a.player)).hasMessageContaining("다른 생활");
        assertThat(db.queryForObject("SELECT status FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("ABANDONED");
        assertThat(db.queryForObject("SELECT agent_exam->>'status' FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("interrupted");
        var next=exams.profile(a.player).get("nextAttemptAt");
        assertThat(next).isNotNull();
        exams.get(a.player,id);
        assertThat(exams.profile(a.player).get("nextAttemptAt")).isEqualTo(next);
        db.update("UPDATE agent_driving_skills SET next_attempt_at=now()-interval '1 second' WHERE player_id=?",a.player);
        assertThat(exams.start(a.player).get("attemptId")).isNotEqualTo(id);
    }
    @Test void showroomRequiresLicenseAndLocationAndCreatesOneSelectedCar(){
        var a=actor();db.update("UPDATE players SET coin_balance=1000000 WHERE id=?",a.player);
        var me=new PlayerPrincipal(a.account,a.player,"test");
        String code=freeModel();
        positions.put(a.player,57.5775,-87.8);
        org.assertj.core.api.Assertions.assertThatThrownBy(()->showroom.buy(me,code,"no-license")).hasMessageContaining("면허");
        db.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",a.player);
        positions.put(a.player,0,0);
        org.assertj.core.api.Assertions.assertThatThrownBy(()->showroom.buy(me,code,"away")).hasMessageContaining("매장");
        positions.put(a.player,57.5775,-87.8);
        var one=showroom.buy(me,code,"purchase-1");long balance=db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,a.player);
        db.update("DELETE FROM player_vehicle_selections WHERE player_id=?",a.player);
        var replay=showroom.buy(me,code,"purchase-1");
        assertThat(replay.body()).isEqualTo(one.body());
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,a.player)).isEqualTo(balance);
        assertThat(db.queryForObject("SELECT count(*) FROM agent_showroom_purchases WHERE player_id=?",Long.class,a.player)).isEqualTo(1);
        assertThat(db.queryForObject("SELECT count(*) FROM player_vehicle_selections s JOIN vehicle_instances v ON v.owned_asset_id=s.vehicle_asset_id WHERE s.player_id=? AND v.model_code=? AND v.procedural_creator_player_id IS NULL",Long.class,a.player,code)).isEqualTo(1);
        db.update("UPDATE owned_assets SET lifecycle_status='BURNED' WHERE id=(SELECT vehicle_asset_id FROM agent_showroom_purchases WHERE player_id=? AND model_code=?)",a.player,code);
        @SuppressWarnings("unchecked") var offers=(List<Map<String,Object>>)showroom.offers(me).get("models");
        assertThat(offers).noneMatch(m->code.equals(m.get("modelCode")));
    }
    /** 아직 아무도 안 산 매장 차 (차 한 종류는 에이전트 한 명만 — 다른 테스트가 산 차를 피한다) */
    private String freeModel(){
        return db.queryForObject("SELECT model_code FROM vehicle_models WHERE starter=FALSE AND status='ACTIVE' AND model_code<>'racing-f1' AND model_code NOT IN (SELECT model_code FROM player_vehicle_models) ORDER BY sort_order LIMIT 1",String.class);
    }
    @Test void oneShowroomCarBelongsToOneAgent(){
        var a=actor();var b=actor();
        for(var x:List.of(a,b)){db.update("UPDATE players SET coin_balance=1000000 WHERE id=?",x.player);db.update("INSERT INTO player_driving_licenses(player_id) VALUES (?)",x.player);positions.put(x.player,57.5775,-87.8);}
        var meA=new PlayerPrincipal(a.account,a.player,"test");var meB=new PlayerPrincipal(b.account,b.player,"test");
        String code=freeModel();
        @SuppressWarnings("unchecked") var before=(List<Map<String,Object>>)showroom.offers(meB).get("models");
        assertThat(before).anyMatch(m->code.equals(m.get("modelCode")));
        showroom.buy(meA,code,"exclusive-a");
        // 다른 에이전트 목록에서 빠지고, 직접 사려 해도 막힌다 (돈은 그대로)
        @SuppressWarnings("unchecked") var after=(List<Map<String,Object>>)showroom.offers(meB).get("models");
        assertThat(after).noneMatch(m->code.equals(m.get("modelCode"))).isNotEmpty();
        long coins=db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,b.player);
        org.assertj.core.api.Assertions.assertThatThrownBy(()->showroom.buy(meB,code,"exclusive-b")).hasMessageContaining("다른 주민");
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,b.player)).isEqualTo(coins);
        // 산 사람은 같은 차를 다시 받아도 된다 (재시도 · 이미 산 차)
        assertThat(showroom.buy(meA,code,"exclusive-a").status()).isIn(200,201);
    }
    @Test void failedExamTrainsTheMissedSkillOnceAndPersistsRetryDelay(){
        var a=actor();positions.put(a.player,47.5,-98.1);
        double before=(double)exams.profile(a.player).get("braking");
        UUID id=(UUID)exams.start(a.player).get("attemptId");long at=System.currentTimeMillis();
        for(int attempt=0;attempt<3;attempt++){
            exams.moved(a.player,47.5,-98.1,Math.PI,true,at+=100);exams.flush();
            for(int i=1;i<=9;i++){exams.moved(a.player,47.5,-98.1-i,Math.PI,true,at+=100);exams.flush();}
        }
        exams.flush();exams.flush();
        assertThat(db.queryForObject("SELECT status FROM driving_license_tests WHERE id=?",String.class,id)).isEqualTo("REJECTED");
        var after=exams.profile(a.player);
        assertThat(after.get("attempts")).isEqualTo(1);
        assertThat((double)after.get("braking")).isGreaterThan(before);
        assertThat(after.get("nextAttemptAt")).isNotNull();
        assertThat(db.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?",Long.class,a.player)).isZero();
    }
    @Test
    @org.junit.jupiter.api.condition.EnabledIf("nodeAvailable")
    @org.junit.jupiter.api.Timeout(value=3,unit=java.util.concurrent.TimeUnit.MINUTES)
    void realAgentDriverIsObservedByTwoWebSocketClientsAndReceivesALicense() throws Exception {
        var a=actor();positions.put(a.player,47.5,-98.1);exams.profile(a.player);
        // Low braking used to stop beyond the accepted zone and wait until timeout.
        // Keep the real server examiner and both WebSocket observers in this regression.
        db.update("UPDATE agent_driving_skills SET steering=1,braking=.15,parking=1,reaction=1,speed_control=1 WHERE player_id=?",a.player);
        var script=java.nio.file.Path.of("../agents/tools/live-license-smoke.mjs").toAbsolutePath().normalize();
        var builder=new ProcessBuilder("node",script.toString()).redirectErrorStream(true);
        builder.environment().put("DRIVING_SMOKE_BASE","http://127.0.0.1:"+port);
        builder.environment().put("DRIVING_SMOKE_COOKIE",a.cookie);
        var process=builder.start();
        try {
            boolean finished=process.waitFor(170,java.util.concurrent.TimeUnit.SECONDS);
            if(!finished)process.destroyForcibly();
            assertThat(finished).as("live driving smoke completed").isTrue();
            String output=new String(process.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
            assertThat(process.exitValue()).as(output).isZero();
            assertThat(output).contains("\"passed\":true");
            assertThat(db.queryForObject("SELECT count(*) FROM player_driving_licenses WHERE player_id=?",Long.class,a.player)).isEqualTo(1);
        } finally { if(process.isAlive())process.destroyForcibly(); }
    }
    static boolean nodeAvailable() {
        try { var p=new ProcessBuilder("node","--version").redirectErrorStream(true).start();if(!p.waitFor(3,java.util.concurrent.TimeUnit.SECONDS)){p.destroyForcibly();return false;}return p.exitValue()==0; }
        catch(Exception e){return false;}
    }
}
