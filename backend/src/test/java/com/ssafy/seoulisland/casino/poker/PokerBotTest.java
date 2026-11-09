package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class PokerBotTest {
    @Test void botWaitsBeforeActingAndOnlyActsOncePerThinkingPeriod(){
        long now=1000;PokerTable t=new PokerTable("혼자",new Random(1),now,true);UUID human=UUID.randomUUID();t.join(human,"나",now);t.addBot("AI",now);t.start(human,t.revision,now);
        t.act(human,t.revision,"call",null,++now);long before=t.revision;
        t.tick(now+1199);assertThat(t.revision).isEqualTo(before);
        t.tick(now+1200);assertThat(t.revision).isEqualTo(before+1);assertThat(t.seats.get(t.turn).bot).isTrue(); // same bot opens flop
        t.tick(now+1200);assertThat(t.revision).isEqualTo(before+1);
    }
    @Test void botChecksFreeWeakHandsAndCanFoldExpensiveWeakHands(){
        var weak=PokerHandTest.cards("2c 7d");var board=PokerHandTest.cards("3h 9s Jc");
        var check=PokerBot.choose(weak,board,100,0,0,2,false,6,new Random(42));assertThat(check.kind()).isEqualTo("check");
        var fold=PokerBot.choose(weak,board,100,0,80,2,true,10,new Random(42));assertThat(fold.kind()).isEqualTo("fold");
        assertThat(weak).isEqualTo(PokerHandTest.cards("2c 7d"));assertThat(board).isEqualTo(PokerHandTest.cards("3h 9s Jc"));
    }
    @Test void botUsesReducedCallThresholdAndRaiseSize(){
        var weak=PokerHandTest.cards("2c 7d");
        assertThat(PokerBot.choose(weak,List.of(),100,0,2,2,false,3,new Random(42)).kind()).isEqualTo("call");
        assertThat(PokerBot.choose(weak,List.of(),100,0,3,2,false,3,new Random(42)).kind()).isEqualTo("fold");
        var raise=PokerBot.choose(PokerHandTest.cards("Ac Ad"),List.of(),100,0,2,2,true,60,new Random(){
            @Override public double nextDouble(){return .2;}
        });
        assertThat(raise.kind()).isEqualTo("raise");assertThat(raise.amount()).isEqualTo(8);
    }
    @Test void soloHandsCompleteLegallyAndConserveAllChipsIncludingShortStacks(){
        for(int seed=0;seed<100;seed++){
            long now=1000;PokerTable t=new PokerTable("혼자",new Random(seed),now,true);UUID human=UUID.randomUUID();t.join(human,"나",now);t.addBot("AI1",now);t.addBot("AI2",now);
            t.seats.get(1).chips=25+seed;int total=t.seats.stream().mapToInt(p->p.chips).sum();t.start(human,t.revision,now);
            int steps=0;
            while(t.phase.equals("playing")){
                var p=t.seats.get(t.turn);
                if(p.bot){now+=1300;t.tick(now);}else t.act(human,t.revision,p.bet<t.currentBet?"call":"check",null,++now);
                assertThat(++steps).isLessThan(150);
                int current=t.seats.stream().mapToInt(s->s.chips+(t.phase.equals("playing")?s.total:0)).sum();assertThat(current).isEqualTo(total);
                assertThat(t.seats).allMatch(s->s.chips>=0);
            }
        }
    }
    @Test void bustedHumanCannotStartAHandBetweenOnlyBots(){
        long now=1000;PokerTable t=new PokerTable("혼자",new Random(1),now,true);UUID human=UUID.randomUUID();t.join(human,"나",now);t.addBot("AI1",now);t.addBot("AI2",now);t.member(human).chips=0;
        assertThatThrownBy(()->t.start(human,t.revision,now)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("새 싱글 게임");
    }
}
