package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;

class CasinoDealerFeeTest {
    @Test void chargesOnlyWholeChipsOfPositiveNetProfit() {
        assertThat(CasinoDealerFee.amount(200, 240)).isEqualTo(4);
        assertThat(CasinoDealerFee.payout(200, 240)).isEqualTo(236);
        assertThat(CasinoDealerFee.amount(100, 119)).isEqualTo(1);
        assertThat(CasinoDealerFee.amount(100, 109)).isZero();
        assertThat(CasinoDealerFee.amount(100, 100)).isZero();
        assertThat(CasinoDealerFee.amount(100, 0)).isZero();
        assertThat(CasinoDealerFee.payout(100, 195)).isEqualTo(186);
        assertThat(CasinoDealerFee.payout(100, 250)).isEqualTo(235);
        assertThat(CasinoDealerFee.amount(0, Long.MAX_VALUE)).isEqualTo(Long.MAX_VALUE / 10);
        assertThatThrownBy(() -> CasinoDealerFee.amount(-1, 20)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> CasinoDealerFee.amount(20, -1)).isInstanceOf(IllegalArgumentException.class);
    }
}
