package com.ssafy.seoulisland.demo;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.island.Island;

/** 시연 NPC 종빈 · 현민: 평소 자리 · 동작 · 외형 · 스위치. */
class DemoTrioTest {
    final Island island = mock(Island.class);
    final JdbcClient db = mock(JdbcClient.class, RETURNS_DEEP_STUBS);

    DemoTrio trio(boolean on) { return new DemoTrio(on, island, db); }

    @Test void bothStandAtTheirHomeDoingTheirOwnThing() {
        var list = trio(true).wire(1000, false);
        assertThat(list).extracting(e -> e.get("id")).containsExactly("npc-hyunmin", "npc-jongbin");
        assertThat(list).extracting(e -> e.get("name")).containsExactly("현민", "종빈");
        assertThat(list).extracting(e -> e.get("a")).containsExactly("work", "bench");
        assertThat(list.getFirst()).containsEntry("x", -12.5).containsEntry("z", 90.5).containsEntry("pl", "world").doesNotContainKey("look");
    }
    @Test void theLookIsThePlayersLookOrTheDefaultWhenMissing() {
        when(db.sql(anyString()).param(any()).query(String.class).optional())
                .thenReturn(Optional.of("{\"top\":\"hoodie\",\"hair\":3}"), Optional.empty());
        var t = trio(true);
        t.loadLooks();
        var list = t.wire(1000, true);
        assertThat(list.get(0).get("look")).isEqualTo(Map.of("top", "hoodie", "hair", 3));
        assertThat(list.get(1).get("look")).isEqualTo(Map.of());
    }
    @Test void aBrokenLookNeverStopsThem() {
        when(db.sql(anyString()).param(any()).query(String.class).optional()).thenThrow(new IllegalStateException("db down"));
        var t = trio(true);
        assertThatCode(t::loadLooks).doesNotThrowAnyException();
        assertThat(t.wire(1000, true).getFirst().get("look")).isEqualTo(Map.of());
    }
    @Test void eachTickTellsTheWholeIsland() {
        trio(true).tick(1000);
        verify(island).announce(argThat(m -> "demo-npc".equals(m.get("t")) && ((List<?>) m.get("list")).size() == 2));
    }
    @Test void theSwitchOffKeepsThemAway() {
        var t = trio(false);
        t.start();
        assertThat(t.enabled()).isFalse();
        verifyNoInteractions(island);
    }
}
