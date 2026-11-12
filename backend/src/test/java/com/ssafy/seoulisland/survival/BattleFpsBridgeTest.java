package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.awaitility.Awaitility.await;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import tools.jackson.databind.json.JsonMapper;

class BattleFpsBridgeTest {
    final JsonMapper json=new JsonMapper();

    @Test void privateWorkerControlsLoadingAndCountdownRatherThanTheJavaClock() throws Exception {
        BattleMatch room=new BattleMatch(100,new Random(1));room.fps=new BattleFpsBridge.Match("garden");room.manualStart=true;
        UUID a=UUID.randomUUID(),b=UUID.randomUUID();
        for(UUID id:List.of(a,b)){room.join(id,"player",null,null,100);room.attach(id,id.toString(),100);room.ready(id,true);}
        room.start(100);
        var report=new AtomicReference<>(BattleMatch.map("phase","loading","loadingId",room.fps.loadingId,"loadedCount",1));
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/rooms/",exchange->{exchange.getRequestBody().readAllBytes();byte[] bytes=json.writeValueAsString(exchange.getRequestURI().getPath().endsWith("/status")?report.get():Map.of("ok",true)).getBytes(java.nio.charset.StandardCharsets.UTF_8);exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();});
        server.start();
        try{
            var bridge=new BattleFpsBridge("http://127.0.0.1:"+server.getAddress().getPort(),"",json);
            bridge.poll(room,100);
            await().atMost(Duration.ofSeconds(5)).untilAsserted(()->{synchronized(room){assertThat(room.fps.loadedCount).isEqualTo(1);}});
            report.set(BattleMatch.map("phase","countdown","loadingId",room.fps.loadingId,"loadedCount",2,"countdown",3));
            bridge.poll(room,1000);
            await().atMost(Duration.ofSeconds(5)).untilAsserted(()->{synchronized(room){assertThat(room.phase).isEqualTo("countdown");}});
            room.tick(10000);assertThat(room.phase).isEqualTo("countdown");assertThat(room.elapsed).isZero();
            var rows=List.of(a,b).stream().map(id->BattleMatch.map("id",id,"hp",100,"kills",0,"damage",0,"survived",0,"placement",0,"left",false,"engaged",false)).toList();
            report.set(BattleMatch.map("phase","playing","loadingId",room.fps.loadingId,"loadedCount",2,"elapsed",0,"players",rows));bridge.poll(room,11000);
            await().atMost(Duration.ofSeconds(5)).untilAsserted(()->{synchronized(room){assertThat(room.phase).isEqualTo("playing");}});
        }finally{server.stop(0);}
    }

    @Test void loadingWaitsForWorkerAndCancelsTimeoutFailureOrDisconnectWithoutResults() {
        for(String cause:List.of("timeout","failure","disconnect","leave")){
            BattleMatch room=new BattleMatch(100,new Random(1));room.fps=new BattleFpsBridge.Match("garden");room.manualStart=true;
            UUID a=UUID.randomUUID(),b=UUID.randomUUID();
            for(UUID id:List.of(a,b)){room.join(id,"player",null,null,100);room.attach(id,id.toString(),100);room.ready(id,true);}
            room.start(100);room.tick(10_000);assertThat(room.phase).isEqualTo("loading");assertThat(room.elapsed).isZero();
            if(cause.equals("failure"))room.fps.loadingFailed=true;
            if(cause.equals("disconnect"))room.detach(b,b.toString(),10_000);
            if(cause.equals("leave"))room.leave(b,10_000);
            if(cause.equals("disconnect")){room.tick(10_050);assertThat(room.phase).as("다시 붙기 유예 안에서는 로딩 유지").isEqualTo("loading");}
            room.tick(cause.equals("timeout")?90_100:cause.equals("disconnect")?10_000+BattleMatch.LOADING_RECONNECT_GRACE_MS:10_050);
            assertThat(room.phase).isEqualTo("waiting");assertThat(room.elapsed).isZero();assertThat(room.finishedAt).isZero();
            assertThat(room.players.values()).allSatisfy(p->{assertThat(p.ready).isFalse();assertThat(p.placement).isZero();});
            if(!cause.equals("leave"))assertThat(room.players).hasSize(2);
        }
    }

    @Test void roomsOptInToKnownFpsMaps() {
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{}"))).isEqualTo("garden");
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"mapId\":\"classic\"}"))).isEqualTo("classic");
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"classic\"}"))).isInstanceOf(IllegalArgumentException.class);
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\"}"))).isEqualTo("garden");
        assertThat(BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\",\"mapId\":\"aurora\"}"))).isEqualTo("aurora");
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"fps\",\"mapId\":\"bad\"}"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->BattleFpsBridge.mapChoice(json.readTree("{\"combatEngine\":\"unknown\"}"))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void lobbyStartsOneSimulationAndPersistsOnlyTheWorkerResult() {
        BattleMatch room=new BattleMatch(100,new Random(1));
        room.fps=new BattleFpsBridge.Match("garden");room.manualStart=true;
        UUID a=UUID.randomUUID(), b=UUID.randomUUID();
        for(UUID id:List.of(a,b)){
            room.join(id,"player",null,null,100);
            room.attach(id,id.toString(),100);room.ready(id,true);
        }
        room.start(100);room.tick(3200);room.tick(9500);
        assertThat(room.phase).isEqualTo("loading");
        room.phase="playing"; // The private worker advances only after every render-ready acknowledgement.
        assertThat(room.phase).isEqualTo("playing");
        assertThat(room.elapsed).isZero();assertThat(room.loot).isEmpty();
        room.input(a,4,1,1,1,1,true,9500);
        assertThat(room.member(a).lastSeq).isEqualTo(-1);
        assertThatThrownBy(()->room.action(a,"heal",0,"","",9500)).isInstanceOf(IllegalArgumentException.class);
        assertThat(room.lobbyDetails()).containsEntry("mapId","garden");
        var winner=BattleMatch.map("id",a,"hp",40,"damage",100,"kills",1,"placement",1,"survived",22,"engaged",true,"left",false);
        var loser=BattleMatch.map("id",b,"hp",0,"damage",60,"kills",0,"placement",2,"survived",22,"engaged",true,"left",false);
        var report=BattleMatch.map("phase","finished","endReason","last_standing","elapsed",22,"players",List.of(winner,loser));
        var wrong=BattleMatch.map("phase","finished","endReason","last_standing","elapsed",22,"players",List.of(winner,winner));
        assertThatThrownBy(()->BattleFpsBridge.applyReport(room,json.valueToTree(wrong),9500)).isInstanceOf(IllegalArgumentException.class);
        assertThat(room.phase).isEqualTo("playing");
        BattleFpsBridge.applyReport(room,json.valueToTree(report),9500);
        var result=BattleStore.resultOf(room);
        assertThat(result.elapsedSeconds()).isEqualTo(22);assertThat(result.endReason()).isEqualTo("last_standing");
        assertThat(result.rows().getFirst()).isEqualTo(new BattleStore.Row(a,1,1,100,22,false,true));
        assertThat(result.rows().getLast().placement()).isEqualTo(2);
    }
}
