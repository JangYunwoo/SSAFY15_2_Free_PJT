package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/** 관리자 사유 공통 검사 (9번 2-b, 기본안 D3: trim 후 2~500자). */
class AdminReasonTest {

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", " ", "a", " ㅇ ", "\t\n"})
    @DisplayName("비었거나 1자면 400 INVALID_REQUEST {field: reason}")
    void 짧으면_거절(String raw) {
        assertThatThrownBy(() -> AdminReason.require(raw))
                .isInstanceOfSatisfying(ApiV1Exception.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INVALID_REQUEST);
                    assertThat(e.details()).containsEntry("field", "reason");
                });
    }

    @Test
    @DisplayName("501자면 거절, 500자 · 2자는 통과하고 앞뒤 공백을 지운다")
    void 길이() {
        assertThatThrownBy(() -> AdminReason.require("가".repeat(501))).isInstanceOf(ApiV1Exception.class);
        assertThat(AdminReason.require("가".repeat(500))).hasSize(500);
        assertThat(AdminReason.require("  점검 ")).isEqualTo("점검");
    }

    @Test
    @DisplayName("선택 사유: 비우면 기본 문구, 적었으면 같은 규칙")
    void 선택() {
        assertThat(AdminReason.optional(null, "QA 보드")).isEqualTo("QA 보드");
        assertThat(AdminReason.optional("  ", "QA 보드")).isEqualTo("QA 보드");
        assertThat(AdminReason.optional(" 재검사 ", "QA 보드")).isEqualTo("재검사");
        assertThatThrownBy(() -> AdminReason.optional("a", "QA 보드")).isInstanceOf(ApiV1Exception.class);
    }
}
