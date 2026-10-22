package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class PokerHandTest {
    static List<Integer> cards(String text){return Arrays.stream(text.split(" ")).map(c->"cdhs".indexOf(c.charAt(1))*13+"23456789TJQKA".indexOf(c.charAt(0))).toList();}
    long rank(String text){return PokerHand.best(cards(text));}
    @Test void allNineCategoriesAreOrdered(){
        String[] hands={"Ac Jd 9h 6s 3c","Ac Ad Jh 6s 3c","Ac Ad Jh Js 3c","Ac Ad Ah 6s 3c","2c 3d 4h 5s 6c","Ac Jc 9c 6c 3c","Ac Ad Ah 6s 6c","Ac Ad Ah As 3c","Tc Jc Qc Kc Ac"};
        long previous=-1;for(int i=0;i<hands.length;i++){long score=rank(hands[i]);assertThat(score).isGreaterThan(previous);assertThat(PokerHand.name(score)).isEqualTo(PokerHand.NAMES[i]);previous=score;}
    }
    @Test void aceLowStraightAndFullFiveCardTieBreakWork(){
        assertThat(rank("Ac 2d 3h 4s 5c")).isLessThan(rank("2c 3d 4h 5s 6c"));
        assertThat(PokerHand.name(rank("Ac 2d 3h 4s 5c"))).isEqualTo("스트레이트");
        assertThat(rank("Ac Ad Kh Qs Jc")).isGreaterThan(rank("Ac Ad Kh Qs Tc"));
        assertThat(rank("Ac Kc Qc 9c 3c")).isGreaterThan(rank("Ad Kd Qd 8d 7d"));
        assertThat(rank("Ac Kd Qh Js Tc")).isEqualTo(rank("Ad Kh Qs Jc Td"));
    }
    @Test void bestOfSevenCanUseBoardAndChoosesHigherOfTwoTrips(){
        assertThat(rank("Ac Ad Ah Kc Kd Kh 2s")).isEqualTo(rank("Ac Ad Ah Kc Kd"));
        assertThat(rank("2d 3h Tc Jc Qc Kc Ac")).isEqualTo(rank("Tc Jc Qc Kc Ac"));
        assertThatThrownBy(()->rank("Ac Ac 2h 3s 4c")).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void currentHandGrowsFromStartingPairThroughFlopTurnAndRiver(){
        var hole=cards("Ac Ad");
        var starting=PokerHand.describe(List.of(),hole);assertThat(starting.name()).isEqualTo("원 페어");assertThat(starting.detail()).isEqualTo("A");assertThat(starting.complete()).isFalse();
        var flop=PokerHand.describe(cards("2c 7d 9h"),hole);assertThat(flop.name()).isEqualTo("원 페어");assertThat(flop.cards()).hasSize(5);assertThat(flop.complete()).isTrue();
        var turn=PokerHand.describe(cards("2c 7d 9h As"),hole);assertThat(turn.name()).isEqualTo("트리플");
        var river=PokerHand.describe(cards("2c 7d 9h As 7s"),hole);assertThat(river.name()).isEqualTo("풀 하우스");assertThat(river.detail()).isEqualTo("A 트리플 + 7 페어");assertThat(river.cards()).containsAll(hole);
    }
    @Test void currentHandCanUseAllFiveBoardCardsWithoutForcingHoleCards(){
        var board=cards("Tc Jc Qc Kc Ac");var hand=PokerHand.describe(board,cards("2d 3h"));
        assertThat(hand.name()).isEqualTo("스트레이트 플러시");assertThat(hand.detail()).isEqualTo("A 하이");assertThat(hand.cards()).containsExactlyElementsOf(board);
        var wheel=PokerHand.describe(cards("2d 3h 4s"),cards("Ac 5c"));assertThat(wheel.name()).isEqualTo("스트레이트");assertThat(wheel.detail()).isEqualTo("5 하이");
        assertThat(PokerHand.describe(List.of(),List.of())).isNull();
    }
    @Test void startingCardsAndTwoPairRanksAreReadable(){
        var suited=PokerHand.describe(List.of(),cards("Ac Kc"));assertThat(suited.name()).isEqualTo("시작 패");assertThat(suited.detail()).isEqualTo("A / K · 같은 무늬");
        var mixed=PokerHand.describe(List.of(),cards("2d Kh"));assertThat(mixed.detail()).isEqualTo("K / 2 · 다른 무늬");
        var twoPair=PokerHand.describe(cards("Ac Kc 2d"),cards("Ad Kh"));assertThat(twoPair.name()).isEqualTo("투 페어");assertThat(twoPair.detail()).isEqualTo("A / K");
    }
}
