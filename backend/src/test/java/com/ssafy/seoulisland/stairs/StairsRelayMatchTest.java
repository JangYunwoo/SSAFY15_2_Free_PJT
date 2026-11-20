package com.ssafy.seoulisland.stairs;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class StairsRelayMatchTest {
    @Test void residentMissingAfterTheWaitFailsOnlyItsSeatAndTheRemainingResidentsCanStartWithBotLegs(){
        var r=room(2);UUID owner=add(r,"owner",0),a=add(r,"a",1),b=add(r,"b",0),c=UUID.randomUUID();
        r.cohort=new StairsRelayMatch.Cohort(owner,UUID.randomUUID(),Map.of(a,1L,b,1L,c,1L),"session",now+1000);
        r.tick(now+2001);assertThat(r.phase).isEqualTo("waiting");
        assertThat(r.cohort.seat(c).failed()).isTrue();assertThat(r.cohort.seat(c).reason).contains("3분 안에");
        assertThat(r.cohort.seat(a).failed()).as("already in the room: arrived in time").isFalse();
        assertThat(r.cohortFailure).isNull();
        r.start(owner,now+2001);assertThat(r.phase).isEqualTo("countdown");
    }
    @Test void joiningNeverStartsTheRoomAndOnlyTheHostCanStart(){
        var r=room(2);UUID owner=add(r,"방장",0),guest=add(r,"손님",1);
        r.tick(now+60_000);assertThat(r.phase).isEqualTo("waiting");
        assertThat(r.view(owner,now,true)).doesNotContainKey("fillIn");
        assertThatThrownBy(()->r.start(guest,now)).hasMessage("방장만 출발시킬 수 있어요");
        add(r,"셋째",0);add(r,"넷째",1);
        r.tick(now+60_000);assertThat(r.phase).isEqualTo("waiting");
        r.start(owner,now);assertThat(r.phase).isEqualTo("countdown");
        r.tick(r.startsAt);assertThat(r.phase).isEqualTo("playing");
    }
    @Test void waitingResidentLeavingFreesItsSeatButOwnerLeavingClosesTheRoom(){
        var r=room(2);UUID owner=add(r,"owner",0),a=add(r,"a",1);
        r.cohort=new StairsRelayMatch.Cohort(owner,UUID.randomUUID(),Map.of(a,1L,UUID.randomUUID(),1L,UUID.randomUUID(),1L),"session",now+StairsRelayMatch.INVITE_WAIT_MS);
        r.leave(a,now);assertThat(r.cohort.seat(a).failed()).isTrue();assertThat(r.cohort.seat(a).reason).isEqualTo("경기방에서 나갔어요");assertThat(r.cohortFailure).isNull();
        r.leave(owner,now);assertThat(r.cohortFailure).isEqualTo("초대한 사람이 나갔어요");
    }
    @Test void cohortCannotStartWithMissingSocketsAndBotStepsAreNeverResidentInputs(){
        StairsRelayMatch r=room(2);UUID owner=add(r,"owner",0),a=add(r,"a",1),b=add(r,"b",0),c=add(r,"c",1);
        r.cohort=new StairsRelayMatch.Cohort(owner,UUID.randomUUID(),Map.of(a,1L,b,1L,c,1L),"session",now+45_000);
        r.detach(c,r.players.get(c).socket,now);
        assertThatThrownBy(()->r.start(owner,now)).isInstanceOf(IllegalArgumentException.class);
        r.tick(now+21_000);assertThat(r.phase).isEqualTo("waiting");
        r.attach(c,"back",now);toPlaying(r);
        assertThat(r.step(a,1,now+100)).isTrue();assertThat(r.players.get(a).acceptedSteps).isEqualTo(1);
        assertThat(r.step(a,1,now+200)).isFalse();assertThat(r.players.get(a).acceptedSteps).isEqualTo(1);
        r.leave(c,now);assertThat(r.cohortFailure).isNotNull();
        int before=r.players.get(c).acceptedSteps;r.tick(now+100_000);assertThat(r.players.get(c).acceptedSteps).isEqualTo(before);
    }
    long now=1000;
    StairsRelayMatch room(int size){return new StairsRelayMatch("테스트 계단",size,now,new Random(42));}
    UUID add(StairsRelayMatch r,String name,int team){UUID id=UUID.randomUUID();r.join(id,name,null,team,now);r.attach(id,"s-"+id,now);now+=10;return id;}
    void toPlaying(StairsRelayMatch r){r.start(r.host,now);now=r.startsAt;r.tick(now);assertThat(r.phase).isEqualTo("playing");}
    /** 사람 주자는 gapMs 마다 한 칸 · 50ms 틱 */
    void run(StairsRelayMatch r,Map<UUID,Long> gapMs,long until){
        Map<UUID,Long> next=new HashMap<>(),seq=new HashMap<>();
        while(!r.phase.equals("finished")&&now<until){
            now+=50;
            for(var e:gapMs.entrySet())if(now>=next.getOrDefault(e.getKey(),0L)){if(r.step(e.getKey(),seq.getOrDefault(e.getKey(),0L)+1,now))seq.merge(e.getKey(),1L,Long::sum);next.put(e.getKey(),now+e.getValue());}
            r.tick(now);
        }
    }

    @Test void legsSplitSixtyThreeFloors(){
        assertThat(room(3).legEnds).containsExactly(21,42,63);
        assertThat(room(2).legEnds).containsExactly(32,63);
        assertThatThrownBy(()->room(4)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void teamsFillEvenlyAndPlayersCanPickOrSwitch(){
        StairsRelayMatch r=room(2);UUID a=add(r,"가",-1),b=add(r,"나",-1),c=add(r,"다",0);
        assertThat(r.players.get(a).team).isEqualTo(0);assertThat(r.players.get(b).team).isEqualTo(1);assertThat(r.players.get(c).team).isEqualTo(0);
        UUID d=add(r,"라",0);assertThat(r.players.get(d).team).isEqualTo(1); // 0팀이 차서 다른 팀
        assertThatThrownBy(()->r.switchTeam(a,now)).isInstanceOf(IllegalArgumentException.class); // 1팀도 참
        assertThatThrownBy(()->add(r,"마",-1)).isInstanceOf(IllegalArgumentException.class);
        StairsRelayMatch s=room(3);UUID x=add(s,"x",0);s.switchTeam(x,now);assertThat(s.players.get(x).team).isEqualTo(1);
    }
    @Test void legsGoInJoinOrderAndBotsRunEmptyLegs(){
        StairsRelayMatch r=room(3);UUID host=add(r,"방장",0),mate=add(r,"팀원",0);toPlaying(r);
        assertThat(r.players.get(host).leg).isZero();assertThat(r.players.get(mate).leg).isEqualTo(1);
        // 1팀은 사람이 없어 봇이 혼자 달림
        run(r,Map.of(),now+3_000);assertThat(r.teams[1].floor).isPositive();assertThat(r.teams[0].floor).isZero();
    }
    @Test void onlyTheCurrentRunnerMayStepAndBatonPausesTheNextOne(){
        StairsRelayMatch r=room(2);UUID first=add(r,"첫째",0),second=add(r,"둘째",0);toPlaying(r);
        assertThat(r.step(second,1,now)).isFalse(); // 아직 내 구간 아님
        long seq=0;for(int i=0;i<32;i++){now+=120;assertThat(r.step(first,++seq,now)).isTrue();}
        assertThat(r.teams[0].floor).isEqualTo(32);assertThat(r.teams[0].leg).isEqualTo(1);
        assertThat(r.step(first,++seq,now)).isFalse(); // 내 구간 끝
        assertThat(r.step(second,1,now)).isFalse(); // 바통 받는 중
        now=r.teams[0].batonUntil;assertThat(r.step(second,1,now)).isTrue();assertThat(r.teams[0].floor).isEqualTo(33);
        assertThat(r.step(second,1,now+100)).isFalse(); // 같은 seq 다시
    }
    @Test void tooManyStepsPerSecondAreDropped(){
        StairsRelayMatch r=room(3);UUID me=add(r,"빠름",0);add(r,"상대",1);toPlaying(r);
        int ok=0;for(int i=1;i<=30;i++)if(r.step(me,i,now+i*10))ok++;
        assertThat(ok).isEqualTo(StairsRelayMatch.MAX_STEPS);
    }
    @Test void firstTeamToTopWinsAndHumansInTwoPlayerGamesEarnCoins(){
        StairsRelayMatch r=room(2);UUID a=add(r,"가",0),b=add(r,"나",1);toPlaying(r);
        run(r,Map.of(a,90L,b,400L),now+120_000);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.winner).isEqualTo(0);assertThat(r.teams[0].done).isTrue();
        Map<UUID,Map<String,Object>> rows=new HashMap<>();for(var row:r.results)rows.put((UUID)row.get("player"),row);
        assertThat(rows.get(a).get("won")).isEqualTo(true);assertThat(rows.get(a).get("coins")).isEqualTo(StairsRelayMatch.REWARDS.path("win").asLong());
        assertThat(rows.get(b).get("coins")).isEqualTo(StairsRelayMatch.REWARDS.path("lose").asLong());
    }
    @Test void firstTeamCrossingTheFinishLineEndsTheRelayImmediately(){
        StairsRelayMatch r=room(2);UUID first=add(r,"첫 주자",0),second=add(r,"마지막 주자",0);add(r,"상대",1);toPlaying(r);
        long seq=0;for(int i=0;i<32;i++){now+=100;assertThat(r.step(first,++seq,now)).isTrue();}
        now=r.teams[0].batonUntil;
        for(int i=0;i<31;i++){now+=100;assertThat(r.step(second,i+1,now)).isTrue();}
        assertThat(r.phase).as("다음 틱이나 유예 시간 없이 결승선 통과로 종료").isEqualTo("finished");
        assertThat(r.winner).isZero();assertThat(r.finishedAt).isEqualTo(now);assertThat(r.teams[1].floor).isZero();
    }
    @Test void soloWithBotsIsPracticeWithoutCoins(){
        StairsRelayMatch r=room(3);UUID me=add(r,"혼자",0);toPlaying(r);run(r,Map.of(me,100L),now+300_000);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.results).allSatisfy(row->assertThat(row.get("coins")).isEqualTo(0L));
    }
    @Test void disconnectedRunnerIsReplacedByBotAndLeavingEndsAllHumanGame(){
        StairsRelayMatch r=room(3);UUID a=add(r,"가",0),b=add(r,"나",1);toPlaying(r);
        r.detach(a,"s-"+a,now);run(r,Map.of(),now+StairsRelayMatch.ROOM.path("reconnectSeconds").asLong()*1000+2_000);
        assertThat(r.players.get(a).bot).isTrue();assertThat(r.teams[0].floor).isPositive();
        r.leave(b,now);assertThat(r.phase).isEqualTo("finished");
    }
    @Test void viewShowsRaceForEveryone(){
        StairsRelayMatch r=room(3);UUID a=add(r,"가",0);var lobby=r.view(a,now,true);assertThat(lobby.get("seed")).isNull();
        toPlaying(r);var v=r.view(a,now,false);assertThat(v.get("seed")).isNotNull();assertThat((List<?>)v.get("race")).hasSize(2);assertThat(v.get("legs")).isEqualTo(List.of(21,42,63));
    }
    @Test void scriptedCompanionIsShownAndUsesTheAutomaticRunner(){
        StairsRelayMatch r=room(2);UUID host=add(r,"발표자",0),nahyun=UUID.randomUUID();
        long rosterVersion=r.rosterVersion;
        r.joinScriptedAgent(nahyun,"나현",now);
        assertThat(r.rosterVersion).isEqualTo(rosterVersion+1);
        assertThat(r.players.get(nahyun).bot).isTrue();assertThat(r.players.get(nahyun).agent).isTrue();
        assertThat(r.view(host,now,true).toString()).contains("나현");
        toPlaying(r);run(r,Map.of(host,150L),now+3_000);
        assertThat(r.teams[r.players.get(nahyun).team].floor).isPositive();
    }
    // 2026-11-20 시연: 고정 3인은 외형을 입고 서버가 대신 뛰며, 사람 수 · 초대 주민 기다리기에 들지 않는다
    @Test void demoCastRunnersCarryTheirLookAndDoNotCountAsHumansOrBlockACohort(){
        StairsRelayMatch r=room(2);UUID host=add(r,"발표자",0),npc=UUID.randomUUID();
        var look=tools.jackson.databind.json.JsonMapper.builder().build().createObjectNode().put("top","hoodie");
        r.joinScriptedAgent(npc,"현민",look,now);
        assertThat(r.players.get(npc).look).isEqualTo(look);
        UUID invited=UUID.randomUUID();add(r,"초대주민",1);
        r.cohort=new StairsRelayMatch.Cohort(host,UUID.randomUUID(),Map.of(invited,1L),"session",now+60_000);
        assertThat(r.cohortReady()).as("초대 주민이 아직 안 옴").isFalse();
        r.join(invited,"초대주민2",null,1,now);r.attach(invited,"s-"+invited,now);r.players.get(invited).agent=true;
        assertThat(r.cohortReady()).as("서버가 대신 뛰는 시연 선수는 기다리지 않음").isTrue();
        r.start(r.host,now);
        assertThat(r.humansAtStart).isEqualTo(3);
    }
}
