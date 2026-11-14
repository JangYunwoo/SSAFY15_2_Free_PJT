package com.ssafy.seoulisland.stairs;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import com.ssafy.seoulisland.support.*;
import com.ssafy.seoulisland.agent.*;
import com.ssafy.seoulisland.island.Island;
import tools.jackson.databind.json.JsonMapper;

/** Owned disposable initial state only. Real runner, room, socket, scoring and reward services. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.DEFINED_PORT,properties={"server.port=18145","app.agents.conversation.interactions-enabled=true","app.agents.stairs-cohort-enabled=true","app.worker.autostart=false","app.npc.relay-autostart=false"})
@ActiveProfiles({"test","local"})
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
@EnabledIfEnvironmentVariable(named="STAIRS_PLAYGROUND",matches="1")
class StairsPlaygroundTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired Island island;
    @MockitoSpyBean AgentAccounts accounts;
    @MockitoSpyBean AgentStoryPlan story;
    final JsonMapper json=JsonMapper.builder().build();
    @Test @org.junit.jupiter.api.Timeout(value=15,unit=java.util.concurrent.TimeUnit.MINUTES)
    void ownedRealRunnerFixture() throws Exception {
        Path dir=Path.of(System.getenv("STAIRS_QA_DIR"));Files.createDirectories(dir.resolve("cards"));
        var api=new ApiClient(18145);var ids=new ArrayList<String>();
        for(int i=0;i<4;i++){
            String login="stairsfixture"+i,name="계단검증"+i;
            api.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",name),null);
            String cookie=api.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
            String id=api.send("GET","/api/v1/me",null,cookie).child("player").get("id").toString();ids.add(id);
            if(i==0)continue;
            String card=json.writeValueAsString(Map.of("loginId",login,"nickname",name,"gender","m","look",Map.of("skin","#e7ab7c","hair","#452e2c","shirt","#aaccdd","pants","#334466"),"spot",Map.of("x",-32.5+(i-1)*.6,"z",69.5),"likes",List.of("fishing"),"summary","격리 경기 검증","speech","차분한 말투"));
            jdbc.update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,CAST(? AS jsonb))",login,name,card);
            Files.writeString(dir.resolve("cards").resolve(login+".json"),card);
            // Explicit preconditions: skip required goal/story tasks, not the game or executor.
            org.mockito.Mockito.doReturn(Map.of("complete",true)).when(accounts).requiredActivities(UUID.fromString(id));
            org.mockito.Mockito.doReturn(Map.of("execution",Map.of("paused",true))).when(story).plan(UUID.fromString(id));
            jdbc.update("INSERT INTO agent_runtime_controls(player_id,settings) VALUES (?,CAST(? AS jsonb))",UUID.fromString(id),"{\"forceDuty\":true}");
        }
        Files.writeString(dir.resolve("ready.json"),json.writeValueAsString(Map.of("ids",ids,"port",18145)));
        try{
            long until=System.currentTimeMillis()+10*60_000;
            while(System.currentTimeMillis()<until&&!Files.exists(dir.resolve("stop"))){
                Files.writeString(dir.resolve("positions.json"),json.writeValueAsString(island.conversationResidents().stream().map(r->Map.of("id",r.playerId(),"x",r.x(),"z",r.z(),"place",r.place())).toList()));
                Files.writeString(dir.resolve("runs.json"),json.writeValueAsString(jdbc.queryForList("SELECT player_id,activity,status,correlation_id,failure_code,detail,selected_at,started_at,finished_at FROM agent_action_runs WHERE player_id IN (SELECT id FROM players WHERE nickname LIKE '계단검증%') ORDER BY selected_at")));
                Files.writeString(dir.resolve("ledger.json"),json.writeValueAsString(jdbc.queryForList("SELECT player_id,amount,reason_type,reason_id FROM coin_transactions WHERE player_id IN (SELECT id FROM players WHERE nickname LIKE '계단검증%')")));
                Thread.sleep(250);
            }
        }finally{Files.deleteIfExists(dir.resolve("ready.json"));}
    }
}
