package com.ssafy.seoulisland.agent;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import com.ssafy.seoulisland.SeoulIslandApplication;
import com.ssafy.seoulisland.support.*;

/** Two real application lifetimes, one owned ephemeral database; no production data. */
class AgentConversationPersistenceTest {
    ConfigurableApplicationContext start(){
        return new SpringApplicationBuilder(SeoulIslandApplication.class).profiles("test","local")
                .initializers(new PostgresInitializer(),new S3MockInitializer())
                .properties("server.port=0","app.npc.enabled=false","app.npc.warmup=false","app.worker.autostart=false","app.npc.relay-autostart=false").run();
    }
    UUID create(ConfigurableApplicationContext context,boolean agent){
        int port=Integer.parseInt(context.getEnvironment().getProperty("local.server.port"));
        String login="persist"+UUID.randomUUID().toString().replace("-","").substring(0,12);
        String nickname="기억"+login.substring(login.length()-6);
        if(agent)context.getBean(JdbcTemplate.class).update("INSERT INTO agent_cards(login_id,nickname,card) VALUES (?,?,'{}'::jsonb)",login,nickname);
        ApiClient api=new ApiClient(port);
        assertThat(api.send("POST","/api/v1/auth/signup",Map.of("loginId",login,"password","testpassword1","nickname",nickname),null).status()).isBetween(200,299);
        String cookie=api.send("POST","/api/v1/auth/login",Map.of("loginId",login,"password","testpassword1"),null).cookie();
        return UUID.fromString(api.send("GET","/api/v1/me",null,cookie).child("player").get("id").toString());
    }
    @Test @Timeout(value=5,unit=TimeUnit.MINUTES)
    void profileSurvivesFullServerRestartAndExistingDeletionPolicy() {
        UUID agent,user;
        try(var first=start()){
            agent=create(first,true);user=create(first,false);
            assertThat(first.getBean(AgentMemory.class).profileClaim(agent,user,"preference","낚시",UUID.randomUUID())).isTrue();
        }
        try(var second=start()){
            var memory=second.getBean(AgentMemory.class);
            assertThat(memory.profileValue(agent,user,"preference")).isEqualTo("낚시");
            assertThat(memory.profileValue(agent,UUID.randomUUID(),"preference")).isNull();
            assertThat(memory.profileClaim(agent,user,"preference","산책",UUID.randomUUID())).isTrue();
            assertThat(memory.profileValue(agent,user,"preference")).isEqualTo("산책");
            memory.forgetCounterpart(agent,user);
            assertThat(memory.profileValue(agent,user,"preference")).isNull();
        }
    }
}
