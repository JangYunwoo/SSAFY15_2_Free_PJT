package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class PokerTableTest {
    long now=1000;
    PokerTable table(int n){PokerTable t=new PokerTable("테스트",new Random(42),now);for(int i=0;i<n;i++)t.join(UUID.randomUUID(),"주민"+i,now);return t;}
    void start(PokerTable t){t.start(t.host,t.revision,now);}
    void act(PokerTable t,String kind,Integer amount){t.act(t.seats.get(t.turn).id,t.revision,kind,amount,++now);}
    int total(PokerTable t){return t.seats.stream().mapToInt(p->p.chips+(t.phase.equals("playing")?p.total:0)).sum();}
    @SuppressWarnings("unchecked") List<Map<String,Object>> players(PokerTable t,UUID viewer){return (List<Map<String,Object>>)t.view(viewer,now).get("players");}
    @Test void roomChatIsPrivateBoundedAndDoesNotInvalidateGameActions(){
        PokerTable t=table(2);UUID speaker=t.host;long revision=t.revision;
        var first=t.say(speaker,"  안녕  ",now);
        assertThat(first.get("text")).isEqualTo("안녕");
        assertThat(t.view(t.seats.get(1).id,now).get("chat")).isEqualTo(List.of(first));
        assertThat(t.revision).isEqualTo(revision);
        assertThatThrownBy(()->t.say(UUID.randomUUID(),"침입",now+1000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->t.say(speaker," ",now+1000)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->t.say(speaker,"a".repeat(81),now+1000)).isInstanceOf(IllegalArgumentException.class);
        assertThat(t.say(speaker,"다음",now).get("text")).isEqualTo("다음");
        for(int i=0;i<31;i++)t.say(speaker,"메시지 "+i,now);
        assertThat(t.chat).hasSize(30);
        assertThat(t.chat).doesNotContain(first);
        assertThat(t.revision).isEqualTo(revision);
    }
    @Test void roomChatShowsOnlyMessagesSinceEachJoinAndResetsOnRejoin(){
        PokerTable t=table(1);UUID host=t.host, guest=UUID.randomUUID();
        t.say(host,"입장 전",now);
        t.join(guest,"손님",now);
        assertThat(t.view(guest,now).get("chat")).isEqualTo(List.of());

        var firstVisible=t.say(host,"입장 후",now+1000);
        t.join(guest,"손님",now+1000); // 열린 방을 다시 조회해도 입장 시점은 유지한다.
        assertThat(t.view(guest,now+1000).get("chat")).isEqualTo(List.of(firstVisible));

        t.leave(guest,now+2000);
        t.say(host,"퇴장 중",now+2000);
        t.join(guest,"손님",now+3000);
        assertThat(t.view(guest,now+3000).get("chat")).isEqualTo(List.of());
        var afterRejoin=t.say(host,"재입장 후",now+4000);
        assertThat(t.view(guest,now+4000).get("chat")).isEqualTo(List.of(afterRejoin));
        assertThat(((List<?>)t.view(host,now+4000).get("chat"))).hasSize(4);
    }
    @Test void headsUpBlindsAndTurnRotateAndPrivateCardsNeverLeak(){
        PokerTable t=table(2);start(t);
        assertThat(t.dealer).isZero();assertThat(t.turn).isZero();assertThat(t.seats.get(0).bet).isEqualTo(1);assertThat(t.seats.get(1).bet).isEqualTo(2);
        assertThat(t.seats).allMatch(p->p.chips+p.bet==100);
        assertThat(t.message).contains("블라인드 1 / 2");
        var view=players(t,t.host);assertThat((List<?>)view.get(0).get("cards")).hasSize(2);assertThat((List<?>)view.get(1).get("cards")).isEmpty();
        act(t,"call",null);act(t,"check",null);assertThat(t.street).isEqualTo("flop");assertThat(t.turn).isEqualTo(1);assertThat(t.board).hasSize(3);
        act(t,"fold",null);assertThat(t.phase).isEqualTo("showdown");assertThat(total(t)).isEqualTo(200);
        assertThat((List<?>)players(t,t.host).get(1).get("cards")).isEmpty();
        start(t);assertThat(t.dealer).isEqualTo(1);assertThat(t.turn).isEqualTo(1);assertThat(total(t)).isEqualTo(200);
    }
    @Test void multiplayerDealerBlindsAndFirstActorFollowHoldemOrder(){
        PokerTable t=table(4);start(t);assertThat(t.seats.get(1).bet).isEqualTo(1);assertThat(t.seats.get(2).bet).isEqualTo(2);assertThat(t.turn).isEqualTo(3);
        act(t,"call",null);act(t,"call",null);act(t,"call",null);assertThat(t.turn).isEqualTo(2);act(t,"check",null);assertThat(t.street).isEqualTo("flop");assertThat(t.turn).isEqualTo(1);
    }
    @Test void staleDuplicateOutOfTurnAndUnderMinimumBetAreRejectedWithoutChipChanges(){
        PokerTable t=table(3);start(t);UUID actor=t.seats.get(t.turn).id;long rev=t.revision;
        assertThatThrownBy(()->t.act(t.seats.get(1).id,rev,"fold",null,now)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->t.act(actor,rev,"raise",3,now)).isInstanceOf(IllegalArgumentException.class);assertThat(total(t)).isEqualTo(300);
        act(t,"raise",6);assertThat(t.currentBet).isEqualTo(6);assertThat(t.minRaise).isEqualTo(4);
        assertThatThrownBy(()->t.act(actor,rev,"raise",6,now)).isInstanceOf(IllegalArgumentException.class);assertThat(total(t)).isEqualTo(300);
    }
    @Test void minimumBetRemainsSeparateFromTheMinimumRaiseTarget(){
        PokerTable t=table(3);start(t);
        var actions=(Map<?,?>)t.view(t.seats.get(t.turn).id,now).get("actions");
        assertThat(actions.get("minimumBet")).isEqualTo(2);assertThat(actions.get("min")).isEqualTo(4);
        act(t,"raise",6);
        actions=(Map<?,?>)t.view(t.seats.get(t.turn).id,now).get("actions");
        assertThat(actions.get("minimumBet")).isEqualTo(2);assertThat(actions.get("min")).isEqualTo(10);
    }
    @Test void shortAllinDoesNotReopenRaiseButCumulativeFullRaiseDoes(){
        PokerTable t=table(4);t.seats.get(2).chips=3;start(t);
        act(t,"call",null);act(t,"call",null);act(t,"call",null); // BB short all-in from 2 to 3
        act(t,"allin",null);assertThat(t.currentBet).isEqualTo(3);assertThat(t.canRaise(t.seats.get(t.turn))).isFalse();
        assertThatThrownBy(()->act(t,"raise",6)).isInstanceOf(IllegalArgumentException.class);
        PokerTable u=table(5);u.seats.get(4).chips=3;u.seats.get(0).chips=4;start(u);
        act(u,"call",null);act(u,"allin",null);act(u,"allin",null);act(u,"call",null);act(u,"call",null);
        assertThat(u.currentBet).isEqualTo(4);assertThat(u.canRaise(u.seats.get(u.turn))).isTrue();
    }
    @Test void allinsRunBoardAndPayMainAndSidePotsOnlyToEligiblePlayers(){
        PokerTable t=table(3);t.seats.get(0).chips=100;t.seats.get(1).chips=200;t.seats.get(2).chips=300;start(t);
        // Predetermine a non-paired board and strength: AA > KK > QQ.
        t.seats.get(0).cards.clear();t.seats.get(0).cards.addAll(PokerHandTest.cards("Ac Ad"));
        t.seats.get(1).cards.clear();t.seats.get(1).cards.addAll(PokerHandTest.cards("Kc Kd"));
        t.seats.get(2).cards.clear();t.seats.get(2).cards.addAll(PokerHandTest.cards("Qc Qd"));
        t.deck.clear();t.deck.addAll(PokerHandTest.cards("9h 7s 6h 8s 2h 3d 4c 5s"));
        act(t,"allin",null);act(t,"allin",null);act(t,"call",null);
        assertThat(t.phase).isEqualTo("showdown");assertThat(t.board).hasSize(5);
        assertThat(t.seats.get(0).chips).isEqualTo(300);assertThat(t.seats.get(1).chips).isEqualTo(200);assertThat(t.seats.get(2).chips).isEqualTo(100);assertThat(total(t)).isEqualTo(600);
        assertThat((List<?>)players(t,t.host).get(1).get("cards")).hasSize(2);
        assertThat(t.awards).hasSize(2).allMatch(a->Boolean.TRUE.equals(a.get("winner")));
        assertThat(t.awards.get(0).get("pots").toString()).contains("메인 팟 승리");
        assertThat(t.awards.get(1).get("pots").toString()).contains("사이드 팟 1 승리");
        var shown=players(t,t.host);
        for(int i=0;i<3;i++){var hand=(PokerHand.Description)shown.get(i).get("showdownHand");assertThat(hand.name()).isEqualTo("원 페어");assertThat(hand.detail()).isEqualTo(new String[]{"A","K","Q"}[i]);}
    }
    @Test void equalHandsSplitPotsAndOddChipGoesLeftOfDealer(){
        PokerTable t=table(3);start(t);t.board.addAll(PokerHandTest.cards("Tc Jc Qc Kc Ac"));
        for(var p:t.seats){p.total=21;p.chips=79;p.bet=21;}t.seats.get(0).folded=true;
        t.finish(true);assertThat(t.seats.get(1).chips).isEqualTo(111);assertThat(t.seats.get(2).chips).isEqualTo(110);assertThat(total(t)).isEqualTo(300);
        assertThat(t.awards).hasSize(2).allMatch(a->Boolean.TRUE.equals(a.get("winner"))&&a.get("pots").toString().contains("공동 승리"));
        assertThat(players(t,t.host).get(0).get("showdownHand")).isNull();
    }
    @Test void uncalledAllinExcessIsReturnedToItsOwner(){
        PokerTable t=table(2);t.seats.get(1).chips=10;start(t);
        t.seats.get(0).cards.clear();t.seats.get(0).cards.addAll(PokerHandTest.cards("Qc Qd"));
        t.seats.get(1).cards.clear();t.seats.get(1).cards.addAll(PokerHandTest.cards("Ac Ad"));
        t.deck.clear();t.deck.addAll(PokerHandTest.cards("9h 7s 6h 8s 2h 3d 4c 5s"));
        act(t,"allin",null);act(t,"call",null);
        assertThat(t.phase).isEqualTo("showdown");assertThat(total(t)).isEqualTo(110);assertThat(t.seats.get(0).chips).isGreaterThanOrEqualTo(90);
        var refunded=t.awards.stream().filter(a->a.get("id").equals(t.seats.get(0).id)).findFirst().orElseThrow();
        assertThat(refunded.get("winner")).isEqualTo(false);assertThat(refunded.get("prize")).isEqualTo(0);assertThat(refunded.get("refund")).isEqualTo(90);
        var winner=t.awards.stream().filter(a->a.get("id").equals(t.seats.get(1).id)).findFirst().orElseThrow();assertThat(winner.get("winner")).isEqualTo(true);assertThat(winner.get("prize")).isEqualTo(20);
    }
    @Test void showdownDescriptionsDoNotLeakBeforeRevealOrAfterNextHandStarts(){
        PokerTable t=table(2);start(t);
        assertThat(players(t,t.host)).allMatch(p->p.get("showdownHand")==null);
        act(t,"fold",null);assertThat(t.awards).hasSize(1);assertThat(t.awards.getFirst().get("winner")).isEqualTo(true);
        assertThat(t.awards.getFirst().get("pots").toString()).contains("폴드 승리");
        assertThat(players(t,t.host)).allMatch(p->p.get("showdownHand")==null);
        start(t);assertThat(t.awards).isEmpty();assertThat(players(t,t.host)).allMatch(p->p.get("showdownHand")==null);
    }
    @Test void publicActionsKeepPaidAmountAndSurviveAStreetChangeUntilTheNextAction(){
        PokerTable t=table(3);start(t);UUID first=t.seats.get(0).id;
        act(t,"call",null);var called=players(t,t.host).get(0);
        assertThat(called.get("lastAction")).isEqualTo("call");assertThat(called.get("actionAmount")).isEqualTo(2);assertThat(called.get("automatic")).isEqualTo(false);
        act(t,"fold",null);act(t,"check",null);assertThat(t.street).isEqualTo("flop");assertThat(t.member(first).lastAction).isEqualTo("call");
        act(t,"check",null);act(t,"raise",4);assertThat(t.member(first).lastAction).isEqualTo("raise");assertThat(t.member(first).actionAmount).isEqualTo(4);
        act(t,"fold",null);start(t);assertThat(t.seats).noneMatch(p->Set.of("call","fold","raise").contains(p.lastAction));
    }
    @Test void automaticFoldIsPublicButDoesNotRevealTheFoldedCards(){
        PokerTable t=table(2);start(t);UUID actor=t.seats.get(t.turn).id;t.tick(t.deadline);
        var other=t.seats.stream().filter(p->!p.id.equals(actor)).findFirst().orElseThrow();
        var folded=players(t,other.id).stream().filter(p->p.get("id").equals(actor)).findFirst().orElseThrow();
        assertThat(folded.get("lastAction")).isEqualTo("fold");assertThat(folded.get("automatic")).isEqualTo(true);
        assertThat((List<?>)folded.get("cards")).isEmpty();assertThat(folded.get("showdownHand")).isNull();
    }
    @Test void timeoutsCheckWhenFreeAndFoldWhenFacingBetAndLeavingTransfersHost(){
        PokerTable t=table(2);start(t);t.tick(t.deadline);assertThat(t.phase).isEqualTo("showdown");assertThat(t.seats.get(0).folded).isTrue();
        start(t);act(t,"call",null);t.tick(t.deadline);assertThat(t.street).isEqualTo("flop");assertThat(t.seats.get(0).folded).isFalse();
        UUID old=t.host;t.leave(old,++now);assertThat(t.host).isNotEqualTo(old);assertThat(t.phase).isEqualTo("showdown");assertThat(total(t)).isEqualTo(200);
    }
    @Test void leavingOutsideTurnDoesNotSkipCurrentPlayerAndCannotJoinDuringHand(){
        PokerTable t=table(4);start(t);UUID actor=t.seats.get(t.turn).id;
        t.leave(t.seats.get(0).id,++now);assertThat(t.seats.get(t.turn).id).isEqualTo(actor);
        assertThatThrownBy(()->t.join(UUID.randomUUID(),"새 주민",now)).isInstanceOf(IllegalArgumentException.class);
        while(t.phase.equals("playing"))act(t,"fold",null);assertThat(total(t)).isEqualTo(400);
    }
    @Test void departedDealerDoesNotResetRotationWhenANewPlayerJoins(){
        PokerTable t=table(4);start(t);while(t.phase.equals("playing"))act(t,"fold",null);
        start(t);assertThat(t.dealer).isEqualTo(1);while(t.phase.equals("playing"))act(t,"fold",null);
        UUID expected=t.seats.get(2).id;t.leave(t.seats.get(1).id,++now);t.completeSet();t.join(UUID.randomUUID(),"새 친구",++now);
        t.resetSet(t.seats.stream().filter(p->!p.left).map(p->p.id).collect(java.util.stream.Collectors.toSet()),++now);start(t);
        assertThat(t.seats.get(t.dealer).id).isEqualTo(expected);
    }
    @Test void randomizedLegalHandsConserveChipsAndNeverStall(){
        Random random=new Random(88);
        for(int sample=0;sample<100;sample++){
            PokerTable t=table(2+sample%5);start(t);int expected=t.seats.size()*100,actions=0;
            while(t.phase.equals("playing")){
                var p=t.seats.get(t.turn);int choice=random.nextInt(5);
                if(choice==0)act(t,"fold",null);
                else if(choice==1&&t.canRaise(p)&&p.chips+p.bet>t.currentBet)act(t,"allin",null);
                else act(t,p.bet<t.currentBet?"call":"check",null);
                assertThat(total(t)).isEqualTo(expected);assertThat(++actions).isLessThan(100);
            }
            assertThat(t.seats).allMatch(p->p.chips>=0);assertThat(total(t)).isEqualTo(expected);
        }
    }
}
