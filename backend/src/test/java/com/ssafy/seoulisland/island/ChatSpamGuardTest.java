package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class ChatSpamGuardTest {

    private final ChatSpamGuard island = ChatSpamGuard.islandDefaults();

    @Test
    void 정상_대화는_다른_말을_연속으로_보내도_통과한다() {
        var s = new ChatSpamGuard.State();
        String[] talk = {"안녕", "뭐해?", "낚시하러 가자", "ㅇㅋ", "ㅋㅋ", "가자"};
        for (int i = 0; i < talk.length; i++) {
            assertThat(island.check(s, talk[i], 1_000 + i * 1_700L)).isNull();
        }
        // 같은 말 두 번은 괜찮다 (대답 "ㅇㅋ" "ㅇㅋ")
        assertThat(island.check(s, "가자", 12_000)).isNull();
    }

    @Test
    void 같은_말_세_번째_연속은_정규화_후에도_거절한다() {
        var s = new ChatSpamGuard.State();
        assertThat(island.check(s, "돈 줘요", 1_000)).isNull();
        assertThat(island.check(s, "돈줘요!!", 2_000)).isNull();
        assertThat(island.check(s, " 돈 줘 요 ", 3_000)).isEqualTo(ChatSpamGuard.REPEAT_MESSAGE);
        assertThat(island.check(s, "돈 줘요", 4_000)).isEqualTo(ChatSpamGuard.REPEAT_MESSAGE);
        // 다른 말을 하면 다시 셀 수 있다
        assertThat(island.check(s, "부탁해요", 5_000)).isNull();
        assertThat(island.check(s, "돈 줘요", 6_000)).isNull();
    }

    @Test
    void 대소문자_전각_차이도_같은_말로_본다() {
        var s = new ChatSpamGuard.State();
        assertThat(island.check(s, "HELLO", 1_000)).isNull();
        assertThat(island.check(s, "hello", 2_000)).isNull();
        assertThat(island.check(s, "ＨＥＬＬＯ", 3_000)).isEqualTo(ChatSpamGuard.REPEAT_MESSAGE);
    }

    @Test
    void 같은_말도_시간이_지나면_다시_된다() {
        var s = new ChatSpamGuard.State();
        island.check(s, "안녕하세요", 1_000);
        island.check(s, "안녕하세요", 2_000);
        assertThat(island.check(s, "안녕하세요", 3_000)).isNotNull();
        assertThat(island.check(s, "안녕하세요", 32_001)).isNull();
    }

    @Test
    void 십초에_여섯개를_넘으면_십초_막고_지나면_풀린다() {
        var s = new ChatSpamGuard.State();
        for (int i = 0; i < 6; i++) {
            assertThat(island.check(s, "말 " + i, 1_000 + i * 600L)).isNull();
        }
        assertThat(island.check(s, "말 6", 4_700)).contains("10초 뒤에");
        assertThat(island.check(s, "말 7", 9_700)).contains("5초 뒤에");
        assertThat(island.check(s, "말 8", 14_700)).isNull();
    }

    @Test
    void 느린_대화는_빈도_제한에_걸리지_않는다() {
        var s = new ChatSpamGuard.State();
        for (int i = 0; i < 50; i++) {
            assertThat(island.check(s, "말 " + i, 1_000 + i * 1_700L)).isNull();
        }
    }

    @Test
    void 잘못된_설정은_거절한다() {
        assertThatThrownBy(() -> new ChatSpamGuard(1, 6, Duration.ofSeconds(10), Duration.ofSeconds(10), Duration.ofSeconds(30)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new ChatSpamGuard(3, 6, Duration.ZERO, Duration.ofSeconds(10), Duration.ofSeconds(30)))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
