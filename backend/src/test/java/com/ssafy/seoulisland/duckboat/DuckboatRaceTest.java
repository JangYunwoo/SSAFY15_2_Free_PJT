package com.ssafy.seoulisland.duckboat;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 화면(duckboatRace.js)이 기록한 골든과 서버 계산이 같은지 — frontend/scripts/record-duckboat-golden.mjs 로 기록. */
class DuckboatRaceTest {
    static JsonNode golden(){try(var in=DuckboatRaceTest.class.getResourceAsStream("/duckboat-race-golden.json")){return JsonMapper.builder().build().readTree(in);}catch(Exception e){throw new IllegalStateException(e);}}

    /** frontend/tests/duckboatGolden.js runScenario 와 같은 순서: steer → leave → 물대포(uses) → tap(feet 면 왼발·오른발 번갈아) → step. */
    static DuckboatRace run(JsonNode sc,List<double[][]> snaps){
        DuckboatRace race=new DuckboatRace(sc.path("seed").asInt(),sc.path("boats").asInt(),sc.path("humans").asInt());
        Map<Integer,List<Integer>> tapAt=new HashMap<>();
        for(var e:sc.path("taps").properties())for(JsonNode k:e.getValue())tapAt.computeIfAbsent(k.asInt(),x->new ArrayList<>()).add(Integer.parseInt(e.getKey()));
        Set<Integer> feet=new HashSet<>();for(JsonNode f:sc.path("feet"))feet.add(f.asInt());Map<Integer,Integer> count=new HashMap<>();
        for(int k=1;k<=sc.path("steps").asInt();k++){
            for(JsonNode s:sc.path("steers"))if(s.get(0).asInt()==k)race.steer(s.get(1).asInt(),s.get(2).asInt());
            for(JsonNode s:sc.path("leave"))if(s.get(0).asInt()==k)race.toBot(s.get(1).asInt());
            for(JsonNode s:sc.path("uses"))if(s.get(0).asInt()==k)race.useItem(s.get(1).asInt());
            for(int i:tapAt.getOrDefault(k,List.of())){int n=count.merge(i,1,Integer::sum);race.tap(i,feet.contains(i)?1+(n%2):0);}
            race.step(DuckboatRace.STEP);race.events.clear();
            if(k%300==0)snaps.add(race.boats.stream().map(b->new double[]{b.x,b.z,b.v}).toArray(double[][]::new));
        }
        return race;
    }

    @Test void sameSeedAndInputsGiveTheSameRaceAsTheBrowser(){
        JsonNode g=golden();assertThat(g.path("scenarios").size()).isGreaterThanOrEqualTo(3);
        for(JsonNode sc:g.path("scenarios")){
            String name=sc.path("name").asText();JsonNode expect=sc.path("expect");List<double[][]> snaps=new ArrayList<>();
            DuckboatRace race=run(sc,snaps);
            assertThat(race.items).as(name+" 부표 개수").hasSize(expect.path("items").asInt());
            for(int i=0;i<race.boats.size();i++)assertThat(race.boats.get(i).skill).as(name+" 봇 실력 "+i).isCloseTo(expect.path("skills").get(i).asDouble(),within(1e-6));
            assertThat(snaps).as(name+" 기록 수").hasSize(expect.path("snaps").size());
            for(int s=0;s<snaps.size();s++)for(int i=0;i<race.boats.size();i++)for(int c=0;c<3;c++)
                assertThat(snaps.get(s)[i][c]).as("%s step %d boat %d [%d]",name,expect.path("snaps").get(s).path("step").asInt(),i,c).isCloseTo(expect.path("snaps").get(s).path("boats").get(i).get(c).asDouble(),within(2e-6));
            for(int i=0;i<race.boats.size();i++){
                JsonNode f=expect.path("finish").get(i);
                assertThat(race.boats.get(i).rank).as(name+" 순위 "+i).isEqualTo(f.path("rank").asInt());
                assertThat(race.boats.get(i).finishT).as(name+" 기록 "+i).isCloseTo(f.path("t").asDouble(),within(1e-6));
            }
        }
    }
    @Test void courseIsStraightAtBothEndsAndCurvyInTheMiddle(){
        assertThat(DuckboatRace.centerX(0)).isZero();assertThat(DuckboatRace.centerX(-DuckboatRace.L)).isZero();
        double max=0;for(int s=1;s<DuckboatRace.L;s++)max=Math.max(max,Math.abs(DuckboatRace.centerX(-s)));
        assertThat(max).isGreaterThan(6);
    }
    @Test void upstreamCurrentPushesBackLessOnTheCalmSide(){
        DuckboatRace r=new DuckboatRace(42,1,1);
        DuckboatRace.Current up=r.currents.stream().filter(c->c.push()>0).findFirst().orElseThrow();
        double mid=(up.z0()+up.z1())/2,calm=r.currentAt(up.side()*DuckboatRace.HW,mid),strong=r.currentAt(-up.side()*DuckboatRace.HW,mid);
        assertThat(calm).isPositive();assertThat(strong).isGreaterThan(calm*2);assertThat(r.currentAt(0,0)).isZero();
    }
    @Test void itemRollsFavourTheBackOfThePack(){
        int pigeon=DuckboatRace.ITEM_NAMES.indexOf("pigeon")+1,rocket=DuckboatRace.ITEM_NAMES.indexOf("rocket")+1;
        int frontPigeon=0,frontRocket=0,backRocket=0;
        for(int k=0;k<1000;k++){double roll=k/1000.0;if(DuckboatRace.rollItem(roll,0,6)==pigeon)frontPigeon++;if(DuckboatRace.rollItem(roll,0,6)==rocket)frontRocket++;if(DuckboatRace.rollItem(roll,5,6)==rocket)backRocket++;}
        assertThat(frontPigeon).isZero();assertThat(backRocket).isGreaterThan(frontRocket*2);
    }
    @Test void rngMatchesMulberry32FromRngJs(){
        // rng.js: rng(1) 의 처음 세 값 (node -e "import('./src/game/rng.js').then(m=>{const r=m.rng(1);console.log(r(),r(),r())})")
        DuckboatRace.Rng r=new DuckboatRace.Rng(1);
        assertThat(r.next()).isEqualTo(0.6270739405881613);assertThat(r.next()).isEqualTo(0.002735721180215478);assertThat(r.next()).isEqualTo(0.5274470399599522);
    }
    @Test void tapsOnlyMoveHumanBoatsAndBotsTakeOverLeavers(){
        DuckboatRace r=new DuckboatRace(3,6,2);
        assertThat(r.tap(0)).isTrue();assertThat(r.tap(1)).isTrue();assertThat(r.tap(2)).isFalse();assertThat(r.tap(9)).isFalse();
        r.toBot(1);assertThat(r.tap(1)).isFalse();
        for(int k=0;k<60*80&&!r.allDone();k++)r.step(DuckboatRace.STEP);
        assertThat(r.boats.get(1).done).isTrue();assertThat(r.liveRanks()).containsExactlyInAnyOrder(1,2,3,4,5,6);
    }
    @Test void advanceRunsFixedStepsAndCapsLongFrames(){
        DuckboatRace a=new DuckboatRace(5,6,1),b=new DuckboatRace(5,6,1);
        for(int k=0;k<120;k++)a.advance(1.0/60);for(int k=0;k<60;k++)b.advance(1.0/30);
        assertThat(a.t).isCloseTo(b.t,within(1e-9));assertThat(new DuckboatRace(5,6,1).advance(5)).isEqualTo(8);
    }
}
