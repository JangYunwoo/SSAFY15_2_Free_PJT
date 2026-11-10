package com.ssafy.seoulisland.casino.lounge;

import static org.assertj.core.api.Assertions.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class LoungeDealerFeeTest {
    @Test void baccaratAndNaturalBlackjackApplyTheFeeAfterTheirOriginalOdds(){
        var natural=LoungeRulesTest.rigged("blackjack",List.of(12,5,8,5));natural.deal();
        assertThat(natural.grossPayout).isEqualTo(250);assertThat(natural.dealerFee).isEqualTo(15);assertThat(natural.payoutTotal).isEqualTo(235);assertThat(natural.net).isEqualTo(135);
        var baccarat=LoungeRulesTest.rigged("baccarat",List.of(0,2,0,2));baccarat.bets=List.of(new LoungeRules.Bet("banker",100));baccarat.deal();
        assertThat(baccarat.grossPayout).isEqualTo(195);assertThat(baccarat.dealerFee).isEqualTo(9);assertThat(baccarat.payoutTotal).isEqualTo(186);
    }
    @Test void combinesAllWagersBeforeChargingAndNeverChargesLosses(){
        var round=LoungeRound.start("roulette",List.of(new LoungeRules.Bet("number:0",100),new LoungeRules.Bet("red",100)),new Random(7){@Override public int nextInt(int bound){return 0;}});
        assertThat(round.grossPayout).isEqualTo(3600);assertThat(round.dealerFee).isEqualTo(340);assertThat(round.payoutTotal).isEqualTo(3260);
        var lost=LoungeRound.start("roulette",List.of(new LoungeRules.Bet("red",100)),new Random(7){@Override public int nextInt(int bound){return 0;}});
        assertThat(lost.dealerFee).isZero();assertThat(lost.net).isEqualTo(-100);
    }
}
