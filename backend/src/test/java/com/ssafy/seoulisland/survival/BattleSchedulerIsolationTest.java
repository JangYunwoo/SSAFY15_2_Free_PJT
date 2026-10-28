package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.*;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.TickSchedulers;
import tools.jackson.databind.json.JsonMapper;

class BattleSchedulerIsolationTest {
    @Configuration(proxyBeanMethods=false)
    @EnableScheduling
    static class Scheduling {
        @Bean(name="taskScheduler") ThreadPoolTaskScheduler maintenance(){return scheduler("maintenance-");}
        @Bean(name=TickSchedulers.GAME_TICKS) ThreadPoolTaskScheduler game(){return scheduler("battle-test-");}
        private static ThreadPoolTaskScheduler scheduler(String prefix){
            var scheduler=new ThreadPoolTaskScheduler();scheduler.setPoolSize(1);scheduler.setThreadNamePrefix(prefix);return scheduler;
        }
    }

    @Test void blockedMaintenanceSchedulerCannotPauseBattleSnapshots()throws Exception{
        var mapper=new JsonMapper();var service=new BattleService(mock(BattleStore.class),mapper);
        long now=System.currentTimeMillis();var room=new BattleMatch(now,new Random(9));UUID player=UUID.randomUUID();
        room.join(player,"cadence",mapper.readTree("{}"),null,now);service.rooms.put(room.id,room);service.membership.put(player,room.id);
        var messages=new LinkedBlockingQueue<String>();var socket=mock(WebSocketSession.class);
        when(socket.getId()).thenReturn("isolated");when(socket.isOpen()).thenReturn(true);
        doAnswer(call->{messages.add(((TextMessage)call.getArgument(0)).getPayload());return null;}).when(socket).sendMessage(any());
        var entered=new CountDownLatch(1);var release=new CountDownLatch(1);
        try(var context=new AnnotationConfigApplicationContext()){
            service.attach(room.id,new PlayerPrincipal(player,player,"cadence"),socket);
            assertThat(messages.poll(3,TimeUnit.SECONDS)).isNotNull();
            context.register(Scheduling.class);context.registerBean(BattleService.class,()->service);context.refresh();
            context.getBean("taskScheduler",ThreadPoolTaskScheduler.class).execute(()->{
                entered.countDown();try{release.await(5,TimeUnit.SECONDS);}catch(InterruptedException ex){Thread.currentThread().interrupt();}
            });
            assertThat(entered.await(3,TimeUnit.SECONDS)).isTrue();messages.clear();
            // More than one state rules out a queued asynchronous write from before the block.
            for(int i=0;i<3;i++){
                String state=messages.poll(1,TimeUnit.SECONDS);
                assertThat(state).as("battle state %s while maintenance remains blocked",i).isNotNull();
                assertThat(mapper.readTree(state).path("t").asText()).isEqualTo("state");
            }
            assertThat(release.getCount()).isEqualTo(1);
        }finally{release.countDown();service.close();}
    }
}
