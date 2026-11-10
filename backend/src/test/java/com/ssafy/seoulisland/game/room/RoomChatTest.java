package com.ssafy.seoulisland.game.room;

import static org.assertj.core.api.Assertions.*;

import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.island.ChatSpamGuard;

class RoomChatTest {
    final ChatSpamGuard spam = ChatSpamGuard.battleDefaults();

    @Test
    void cleansTextDropsTooFastLinesAndKeepsOnlyRecentHistory() {
        var chat = new RoomChat();
        UUID me = UUID.randomUUID();
        var first = chat.begin(me, "주민", "  안녕\t  하세요 ", 1_000, spam);
        assertThat(first.text()).isEqualTo("안녕 하세요");
        assertThat(chat.begin(me, "주민", "또", 1_200, spam)).isNull(); // 0.5초 안
        assertThatThrownBy(() -> chat.begin(me, "주민", "   ", 2_000, spam)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> chat.begin(me, "주민", "가".repeat(81), 2_000, spam)).isInstanceOf(IllegalArgumentException.class);

        for (int i = 0; i < 35; i++) {
            UUID someone = UUID.randomUUID();
            chat.finish(chat.begin(someone, "주민" + i, "말 " + i, 10_000 + i, spam), "말 " + i, 10_000 + i);
        }
        assertThat(chat.history()).hasSize(30);
        assertThat(chat.history().get(0).get("text")).isEqualTo("말 5");
        assertThat(chat.history().get(29).get("seq")).isEqualTo(35L);
    }

    @Test
    void repeatedSpamIsRefused() {
        var chat = new RoomChat();
        UUID me = UUID.randomUUID();
        assertThatThrownBy(() -> {
            for (int i = 0; i < 6; i++) {
                chat.begin(me, "주민", "같은 말", 1_000 + i * 600L, spam);
            }
        }).isInstanceOf(IllegalArgumentException.class);
    }
}
