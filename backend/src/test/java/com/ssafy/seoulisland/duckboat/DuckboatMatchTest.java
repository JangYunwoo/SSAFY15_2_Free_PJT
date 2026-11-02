package com.ssafy.seoulisland.duckboat;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class DuckboatMatchTest {
    long now=1000;
    DuckboatMatch room(int n){DuckboatMatch r=new DuckboatMatch("테스트 오리배",6,now,new Random(42));for(int i=0;i<n;i++)add(r,"주민"+i);return r;}
    UUID add(DuckboatMatch r,String name){UUID id=UUID.randomUUID();r.join(id,name,null,now);r.attach(id,"s-"+id,now);return id;}
    List<UUID> ids(DuckboatMatch r){return new ArrayList<>(r.players.keySet());}
    void toPlaying(DuckboatMatch r){r.start(r.host,now);now=r.startsAt;r.tick(now);assertThat(r.phase).isEqualTo("playing");}
    /** 50ms 틱마다 사람들이 gapMs 간격으로 페달 (서버 틱과 같은 박자). */
    void race(DuckboatMatch r,Map<UUID,Long> gapMs,long until){
        Map<UUID,Long> next=new HashMap<>(),seq=new HashMap<>();
        while(!r.phase.equals("finished")&&now<until){
            now+=50;
            for(var e:gapMs.entrySet())if(now>=next.getOrDefault(e.getKey(),0L)){r.tap(e.getKey(),seq.merge(e.getKey(),1L,Long::sum),now);next.put(e.getKey(),now+e.getValue());}
            r.tick(now);
        }
    }

    @Test void secondPlayerStartsThirtySecondTimerThatLaterJoinersDoNotReset(){
        DuckboatMatch r=room(1);r.tick(now+=60_000);assertThat(r.phase).isEqualTo("waiting");assertThat(r.fillAt).isZero();
        add(r,"둘째");long first=r.fillAt;assertThat(first).isEqualTo(now+30_000);
        now+=10_000;add(r,"셋째");assertThat(r.fillAt).isEqualTo(first);
        r.tick(first-1);assertThat(r.phase).isEqualTo("waiting");
        r.tick(first);assertThat(r.phase).isEqualTo("countdown");assertThat(r.race.boats).hasSize(6);assertThat(r.race.boats.stream().filter(b->b.human)).hasSize(3);
    }
    @Test void fullRoomStartsFiveSecondsLaterAndSeventhIsRejected(){
        DuckboatMatch r=room(5);long timer=r.fillAt;add(r,"여섯째");assertThat(r.fillAt).isEqualTo(Math.min(timer,now+5_000));
        assertThatThrownBy(()->add(r,"일곱째")).isInstanceOf(IllegalArgumentException.class);
        r.tick(now+5_000);assertThat(r.phase).isEqualTo("countdown");assertThatThrownBy(()->add(r,"늦게")).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void timerStopsWhenBackToOneAndOnlyHostCanStartAlone(){
        DuckboatMatch r=room(2);UUID guest=ids(r).get(1);assertThat(r.fillAt).isPositive();
        r.leave(guest,now);assertThat(r.fillAt).isZero();
        UUID other=add(r,"새 주민");assertThatThrownBy(()->r.start(other,now)).isInstanceOf(IllegalArgumentException.class);
        r.leave(other,now);r.start(r.host,now);assertThat(r.phase).isEqualTo("countdown");assertThat(r.humansAtStart).isEqualTo(1);
    }
    @Test void tapsOnlyCountWhilePlayingInOrderAndAtMostTwelvePerSecond(){
        DuckboatMatch r=room(2);UUID me=r.host;r.start(me,now);
        assertThat(r.tap(me,1,now)).isFalse(); // 카운트다운 중
        now=r.startsAt;r.tick(now);
        assertThat(r.tap(me,1,now)).isTrue();assertThat(r.tap(me,1,now)).isFalse();assertThat(r.tap(me,0,now)).isFalse(); // 다시 보낸 것
        int ok=0;for(int s=2;s<40;s++)if(r.tap(me,s,now+s))ok++;
        assertThat(ok).isEqualTo(11); // 1초에 12번까지 (첫 번째 포함)
        assertThat(r.tap(me,100,now+1001)).isTrue();
    }
    @Test void disconnectedPlayerGetsTwentySecondsThenABotRowsTheirBoat(){
        DuckboatMatch r=room(2);UUID a=ids(r).get(0),b=ids(r).get(1);toPlaying(r);
        r.detach(b,"s-"+b,now);r.tick(now+=19_000);assertThat(r.players.get(b).bot).isFalse();
        r.attach(b,"s2",now);assertThat(r.tap(b,1,now)).isTrue(); // 20초 안에 돌아오면 그대로
        r.detach(b,"s2",now);r.tick(now+=20_100);assertThat(r.players.get(b).bot).isTrue();assertThat(r.race.boats.get(r.players.get(b).boat).human).isFalse();
        r.attach(b,"s3",now);assertThat(r.tap(b,2,now)).isFalse();
        r.leave(a,now);assertThat(r.phase).isEqualTo("finished"); // 직접 달리는 사람이 없으면 끝
    }
    @Test void finishedRaceRanksAllSixBoatsAndPaysTopThreeHumansOnlyWhenTwoStarted(){
        DuckboatMatch r=room(2);UUID fast=ids(r).get(0),slow=ids(r).get(1);toPlaying(r);
        race(r,Map.of(fast,150L,slow,400L),now+80_000);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.results).hasSize(2);
        var first=r.results.get(0);assertThat(first.get("player")).isEqualTo(fast);assertThat((int)first.get("rank")).isBetween(1,3);
        assertThat(first.get("coins")).isEqualTo(new long[]{60,40,20}[(int)first.get("rank")-1]);
        for(var row:r.results)if((int)row.get("rank")>3)assertThat(row.get("coins")).isEqualTo(0L);
        assertThat(Arrays.stream(r.race.liveRanks()).sorted().toArray()).containsExactly(1,2,3,4,5,6);
    }
    @Test void soloRaceWithBotsPaysNothingAndTimeLimitEndsTheRace(){
        DuckboatMatch r=room(1);toPlaying(r);
        race(r,Map.of(r.host,150L),now+80_000);
        assertThat(r.phase).isEqualTo("finished");assertThat(r.results.get(0).get("coins")).isEqualTo(0L);
        DuckboatMatch idle=room(2);toPlaying(idle);idle.tick(now=idle.endsAt);assertThat(idle.phase).isEqualTo("finished");
        assertThat(idle.results).allSatisfy(row->{assertThat(row.get("finished")).isEqualTo(false);assertThat(row.get("coins")).isEqualTo(0L);});
    }
    @Test void viewCarriesSeedBoatsAndTimers(){
        DuckboatMatch r=room(2);var waiting=r.view(r.host,now,true);assertThat(waiting.get("fillIn")).isEqualTo(30.0);assertThat(waiting.get("seed")).isNull();
        toPlaying(r);var v=r.view(r.host,now,false);
        assertThat(v.get("seed")).isEqualTo(r.seed);assertThat((List<?>)v.get("boats")).hasSize(6);assertThat(v.get("phase")).isEqualTo("playing");
        assertThatThrownBy(()->r.view(UUID.randomUUID(),now,false)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void waterCannonNeedsAPickupAndAlternatingFeetBuildRhythm(){
        DuckboatMatch r=room(2);UUID me=r.host;r.start(me,now);
        assertThat(r.use(me)).isFalse(); // 카운트다운 중
        now=r.startsAt;r.tick(now);
        assertThat(r.use(me)).isFalse(); // 물대포 상자를 아직 안 주움
        DuckboatRace.Boat b=r.race.boats.get(0);b.item=1;
        assertThat(r.use(me)).isTrue();assertThat(b.item).isZero();assertThat(r.use(me)).isFalse();
        int combo=DuckboatRace.RULES.path("rhythm").path("combo").asInt();
        for(int k=1;k<combo;k++){now+=250;r.tick(now);assertThat(r.tap(me,k,1+(k%2),now)).isTrue();}
        assertThat(b.combo).isEqualTo(combo-1);
        var row=(Map<?,?>)((List<?>)r.view(me,now,false).get("boats")).get(0);
        assertThat(row.get("combo")).isEqualTo(combo-1);assertThat(row.get("item")).isEqualTo(0);
    }
    @Test void itemUseGoesIntoTheFeedAndViewCarriesEffectsAndBananas(){
        DuckboatMatch r=room(2);UUID me=r.host;toPlaying(r);
        DuckboatRace.Boat b=r.race.boats.get(0);
        b.item=DuckboatRace.ITEM_NAMES.indexOf("banana")+1;assertThat(r.use(me)).isTrue();
        r.tick(now+=50);
        var v=r.view(me,now,false);
        assertThat((List<?>)v.get("drops")).hasSize(1);
        assertThat((List<?>)v.get("feed")).anySatisfy(f->{assertThat(((Map<?,?>)f).get("type")).isEqualTo("banana");assertThat(((Map<?,?>)f).get("i")).isEqualTo(0);});
        b.item=DuckboatRace.ITEM_NAMES.indexOf("dive")+1;assertThat(r.use(me)).isTrue();r.tick(now+=50);
        var row=(Map<?,?>)((List<?>)r.view(me,now,false).get("boats")).get(0);
        assertThat((double)row.get("dive")).isPositive();for(String k:List.of("giant","curse","spin","peck","tow"))assertThat(row.containsKey(k)).as(k).isTrue();
        // 소식은 최근 FEED 개만, id 는 계속 늘어남
        for(int k=0;k<DuckboatMatch.FEED+5;k++){b.item=DuckboatRace.ITEM_NAMES.indexOf("rocket")+1;r.use(me);r.tick(now+=50);}
        List<?> feed=(List<?>)r.view(me,now,false).get("feed");
        assertThat(feed).hasSize(DuckboatMatch.FEED);
        assertThat((long)((Map<?,?>)feed.get(feed.size()-1)).get("id")).isGreaterThan(DuckboatMatch.FEED);
    }
    @Test void slowButPedalingPlayerStillFinishesBeforeTheTimeLimitButAnIdleOneDoesNot(){
        DuckboatMatch r=room(2);UUID slow=ids(r).get(0),idle=ids(r).get(1);toPlaying(r);
        race(r,Map.of(slow,900L),r.endsAt+1_000); // 1초에 한 번 남짓 · 끝까지
        assertThat(r.phase).isEqualTo("finished");
        var rows=new HashMap<Object,Map<String,Object>>();for(var row:r.results)rows.put(row.get("player"),row);
        assertThat(rows.get(slow).get("finished")).isEqualTo(true);
        assertThat((double)rows.get(slow).get("time")).isLessThanOrEqualTo(DuckboatRace.DURATION-DuckboatRace.TOW.path("margin").asDouble()+1);
        assertThat(rows.get(idle).get("finished")).isEqualTo(false);
        assertThat(r.race.boats.stream().filter(b->!b.human)).allSatisfy(b->assertThat(b.done).isTrue());
    }
}
