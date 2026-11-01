package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.file.Files;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import org.springframework.web.socket.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayerArgumentResolver;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.ops.RealtimeMeters;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 배틀로얄 조작 방지 회귀 테스트 모음 (5번 추가할 일 3장 C-1~C-27). 기존 흩어진 테스트는 그대로 두고 위조 시도를 한곳에 고정한다.
 * C-19 · C-20 (Postgres) 은 {@link BattleAntiCheatPostgresTest}.
 * 소켓 경로는 {@link BattleService#receive} 에 위조 JSON 을 넣는다. C-22 · C-23 · C-26 은 진짜 Tomcat 소켓.
 */
class BattleAntiCheatTest {
    final JsonMapper mapper=new JsonMapper();

    /** BattleMatchTest.room() 과 같은 시드 고정 4인 판 (playing) */
    BattleMatch room(){
        BattleMatch r=new BattleMatch(1_000,new Random(7));
        for(int i=0;i<4;i++){UUID id=UUID.randomUUID();r.join(id,"주민"+i,mapper.readTree("{}"),null,1_000);r.attach(id,"socket"+i,1_000);}
        r.start(1_000);r.tick(4_050);return r;
    }
    static List<BattleMatch.Fighter> fighters(BattleMatch r){return new ArrayList<>(r.players.values());}
    static void advance(BattleMatch r,int ms){for(int i=0;i<ms;i+=50)r.tick(r.lastStep+50);}
    static void flyBullets(BattleMatch r){for(int i=0;i<200&&!r.bullets.isEmpty();i++){for(var b:r.bullets)r.advance(b,.05);r.reclaimBullets();}}

    /** 방 하나를 BattleService 에 올리고 사람마다 가짜 소켓을 붙인다. 보낸 메시지는 사람별 inbox 로 */
    final class Wire implements AutoCloseable {
        final BattleService service=new BattleService(mock(BattleStore.class),mapper);
        final SimpleMeterRegistry registry=new SimpleMeterRegistry();
        final BattleMatch room;
        final Map<UUID,String> socket=new HashMap<>();
        final Map<UUID,WebSocketSession> raw=new HashMap<>();
        final Map<UUID,BlockingQueue<String>> inbox=new HashMap<>();
        int serial;
        Wire(BattleMatch room){
            this.room=room;service.realtimeMeters(new RealtimeMeters(registry));service.rooms.put(room.id,room);
            for(var p:room.players.values()){service.membership.put(p.id,room.id);connect(p.id);}
        }
        WebSocketSession connect(UUID id){
            String sid="anti-"+(++serial);var queue=new LinkedBlockingQueue<String>();var s=mock(WebSocketSession.class);
            when(s.getId()).thenReturn(sid);when(s.isOpen()).thenReturn(true);
            try{doAnswer(call->{queue.add(((TextMessage)call.getArgument(0)).getPayload());return null;}).when(s).sendMessage(any());}catch(Exception e){throw new AssertionError(e);}
            service.attach(room.id,new PlayerPrincipal(id,id,"p"),s);socket.put(id,sid);raw.put(id,s);inbox.put(id,queue);return s;
        }
        void send(UUID id,String json){service.receive(socket.get(id),mapper.readTree(json));}
        void send(UUID id,String json,long now){service.receive(socket.get(id),mapper.readTree(json),now);}
        void send(UUID id,Object value){service.receive(socket.get(id),mapper.valueToTree(value));}
        /** welcome · state 는 건너뛰고 다음 denied 안내 문구 */
        String denied(UUID id)throws Exception{
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
            while(System.nanoTime()<deadline){String text=inbox.get(id).poll(100,TimeUnit.MILLISECONDS);if(text==null)continue;JsonNode m=mapper.readTree(text);if(m.path("t").asText().equals("denied"))return m.path("message").asText();}
            throw new AssertionError("denied 안내가 오지 않았어요");
        }
        boolean noDenied(UUID id)throws Exception{
            long deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(300);
            while(System.nanoTime()<deadline){String text=inbox.get(id).poll(50,TimeUnit.MILLISECONDS);if(text!=null&&mapper.readTree(text).path("t").asText().equals("denied"))return false;}
            return true;
        }
        double dropped(){return registry.counter(RealtimeMeters.BATTLE_INPUT_DROPPED).count();}
        @Override public void close(){service.close();}
    }
    static String input(long seq,double x,double z,boolean fire){return "{\"t\":\"input\",\"seq\":"+seq+",\"x\":"+x+",\"z\":"+z+",\"yaw\":0,\"pitch\":0,\"fire\":"+fire+"}";}

    // ---- C-1 메시지 폭주 (H1) ----

    @Test void c01_floodOfThousandInputsKeepsOnlyTheBucketAndCountsDrops()throws Exception{
        var r=room();var p=fighters(r).getFirst();long t=System.currentTimeMillis();
        try(var w=new Wire(r)){
            for(int seq=1;seq<=1_000;seq++)w.send(p.id,input(seq,1,0,false),t);
            assertThat(p.lastSeq).as("묶음 120개만 처리").isEqualTo(120);assertThat(w.dropped()).isEqualTo(880);
            for(int seq=1_001;seq<=1_100;seq++)w.send(p.id,input(seq,1,0,false),t+1_000);
            assertThat(p.lastSeq).as("1초 뒤 60개 더").isEqualTo(1_060);assertThat(w.dropped()).isEqualTo(920);
            w.send(p.id,"{\"t\":\"chat\",\"text\":\"도배 아님\"}",t+1_000);
            assertThat(w.dropped()).as("chat 은 셈에서 뺀다").isEqualTo(920);
            assertThat(w.service.connections).containsKey(w.socket.get(p.id));
        }
    }
    @Test void c01_sustainedFloodOverTenSecondsClosesWith1008()throws Exception{
        var r=room();var p=fighters(r).getFirst();long t=System.currentTimeMillis();long seq=1;
        try(var w=new Wire(r)){
            String sid=w.socket.get(p.id);var raw=w.raw.get(p.id);
            for(long at=t;at<=t+10_000;at+=100)for(int k=0;k<30;k++)w.send(p.id,input(seq++,0,0,false),at);
            assertThat(w.service.connections).as("10초까지는 버리기만").containsKey(sid);
            for(long at=t+10_100;at<=t+11_000;at+=100)for(int k=0;k<30;k++)w.send(p.id,input(seq++,0,0,false),at);
            verify(raw,timeout(3_000)).close(new CloseStatus(1008,"입력이 너무 많아요"));
            assertThat(w.service.connections).doesNotContainKey(sid);assertThat(p.socket).isNull();
            long after=p.lastSeq;w.send(p.id,input(seq++,0,0,false),t+20_000);assertThat(p.lastSeq).as("닫힌 소켓 입력 무시").isEqualTo(after);
        }
    }
    @Test void c01_normalClientCadenceAndShortBurstsAreNeverDroppedOrClosed()throws Exception{
        var r=room();var p=fighters(r).getFirst();long t=System.currentTimeMillis();long seq=1;
        try(var w=new Wire(r)){
            // 정상 클라이언트: input 50ms(초당 20) + 클릭 엣지 · 조작 초당 20개 = 초당 40개를 30초
            for(long at=t;at<t+30_000;at+=50){w.send(p.id,input(seq++,1,0,false),at);w.send(p.id,input(seq++,1,0,true),at);}
            assertThat(w.dropped()).isZero();
            // 폭주 5초 → 2초 조용 → 폭주 6초: 이어지지 않아 닫지 않는다
            long at=t+30_000;for(long end=at+5_000;at<end;at+=100)for(int k=0;k<20;k++)w.send(p.id,input(seq++,0,0,false),at);
            at+=2_000;for(long end=at+6_000;at<end;at+=100)for(int k=0;k<20;k++)w.send(p.id,input(seq++,0,0,false),at);
            assertThat(w.dropped()).isPositive();assertThat(w.service.connections).containsKey(w.socket.get(p.id));
            verify(w.raw.get(p.id),after(200).never()).close(any());
        }
    }

    // ---- C-2 · C-3 연사 ----

    @Test void c02_hundredFireTogglesInsideOneStepFireOnce()throws Exception{
        var r=room();var p=fighters(r).getFirst();p.guns[0]=new BattleMatch.Gun("rifle");p.fireAt=0;
        try(var w=new Wire(r)){
            for(int i=1;i<=100;i++)w.send(p.id,input(i,0,0,i%2==1));
            synchronized(r){r.tick(r.lastStep+50);assertThat(p.gun().magazine).isEqualTo(23);r.tick(r.lastStep+50);assertThat(p.gun().magazine).isEqualTo(23);}
        }
    }
    @Test void c03_oneSecondOfToggledFireNeverBeatsTheCategoryInterval(){
        for(String category:List.of("pistol","rifle","shotgun")){
            var r=room();var p=fighters(r).getFirst();p.guns[0]=new BattleMatch.Gun(category);p.gun().magazine=99;long seq=1;
            for(int step=0;step<20;step++){for(int k=0;k<5;k++)r.input(p.id,seq++,0,0,p.yaw,0,k%2==0,r.lastStep);r.tick(r.lastStep+50);}
            int shots=99-p.gun().magazine;double interval=BattleRules.stat(category,"interval");
            assertThat(shots).as(category).isBetween(1,(int)Math.ceil(1/interval)+1);
        }
        var r=room();var ps=fighters(r);var p=ps.get(0);var target=ps.get(1);double[] c=r.zoneCenter();p.x=c[0];p.z=c[1];
        double[][] offsets={{1,0},{-1,0},{0,1},{0,-1}};
        for(double[] o:offsets){target.x=c[0]+o[0];target.z=c[1]+o[1];if(BattleMatch.visible(p.x,p.z,target.x,target.z))break;}
        assertThat(BattleMatch.visible(p.x,p.z,target.x,target.z)).isTrue();
        List<Double> hits=new ArrayList<>();double hp=target.hp;long seq=1;
        for(int step=0;step<20;step++){for(int k=0;k<5;k++)r.input(p.id,seq++,0,0,p.yaw,0,k%2==0,r.lastStep);r.tick(r.lastStep+50);if(target.hp<hp){hits.add(r.elapsed);hp=target.hp;}}
        assertThat(hits).hasSizeBetween(1,(int)Math.ceil(1/.75)+1);
        for(int i=1;i<hits.size();i++)assertThat(hits.get(i)-hits.get(i-1)).as("빈손 근접 간격").isGreaterThanOrEqualTo(.75-1e-6);
    }

    // ---- C-4 ~ C-6 입력 값 ----

    @Test void c04_teleportCoordinatesAreOnlyADirection()throws Exception{
        var r=room();var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            double x=p.x,z=p.z;w.send(p.id,"{\"t\":\"input\",\"seq\":1,\"x\":1e9,\"z\":-1e9,\"yaw\":0,\"pitch\":0,\"sprint\":true}");
            assertThat(p.ix).isEqualTo(1);assertThat(p.iz).isEqualTo(-1);
            synchronized(r){r.tick(r.lastStep+50);}
            double sprint=BattleLocomotion.RULES.path("sprintSpeed").asDouble();
            assertThat(Math.hypot(p.x-x,p.z-z)).isLessThanOrEqualTo(sprint*.05+1e-9);
        }
    }
    @Test void c05_nanInfinityAndNonNumbersAreIgnoredWholesale()throws Exception{
        var r=room();var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            double x=p.x,z=p.z,yaw=p.yaw;
            w.send(p.id,"{\"t\":\"input\",\"seq\":5,\"x\":\"NaN\",\"z\":0,\"yaw\":0,\"pitch\":0}");
            w.send(p.id,"{\"t\":\"input\",\"seq\":6,\"x\":0,\"z\":0,\"yaw\":1e999,\"pitch\":0}");
            w.send(p.id,"{\"t\":\"input\",\"seq\":7,\"x\":null,\"z\":0,\"yaw\":0,\"pitch\":0}");
            w.send(p.id,"{\"t\":\"input\",\"seq\":8,\"x\":{\"v\":1},\"z\":0,\"yaw\":0,\"pitch\":0}");
            new BattleSocket(w.service,mapper).handleTextMessage(w.raw.get(p.id),new TextMessage("{\"t\":\"input\",\"seq\":9,\"x\":1,\"z\":0,\"yaw\":Infinity,\"pitch\":NaN}"));
            assertThat(p.lastSeq).isEqualTo(-1);assertThat(p.ix).isZero();assertThat(p.yaw).isEqualTo(yaw);
            synchronized(r){r.tick(r.lastStep+50);}assertThat(p.x).isEqualTo(x);assertThat(p.z).isEqualTo(z);
            w.send(p.id,input(10,0,0,false));assertThat(p.lastSeq).as("정상 입력은 그대로 받는다").isEqualTo(10);
        }
    }
    @Test void c06_olderSequenceIsIgnored()throws Exception{
        var r=room();var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            w.send(p.id,input(10,1,0,false));w.send(p.id,input(5,-1,0,true));
            assertThat(p.lastSeq).isEqualTo(10);assertThat(p.ix).isEqualTo(1);assertThat(p.fire).isFalse();
        }
    }

    // ---- C-7 · C-8 사거리 · 벽 ----

    /** 장애물 · 지형 없이 range+6m 앞까지 트인 자리 (시드 고정 맵에서 결정적) */
    static double[] openLane(double length){
        for(double x=-100;x<=100;x+=4)for(double z=100;z>=-100+length;z-=4){
            if(!BattleRules.walkable(x,z)||!BattleRules.walkable(x,z-length))continue;
            boolean clear=true;
            for(double d=0;d<=length&&clear;d+=1)clear=BattleRules.walkable(x,z-d)&&BattleRules.clearSight(new double[]{x,BattleTerrain.height(x,z)+1.25,z},new double[]{x,BattleTerrain.height(x,z-d)+1.25,z-d},1);
            if(clear)return new double[]{x,z};
        }
        throw new AssertionError("트인 자리를 못 찾았어요");
    }
    void aimAndShoot(BattleMatch r,BattleMatch.Fighter shooter,BattleMatch.Fighter target){
        double dx=target.x-shooter.x,dz=target.z-shooter.z;
        r.shoot(shooter,Math.atan2(dx,-dz),Math.atan2(BattleLocomotion.eye(target)-.25-BattleLocomotion.eye(shooter),Math.hypot(dx,dz)));flyBullets(r);
    }
    @Test void c07_targetBeyondRangeTakesNoDamage(){
        double range=BattleRules.stat("rifle","range");double[] lane=openLane(range+6);
        var r=room();var ps=fighters(r);var shooter=ps.get(0);var target=ps.get(1);
        for(var other:ps.subList(2,4)){other.x=lane[0]+40;other.z=lane[1]+40;}
        shooter.x=lane[0];shooter.z=lane[1];shooter.guns[0]=new BattleMatch.Gun("rifle");
        target.x=lane[0];target.z=lane[1]-10;aimAndShoot(r,shooter,target);
        assertThat(target.hp).as("대조: 사거리 안은 맞는다").isLessThan(100);
        target.hp=100;target.x=lane[0];target.z=lane[1]-(range+5);aimAndShoot(r,shooter,target);
        assertThat(target.hp).isEqualTo(100);
    }
    @Test void c08_wallBetweenBlocksAPerfectAim(){
        var r=room();var ps=fighters(r);var a=ps.get(0);var b=ps.get(1);a.x=-5;a.z=18;b.x=5;b.z=18;
        for(var other:ps.subList(2,4)){other.x=60;other.z=-60;}
        assertThat(BattleRules.coverHit(new double[]{a.x,BattleLocomotion.eye(a),a.z},new double[]{b.x,BattleLocomotion.eye(b)-.25,b.z})).isFinite();
        a.guns[0]=new BattleMatch.Gun("pistol");r.worldEvents.clear();aimAndShoot(r,a,b);
        assertThat(b.hp).isEqualTo(100);
        assertThat(r.worldEvents.stream().filter(e->e.get("type").equals("impact")).toList()).isNotEmpty().allMatch(e->e.get("surface").equals("environment"));
    }

    // ---- C-9 결과 우기기 ----

    @Test void c09_clientHitAndResultClaimsChangeNothing()throws Exception{
        var r=room();var ps=fighters(r);var me=ps.get(0);var victim=ps.get(1);
        try(var w=new Wire(r)){
            w.send(me.id,BattleMatch.map("t","hit","target",victim.id.toString(),"damage",100));
            w.send(me.id,BattleMatch.map("t","result","placement",1,"kills",9));
            w.send(me.id,BattleMatch.map("t","kill","victim",victim.id.toString()));
            assertThat(ps).allMatch(p->p.hp==100&&p.alive&&p.placement==0&&p.kills==0);assertThat(r.phase).isEqualTo("playing");
            assertThat(w.noDenied(me.id)).as("모르는 타입은 조용히 무시").isTrue();
        }
    }

    // ---- C-10 ~ C-13 줍기 ----

    @Test void c10_pickupFromTooFarIsDenied()throws Exception{
        var r=room();var p=fighters(r).getFirst();var item=r.loot.stream().filter(i->i.type.equals("gun")).findFirst().orElseThrow();
        try(var w=new Wire(r)){
            p.x=item.x+2.7;p.z=item.z;
            w.send(p.id,BattleMatch.map("t","action","kind","pickup","target",item.id));
            assertThat(w.denied(p.id)).isEqualTo("가까이 다가가서 주워 주세요");
            assertThat(p.guns).containsOnlyNulls();assertThat(r.loot).contains(item);
        }
    }
    @Test void c11_pickupThroughAWallIsDenied(){
        var r=room();var p=fighters(r).getFirst();double[][] dirs={{1,0},{-1,0},{0,1},{0,-1}};BattleMatch.Item found=null;
        search:
        for(double x=-100;x<=100;x+=1)for(double z=-100;z<=100;z+=1){
            if(!BattleRules.walkable(x,z))continue;
            for(double[] d:dirs){
                double ix=x+d[0]*2,iz=z+d[1]*2;if(!BattleRules.walkable(ix,iz))continue;
                p.x=x;p.z=z;r.add("heal",ix,iz,"rifle",1);var item=r.loot.getLast();
                if(!BattleMatch.canReachLoot(p,item)){found=item;break search;}
                r.loot.remove(item);
            }
        }
        assertThat(found).as("벽 너머 2m 자리").isNotNull();
        var item=found;assertThat(Math.hypot(item.x-p.x,item.z-p.z)).isLessThanOrEqualTo(2.6);
        assertThatThrownBy(()->r.action(p.id,"pickup",item.id,"","",r.lastStep)).hasMessage("가까이 다가가서 주워 주세요");
        assertThat(p.heals).isZero();assertThat(r.loot).contains(item);
    }
    @Test void c12_missingOrAlreadyTakenItemIsDenied()throws Exception{
        var r=room();var ps=fighters(r);var a=ps.get(0);var b=ps.get(1);var item=r.loot.stream().filter(i->i.type.equals("gun")).findFirst().orElseThrow();
        try(var w=new Wire(r)){
            w.send(a.id,BattleMatch.map("t","action","kind","pickup","target",99_999));
            assertThat(w.denied(a.id)).isEqualTo("이미 다른 사람이 주웠어요");
            a.x=item.x;a.z=item.z;b.x=item.x;b.z=item.z;
            w.send(a.id,BattleMatch.map("t","action","kind","pickup","target",item.id));assertThat(a.gun()).isSameAs(item.gun);
            w.send(b.id,BattleMatch.map("t","action","kind","pickup","target",item.id));
            assertThat(w.denied(b.id)).isEqualTo("이미 다른 사람이 주웠어요");assertThat(b.guns).containsOnlyNulls();
        }
    }
    @Test void c13_simultaneousPickupsOverSocketsHaveOneOwner()throws Exception{
        var r=room();var ps=fighters(r);var item=r.loot.stream().filter(i->i.type.equals("gun")).findFirst().orElseThrow();
        for(var p:ps.subList(0,2)){p.x=item.x;p.z=item.z;}
        try(var w=new Wire(r);var pool=Executors.newFixedThreadPool(2)){
            var go=new CountDownLatch(1);
            var tasks=ps.subList(0,2).stream().map(p->pool.submit(()->{go.await();w.send(p.id,BattleMatch.map("t","action","kind","pickup","target",item.id));return null;})).toList();
            go.countDown();for(var f:tasks)f.get(3,TimeUnit.SECONDS);
            assertThat(ps.stream().filter(p->p.gun()==item.gun).count()).isEqualTo(1);assertThat(r.loot).doesNotContain(item);
        }
    }

    // ---- C-14 ~ C-18 상태 위조 ----

    @Test void c14_eliminatedPlayerCannotMoveOrAct()throws Exception{
        var r=room();var p=fighters(r).getFirst();r.hurt(p,100,null);assertThat(p.alive).isFalse();assertThat(r.phase).isEqualTo("playing");
        var item=r.loot.getFirst();
        try(var w=new Wire(r)){
            double x=p.x,z=p.z;w.send(p.id,input(50,1,0,true));assertThat(p.lastSeq).isEqualTo(-1);assertThat(p.fire).isFalse();
            synchronized(r){r.tick(r.lastStep+50);}assertThat(p.x).isEqualTo(x);assertThat(p.z).isEqualTo(z);
            p.x=item.x;p.z=item.z;
            for(String kind:List.of("pickup","reload","heal")){w.send(p.id,BattleMatch.map("t","action","kind",kind,"target",item.id));assertThat(w.denied(p.id)).as(kind).isEqualTo("지금은 조작할 수 없어요");}
            assertThat(r.loot).contains(item);assertThat(p.hp).isZero();
        }
    }
    @Test void c15_ammoHpAndHealsInsideInputAreIgnored()throws Exception{
        var r=room();var p=fighters(r).getFirst();p.guns[0]=new BattleMatch.Gun("pistol");p.gun().magazine=2;p.ammo.put("pistol",3);p.hp=50;
        try(var w=new Wire(r)){
            w.send(p.id,BattleMatch.map("t","input","seq",1,"x",0,"z",0,"yaw",0,"pitch",0,"ammo",999,"hp",100,"heals",2,"magazine",99,"kills",5,"alive",true,"placement",1,"guns",List.of("rifle","rifle")));
            assertThat(p.lastSeq).isEqualTo(1);
            assertThat(p.hp).isEqualTo(50);assertThat(p.heals).isZero();assertThat(p.gun().magazine).isEqualTo(2);assertThat(p.ammo).containsEntry("pistol",3);
            assertThat(p.kills).isZero();assertThat(p.guns[1]).isNull();assertThat(p.gun().category).isEqualTo("pistol");
        }
    }
    @Test void c16_healWithoutHealItemDoesNothing()throws Exception{
        var r=room();var p=fighters(r).getFirst();double[] c=r.zoneCenter();p.x=c[0];p.z=c[1];p.hp=50;
        try(var w=new Wire(r)){
            w.send(p.id,BattleMatch.map("t","action","kind","heal"));assertThat(p.healUntil).isZero();
            synchronized(r){advance(r,3_100);}assertThat(p.hp).isEqualTo(50);assertThat(p.heals).isZero();
        }
    }
    @Test void c17_reloadWithoutReserveDoesNothing()throws Exception{
        var r=room();var p=fighters(r).getFirst();p.guns[0]=new BattleMatch.Gun("pistol");p.gun().magazine=2;
        try(var w=new Wire(r)){
            w.send(p.id,BattleMatch.map("t","action","kind","reload"));assertThat(p.reloadUntil).isZero();
            synchronized(r){advance(r,1_500);}assertThat(p.gun().magazine).isEqualTo(2);assertThat(p.ammo.get("pistol")).isZero();
        }
    }
    @Test void c18_switchingGunMidReloadDoesNotFillTheNewGun()throws Exception{
        for(boolean swap:List.of(false,true)){
            var r=room();var p=fighters(r).getFirst();p.guns[0]=new BattleMatch.Gun("pistol");p.guns[1]=new BattleMatch.Gun("rifle");
            p.guns[0].magazine=2;p.guns[1].magazine=5;p.ammo.put("pistol",10);p.ammo.put("rifle",60);
            r.action(p.id,"reload",-1,"","",r.lastStep);assertThat(p.reloadUntil).isPositive();
            if(swap)r.action(p.id,"slot",1,"","",r.lastStep);
            advance(r,2_500);
            if(swap){assertThat(p.guns[1].magazine).isEqualTo(5);assertThat(p.guns[0].magazine).isEqualTo(2);assertThat(p.ammo).containsEntry("pistol",10).containsEntry("rifle",60);}
            else{assertThat(p.guns[0].magazine).as("대조: 바꾸지 않으면 장전된다").isEqualTo(8);assertThat(p.ammo).containsEntry("pistol",4);}
        }
    }

    // ---- C-21 끝난 판 입력 ----

    @Test void c21_inputsAfterFinishChangeNothing()throws Exception{
        var r=room();var ps=fighters(r);var winner=ps.stream().filter(p->p.id.equals(r.host)).findFirst().orElseThrow();
        for(var p:ps)if(p!=winner)r.hurt(p,100,null);r.resolveDeaths(r.lastStep);
        assertThat(r.phase).isEqualTo("finished");
        Map<UUID,Integer> placements=new HashMap<>();for(var p:ps)placements.put(p.id,p.placement);long seq=winner.lastSeq;
        try(var w=new Wire(r)){
            w.send(winner.id,input(seq+10,1,0,true));assertThat(winner.lastSeq).isEqualTo(seq);
            w.send(winner.id,BattleMatch.map("t","action","kind","pickup","target",r.loot.getFirst().id));assertThat(w.denied(winner.id)).isEqualTo("지금은 조작할 수 없어요");
            w.send(winner.id,BattleMatch.map("t","start"));assertThat(w.denied(winner.id)).isEqualTo("이미 시작한 경기예요");
            w.send(winner.id,BattleMatch.map("t","team","team",2));assertThat(w.denied(winner.id)).isNotBlank();
            var loser=ps.stream().filter(p->p!=winner).findFirst().orElseThrow();
            w.send(loser.id,BattleMatch.map("t","ready","ready",true));assertThat(w.denied(loser.id)).isNotBlank();
            assertThat(r.phase).isEqualTo("finished");assertThat(winner.alive).isTrue();
            for(var p:ps)assertThat(p.placement).isEqualTo(placements.get(p.id));
        }
    }

    // ---- C-22 · C-23 · C-26 진짜 소켓 ----

    @Configuration @EnableWebMvc @Import(BattleSocketConfig.class)
    static class SocketApp {
        @Bean JsonMapper mapper(){return new JsonMapper();}
        @Bean BattleStore store(JsonMapper mapper){BattleStore s=mock(BattleStore.class);when(s.bank(any())).thenReturn(mapper.readTree("{}"));return s;}
        @Bean BattleService service(BattleStore store,JsonMapper mapper){return new BattleService(store,mapper);}
        @Bean BattleSocket socket(BattleService s,JsonMapper mapper){return new BattleSocket(s,mapper);}
    }
    static final class Client implements WebSocket.Listener {
        final BlockingQueue<String> texts=new LinkedBlockingQueue<>();final CompletableFuture<Integer> closed=new CompletableFuture<>();final StringBuilder text=new StringBuilder();
        @Override public void onOpen(WebSocket s){s.request(1);}
        @Override public CompletionStage<?> onText(WebSocket s,CharSequence chunk,boolean last){text.append(chunk);if(last){texts.add(text.toString());text.setLength(0);}s.request(1);return null;}
        @Override public CompletionStage<?> onClose(WebSocket s,int code,String reason){closed.complete(code);return null;}
        @Override public void onError(WebSocket s,Throwable error){closed.completeExceptionally(error);}
        JsonNode next(JsonMapper mapper,String type)throws Exception{
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(System.nanoTime()<deadline){String v=texts.poll(100,TimeUnit.MILLISECONDS);if(v!=null){JsonNode m=mapper.readTree(v);if(m.path("t").asText().equals(type))return m;}}
            throw new AssertionError(type+" 메시지가 오지 않았어요");
        }
    }
    @Test void c22_c23_c26_realSocketsRejectStrangersAnonymousAndOversizedFrames()throws Exception{
        Tomcat tomcat=new Tomcat();tomcat.setBaseDir(Files.createTempDirectory("battle-anti-tomcat-").toString());tomcat.setPort(0);
        var context=tomcat.addContext("",Files.createTempDirectory("battle-anti-web-").toString());tomcat.getConnector();
        context.addServletContainerInitializer(new org.apache.tomcat.websocket.server.WsSci(),Set.of());
        Map<String,PlayerPrincipal> identities=new ConcurrentHashMap<>();
        var definition=new org.apache.tomcat.util.descriptor.web.FilterDef();definition.setFilterName("testIdentity");definition.setAsyncSupported("true");
        definition.setFilter((request,response,chain)->{HttpServletRequest http=(HttpServletRequest)request;String who=http.getHeader("X-Test-Player");var player=who==null?null:identities.get(who);Principal principal=player==null?null:UsernamePasswordAuthenticationToken.authenticated(player,null,List.of());chain.doFilter(new HttpServletRequestWrapper(http){@Override public Principal getUserPrincipal(){return principal;}},response);});
        context.addFilterDef(definition);var mapping=new org.apache.tomcat.util.descriptor.web.FilterMap();mapping.setFilterName("testIdentity");mapping.addURLPattern("/*");context.addFilterMap(mapping);
        var spring=new AnnotationConfigWebApplicationContext();spring.register(SocketApp.class);
        spring.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("test",Map.of("app.cors.allowed-origins","http://localhost")));
        var servlet=Tomcat.addServlet(context,"dispatcher",new DispatcherServlet(spring));servlet.setLoadOnStartup(1);servlet.setAsyncSupported(true);context.addServletMappingDecoded("/","dispatcher");
        List<WebSocket> sockets=new ArrayList<>();
        try{
            tomcat.start();var service=spring.getBean(BattleService.class);var json=spring.getBean(JsonMapper.class);
            var me=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"나");var stranger=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"남");
            identities.put("me",me);identities.put("stranger",stranger);
            UUID mine=UUID.fromString(json.valueToTree(service.queue(me,null)).path("id").asText());
            UUID theirs=UUID.fromString(json.valueToTree(service.create(stranger,null,"남의 방","public")).path("id").asText());
            HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();String base="ws://localhost:"+tomcat.getConnector().getLocalPort()+"/ws/battle/";
            java.util.function.BiFunction<String,UUID,Client> open=(who,room)->{
                Client c=new Client();var b=http.newWebSocketBuilder().header("Origin","http://localhost");if(who!=null)b.header("X-Test-Player",who);
                try{sockets.add(b.buildAsync(URI.create(base+room),c).join());}
                catch(CompletionException e){if(e.getCause() instanceof java.net.http.WebSocketHandshakeException h)throw new AssertionError("handshake "+h.getResponse().statusCode()+" "+h.getResponse().body()+" "+h.getResponse().headers().map(),e);throw e;}
                return c;
            };
            // C-22: 내 방이 아닌 방 · 없는 방
            assertThat(open.apply("me",theirs).closed.get(5,TimeUnit.SECONDS)).isEqualTo(4403);
            assertThat(open.apply("me",UUID.randomUUID()).closed.get(5,TimeUnit.SECONDS)).isEqualTo(4403);
            // C-23: 로그인 없음
            assertThat(open.apply(null,mine).closed.get(5,TimeUnit.SECONDS)).isEqualTo(4401);
            // C-26: 2,048바이트는 받고 2,049바이트는 닫는다
            Client c=open.apply("me",mine);c.next(json,"welcome");
            String head="{\"t\":\"roster\",\"pad\":\"",tail="\"}";
            sockets.getLast().sendText(head+"x".repeat(2_048-head.length()-tail.length())+tail,true).join();
            c.next(json,"roster");assertThat(c.closed).isNotDone();
            sockets.getLast().sendText(head+"x".repeat(2_049-head.length()-tail.length())+tail,true).join();
            assertThat(c.closed.get(5,TimeUnit.SECONDS)).isEqualTo(1009);
        }finally{for(WebSocket s:sockets)s.abort();tomcat.stop();tomcat.destroy();spring.close();}
    }

    // ---- C-24 다른 창 ----

    @Test void c24_secondSocketForTheSamePlayerClosesTheFirstWith4009()throws Exception{
        var r=room();var p=fighters(r).getFirst();
        try(var w=new Wire(r)){
            var first=w.raw.get(p.id);String firstId=w.socket.get(p.id);w.connect(p.id);
            verify(first,timeout(3_000)).close(new CloseStatus(4009,"다른 창에서 접속했어요"));
            assertThat(w.service.connections).doesNotContainKey(firstId).containsKey(w.socket.get(p.id));
            long seq=p.lastSeq;w.service.receive(firstId,mapper.readTree(input(seq+1,1,0,false)));assertThat(p.lastSeq).isEqualTo(seq);
        }
    }

    // ---- C-25 방장 아닌데 시작 ----

    @Test void c25_nonHostStartIsDenied()throws Exception{
        long now=System.currentTimeMillis();var r=new BattleMatch(now,new Random(7));r.manualStart=true;
        UUID host=UUID.randomUUID(),guest=UUID.randomUUID();r.join(host,"방장",mapper.readTree("{}"),null,now);r.join(guest,"손님",mapper.readTree("{}"),null,now);
        try(var w=new Wire(r)){
            w.send(host,BattleMatch.map("t","ready","ready",true));w.send(guest,BattleMatch.map("t","ready","ready",true));assertThat(r.canStart()).isTrue();
            w.send(guest,BattleMatch.map("t","start"));
            assertThat(w.denied(guest)).isEqualTo("방장만 시작할 수 있어요");assertThat(r.phase).isEqualTo("waiting");
        }
    }

    // ---- C-27 결과 올리기 API 없음 ----

    @Test void c27_thereIsNoClientResultUploadEndpoint()throws Exception{
        for(var method:BattleController.class.getDeclaredMethods())for(var a:method.getAnnotations()){
            String[] paths=a instanceof PostMapping post?post.value():a instanceof PutMapping put?put.value():a instanceof PatchMapping patch?patch.value():a instanceof RequestMapping request?request.value():new String[0];
            for(String path:paths)assertThat(path.toLowerCase(Locale.ROOT)).as(method.getName()).doesNotContain("result","finish","reward","score","xp","kill");
        }
        var store=mock(BattleStore.class);var service=new BattleService(store,mapper);var me=new PlayerPrincipal(UUID.randomUUID(),UUID.randomUUID(),"위조");
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(me,null,List.of()));
        try{
            var mvc=MockMvcBuilders.standaloneSetup(new BattleController(service,store)).setCustomArgumentResolvers(new CurrentPlayerArgumentResolver()).build();
            String room=UUID.randomUUID().toString();
            for(String path:List.of("/rooms/"+room+"/result","/rooms/"+room+"/finish","/result","/rooms/"+room+"/reward")){
                for(var request:List.of(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/survival/battle"+path),org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/survival/battle"+path))){
                    int status=mvc.perform(request.contentType("application/json").content("{\"placement\":1,\"kills\":9}")).andReturn().getResponse().getStatus();
                    assertThat(status).as(path).isIn(404,405);
                }
            }
            verify(store,never()).finishedSnapshot(any());
        }finally{SecurityContextHolder.clearContext();service.close();}
    }

    // ---- C-28 경기 요약 값 (5번 추가할 일 2장 B-2) ----

    @Test void c28_clientCannotSetEndReasonElapsedOrPhase()throws Exception{
        var r=room();var ps=fighters(r);var p=ps.getFirst();
        try(var w=new Wire(r)){
            double before=r.elapsed;
            w.send(p.id,"{\"t\":\"input\",\"seq\":1,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"endReason\":\"time_limit\",\"elapsed\":9999,\"elapsedSeconds\":9999,\"phase\":\"finished\"}");
            w.send(p.id,"{\"t\":\"action\",\"kind\":\"reload\",\"endReason\":\"admin\",\"elapsed\":9999,\"humans\":1,\"gameMode\":\"team\"}");
            w.send(p.id,"{\"t\":\"finish\",\"endReason\":\"last_standing\",\"elapsed\":1}");
            synchronized(r){assertThat(r.endReason).isNull();assertThat(r.phase).isEqualTo("playing");assertThat(r.elapsed).isEqualTo(before);assertThat(r.gameMode).isEqualTo("solo");}
            for(int i=1;i<4;i++)r.hurt(ps.get(i),100,p);synchronized(r){r.resolveDeaths(r.lastStep);}
            double finishedAt=r.elapsed;
            w.send(p.id,"{\"t\":\"input\",\"seq\":2,\"x\":0,\"z\":0,\"yaw\":0,\"pitch\":0,\"endReason\":\"time_limit\",\"elapsed\":480}");
            var result=BattleStore.resultOf(r);
            assertThat(result.endReason()).isEqualTo("last_standing");assertThat(result.elapsedSeconds()).isEqualTo(finishedAt);
            assertThat(BattleStore.startOf(r).humans()).isEqualTo(4);assertThat(BattleStore.startOf(r).gameMode()).isEqualTo("solo");
        }
    }
}
