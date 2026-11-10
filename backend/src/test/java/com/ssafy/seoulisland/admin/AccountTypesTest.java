package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 계정 유형 탭 (2026-11-07 터미널 2 §3) */
class AccountTypesTest {

    @Test
    @DisplayName("기본 탭은 실제 유저만, 옛 filter=admin · experiment 는 탭으로, 삭제 · 전체 기록은 모든 유형, 모르는 탭은 실제 유저")
    void 탭() {
        assertThat(AccountTypes.view(null, null)).satisfies(v -> {
            assertThat(v.type()).isEqualTo("REAL_USER");
            assertThat(v.typeCondition()).isEqualTo("a.account_type = 'REAL_USER'");
            assertThat(v.experiment()).isFalse();
        });
        assertThat(AccountTypes.view(null, "admin").type()).isEqualTo("ADMIN");
        assertThat(AccountTypes.view(null, "admin").filter()).isEmpty();
        assertThat(AccountTypes.view(null, "experiment")).satisfies(v -> {
            assertThat(v.type()).isEqualTo("TEST");
            assertThat(v.typeCondition()).contains("GUEST_BOT", "TEST_ACCOUNT");
            assertThat(v.experiment()).isTrue();
        });
        assertThat(AccountTypes.view(null, "deleted").type()).isEqualTo("ALL");
        assertThat(AccountTypes.view("ai_agent", "online")).satisfies(v -> {
            assertThat(v.type()).isEqualTo("AI_AGENT");
            assertThat(v.filter()).isEqualTo("online");
        });
        assertThat(AccountTypes.view("HACK'; DROP", null).type()).isEqualTo("REAL_USER");
        assertThat(AccountTypes.LEARNING_SAMPLE).isEqualTo("a.account_type = 'REAL_USER'");
    }
}
