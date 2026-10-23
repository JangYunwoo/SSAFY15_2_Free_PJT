package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.mvp.ApiProblem;
import org.junit.jupiter.api.Test;

class CoinLimitsTest {

    private final AdminProperties limits = new AdminProperties(100L, 300L, 1_000L);

    private static String code(Throwable t) {
        return ((ApiProblem) t).code();
    }

    @Test
    void 서버_하루_지급_예산은_지급에만() {
        assertThatCode(() -> CoinLimits.check(limits, 100, 0, 900)).doesNotThrowAnyException();
        assertThatThrownBy(() -> CoinLimits.check(limits, 100, 0, 901))
                .satisfies(t -> org.assertj.core.api.Assertions.assertThat(code(t)).isEqualTo("ISSUE_BUDGET_EXCEEDED"));
        // 회수는 예산을 쓰지 않는다
        assertThatCode(() -> CoinLimits.check(limits, -100, 0, 5_000)).doesNotThrowAnyException();
    }

    @Test
    void 단건과_관리자_하루() {
        assertThatThrownBy(() -> CoinLimits.check(limits, -101, 0, 0))
                .satisfies(t -> org.assertj.core.api.Assertions.assertThat(code(t)).isEqualTo("ADMIN_SINGLE_LIMIT"));
        assertThatCode(() -> CoinLimits.check(limits, -100, 200, 0)).doesNotThrowAnyException();
        assertThatThrownBy(() -> CoinLimits.check(limits, 1, 300, 0))
                .satisfies(t -> org.assertj.core.api.Assertions.assertThat(code(t)).isEqualTo("ADMIN_DAILY_LIMIT"));
        assertThatThrownBy(() -> CoinLimits.check(limits, 0, 0, 0))
                .satisfies(t -> org.assertj.core.api.Assertions.assertThat(code(t)).isEqualTo("INVALID_AMOUNT"));
    }

    @Test
    void 설정이_비면_기본값() {
        AdminProperties d = new AdminProperties(null, 0L, -1L);
        org.assertj.core.api.Assertions.assertThat(d.coinLimitSingle()).isEqualTo(100_000L);
        org.assertj.core.api.Assertions.assertThat(d.coinLimitDaily()).isEqualTo(1_000_000L);
        org.assertj.core.api.Assertions.assertThat(d.dailyIssueBudget()).isEqualTo(50_000_000L);
    }
}
