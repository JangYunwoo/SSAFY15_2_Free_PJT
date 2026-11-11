package com.ssafy.seoulisland.coop;

import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class CoopConstructionLabTest {
    final UUID a=UUID.randomUUID(),b=UUID.randomUUID();
    final List<CoopConstructionLab.Credit> credits=new ArrayList<>();
    final CoopConstructionLab lab=new CoopConstructionLab(List.of(new CoopSession.Member(a,"가",0),new CoopSession.Member(b,"나",0)),0,9,credits::add);
    final List<Map<String,Object>> trace=new ArrayList<>();
    final Map<UUID,Long> sequence=new HashMap<>();long now;
    @SuppressWarnings("unchecked") CoopConstructionLab.Worker worker(UUID id){return ((Map<UUID,CoopConstructionLab.Worker>)ReflectionTestUtils.getField(lab,"workers")).get(id);}
    void place(UUID id,double x,double z){worker(id).x=x;worker(id).z=z;}
    boolean input(UUID id,int keys,String action,Object...extra){
        var body=new LinkedHashMap<String,Object>();body.put("seq",sequence.merge(id,1L,Long::sum));body.put("keys",keys);body.put("task",lab.revision());if(action!=null)body.put("action",action);
        for(int i=0;i<extra.length;i+=2)body.put((String)extra[i],extra[i+1]);
        return lab.input(id,new JsonMapper().valueToTree(body),now);
    }
    void tick(double seconds){long end=now+Math.round(seconds*1000);while(now<end){now=Math.min(end,now+25);lab.tick(now);}}
    void pickup(UUID id,int count){place(id,-7,4);for(int i=0;i<count;i++)input(id,0,"interact");}
    double[] pad(){return ReflectionTestUtils.invokeMethod(lab,"pad");}
    void atPad(UUID id){var p=pad();place(id,p[0],p[1]);}
    @Test void 플레이어별_이동과_입력은_독립되고_오래된_입력과_위치_조작은_거부한다(){
        double x=worker(a).x;input(a,CoopConstructionLab.W,null);tick(.3);
        assertThat(worker(a).z).isLessThan(8);assertThat(worker(b).z).isEqualTo(8);
        double z=worker(a).z;tick(1);assertThat(worker(a).z).isGreaterThan(z-.5);
        JsonNode stale=new JsonMapper().valueToTree(Map.of("seq",1,"keys",CoopConstructionLab.D,"x",1000,"z",1000));
        assertThat(lab.input(a,stale,now)).isFalse();assertThat(worker(a).x).isEqualTo(x);
        assertThat(lab.input(UUID.randomUUID(),stale,now)).isFalse();
        assertThat(input(a,9999,null)).isFalse();
    }
    @Test void 두_사람이_운반한_자재는_공유하고_직접시공은_한명만_점유한다(){
        pickup(a,2);pickup(b,2);atPad(a);input(a,0,"interact");atPad(b);input(b,0,"interact");
        assertThat(lab.view().get("stock")).isEqualTo(4);
        input(a,CoopConstructionLab.E,"interact");input(b,CoopConstructionLab.E,"interact");
        assertThat(lab.view().get("manualBy")).isEqualTo(a);
        assertThat(lab.view().get("stock")).isEqualTo(2);
        for(int i=0;i<38;i++){input(a,CoopConstructionLab.E,null);tick(.1);}
        assertThat(lab.total()).isEqualTo(1);
        assertThat(credits.stream().filter(c->c.kind().equals("delivered")).mapToInt(CoopConstructionLab.Credit::amount).sum()).isEqualTo(4);
        assertThat(credits.stream().filter(c->c.kind().equals("assembled")).map(CoopConstructionLab.Credit::player)).containsExactly(a);
    }
    @Test void 연결해제는_작업을_해제하고_재료를_반환하며_재접속에_키가_남지않는다(){
        pickup(a,2);atPad(a);input(a,CoopConstructionLab.E,"interact");lab.online(a,false);
        assertThat(lab.view().get("manualBy")).isNull();assertThat(lab.view().get("stock")).isEqualTo(2);
        double z=worker(a).z;tick(1);lab.online(a,true);tick(.2);assertThat(worker(a).z).isEqualTo(z);
        atPad(b);input(b,CoopConstructionLab.E,"interact");assertThat(lab.view().get("manualBy")).isEqualTo(b);
    }
    @Test void 유리는_네번_판정하고_두번_실패하면_파손되어_새_자재를_요구한다(){
        ReflectionTestUtils.setField(lab,"stage",2);ReflectionTestUtils.setField(lab,"stock",2);atPad(a);input(a,0,"interact");
        for(int i=0;i<2;i++){tick(.3);ReflectionTestUtils.setField(lab,"zone",.99);input(a,0,"strike");}
        assertThat(lab.view().get("brokenGlass")).isEqualTo(1);assertThat(lab.view().get("manualBy")).isNull();
        assertThat(lab.total()).isZero();assertThat(lab.view().get("stock")).isEqualTo(0);
        input(a,0,"interact");assertThat(lab.view().get("manualBy")).isNull();
    }
    @Test void 크레인은_한명만_조종하고_다른사람의_후크_분리를_거부한다(){
        ReflectionTestUtils.setField(lab,"stage",1);ReflectionTestUtils.setField(lab,"stock",4);atPad(a);atPad(b);
        input(a,0,"interact");input(b,0,"interact");input(b,0,"strike");
        assertThat(lab.view().get("operator")).isEqualTo(a);assertThat(lab.view().get("drop")).isNull();
        lab.online(a,false);input(b,0,"interact");assertThat(lab.view().get("operator")).isEqualTo(b);
        double height=(double)((Map<?,?>)lab.view().get("crane")).get("height");input(b,CoopConstructionLab.R,null);tick(.25);
        assertThat((double)((Map<?,?>)lab.view().get("crane")).get("height")).isGreaterThan(height);
    }
    @Test void 지붕은_담당자가_정확히_맞춰야_고정되고_연결해제에도_진행이_남는다(){
        ReflectionTestUtils.setField(lab,"stage",3);ReflectionTestUtils.setField(lab,"stock",3);atPad(a);atPad(b);input(a,0,"interact");
        input(b,0,"roof","piece",0,"x",250,"y",145,"angle",0,"lock",true);
        assertThat(((boolean[])ReflectionTestUtils.getField(lab,"locked"))[0]).isFalse();
        var spec=(JsonNode)ReflectionTestUtils.getField(CoopConstructionLab.class,"SPEC");int pattern=(int)ReflectionTestUtils.getField(lab,"pattern");
        var p=spec.path("roofPatterns").path(pattern).path("pieces").path(0);
        input(a,0,"roof","piece",0,"x",p.path("targetX").asDouble(),"y",p.path("targetY").asDouble(),"angle",0,"lock",true);
        assertThat(((boolean[])ReflectionTestUtils.getField(lab,"locked"))[0]).isTrue();
        lab.online(a,false);input(b,0,"interact");assertThat(lab.view().get("roofBy")).isEqualTo(b);
        for(int i=1;i<3;i++){p=spec.path("roofPatterns").path(pattern).path("pieces").path(i);input(b,0,"roof","piece",i,"x",p.path("targetX").asDouble(),"y",p.path("targetY").asDouble(),"angle",0,"lock",true);}
        assertThat(lab.teamStage()).isEqualTo(5);assertThat(lab.view().get("roofBy")).isNull();assertThat(lab.total()).isZero();
    }
    @Test void 스냅샷에_복구정보가_있고_클라이언트의_점수와_완공_조작을_무시한다(){
        pickup(a,2);atPad(a);input(a,0,"interact");input(a,0,"interact","score",999999,"done",true,"stock",99999);
        assertThat(lab.total()).isZero();assertThat(lab.done()).isFalse();assertThat(lab.view().get("stock")).isEqualTo(0);
        assertThat(lab.view()).containsKeys("workers","crane","roof","task","teamStage");
    }
    void supply(UUID courier,int amount){
        String kind=ReflectionTestUtils.invokeMethod(lab,"material");double z="concrete".equals(kind)?4:"glass".equals(kind)?-4:0;
        while(amount>0){int count=Math.min(2,amount);place(courier,-7,z);for(int i=0;i<count;i++)input(courier,0,"interact");atPad(courier);input(courier,0,"interact");amount-=count;}
    }
    void craneLanding(){
        trace.add(lab.view());
        double[] t=ReflectionTestUtils.invokeMethod(lab,"target");
        ReflectionTestUtils.setField(lab,"angle",Math.atan2(t[1]-1,t[0]-4));
        ReflectionTestUtils.setField(lab,"radius",Math.hypot(t[0]-4,t[1]-1));
        ReflectionTestUtils.setField(lab,"height",t[2]+.6);
        input(a,0,"strike");assertThat(lab.view().get("drop")).isNotNull();tick(.8);
    }
    @Test void 두_사람의_운반과_시공으로_여섯_단계를_거쳐_지붕을_한번만_올리고_완공한다(){
        var phases=new LinkedHashSet<Integer>();phases.add(lab.teamStage());trace.add(lab.view());
        for(int job=0;job<3;job++){
            supply(b,2);atPad(a);input(a,CoopConstructionLab.E,"interact");
            for(int i=0;i<37;i++){input(a,CoopConstructionLab.E,null);tick(.1);}
        }
        assertThat(lab.total()).isEqualTo(3);phases.add(lab.teamStage());
        for(int job=0;job<6;job++){supply(b,2);atPad(a);input(a,0,"interact");craneLanding();phases.add(lab.teamStage());}
        assertThat(lab.total()).isEqualTo(9);
        for(int job=0;job<3;job++){
            supply(b,2);atPad(a);input(a,0,"interact");
            for(int bolt=0;bolt<4;bolt++){
                int guard=0;
                while(true){tick(.025);double meter=ReflectionTestUtils.invokeMethod(lab,"meter");double zone=(double)ReflectionTestUtils.getField(lab,"zone"),lastHit=(double)ReflectionTestUtils.getField(lab,"lastHit"),elapsed=(double)ReflectionTestUtils.getField(lab,"elapsed");if(meter>=zone+.025&&meter<=zone+.115&&elapsed-lastHit>=.23)break;if(++guard>400)fail("타이밍 구간에 도달하지 못함");}
                input(a,0,"strike");
            }
        }
        assertThat(lab.total()).isEqualTo(12);phases.add(lab.teamStage());
        supply(b,3);atPad(a);input(a,0,"interact");trace.add(lab.view());
        var spec=(JsonNode)ReflectionTestUtils.getField(CoopConstructionLab.class,"SPEC");int pattern=(int)ReflectionTestUtils.getField(lab,"pattern");
        for(int i=0;i<3;i++){var p=spec.path("roofPatterns").path(pattern).path("pieces").path(i);input(a,0,"roof","piece",i,"x",p.path("targetX").asDouble(),"y",p.path("targetY").asDouble(),"angle",0,"lock",true);}
        phases.add(lab.teamStage());assertThat(lab.total()).isEqualTo(12);
        input(a,0,"interact");craneLanding();assertThat(lab.done()).isTrue();assertThat(lab.total()).isEqualTo(13);
        assertThat(phases).containsExactly(0,1,2,3,4,5);
        long rewards=credits.size();input(a,0,"strike");tick(1);assertThat(credits.size()).isEqualTo(rewards);
        assertThat(credits.stream().filter(c->c.kind().equals("delivered")).mapToInt(CoopConstructionLab.Credit::amount).sum()).isEqualTo(27);
        trace.add(lab.view());
        try{java.nio.file.Files.writeString(java.nio.file.Path.of("build/construction-team-fixture.json"),new JsonMapper().writeValueAsString(trace));}catch(java.io.IOException e){throw new RuntimeException(e);}
    }

}
