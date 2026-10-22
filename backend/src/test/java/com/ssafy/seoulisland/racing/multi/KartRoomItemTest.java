package com.ssafy.seoulisland.racing.multi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import org.junit.jupiter.api.Test;

/** 19단계 아이템전 (DB 없이): 확률표 고정 · 상자 · 부스터/방패/미사일 서버 이벤트 · 기록전 방에는 아이템 없음. */
class KartRoomItemTest {
    final UUID a = UUID.randomUUID(), b = UUID.randomUUID();

    @Test
    void 아이템_확률은_셋이_같고_사람_등급_결제와_무관() {
        assertThat(KartRoomMatch.ITEM_ODDS).containsExactly(1 / 3.0, 1 / 3.0, 1 / 3.0);
        KartRoomMatch m = new KartRoomMatch("i", "ITEM", "rookie", 4, 0, new Random(7));
        Map<String, Integer> n = new HashMap<>();
        for (int i = 0; i < 30_000; i++) n.merge(m.roll(), 1, Integer::sum);
        for (String item : KartRoomMatch.ITEMS) assertThat(n.get(item) / 30_000.0).isBetween(0.32, 0.346);
        // 친선 배율(차 등급)이 달라도 같은 seed 면 같은 순서 — 뽑기에는 사람 정보가 들어가지 않음
        KartRoomMatch x = new KartRoomMatch("x", "ITEM", "rookie", 4, 0, new Random(3)), y = new KartRoomMatch("y", "ITEM", "rookie", 4, 0, new Random(3));
        x.join(a, "에이", 1.15, 0);
        y.join(a, "에이", 0.9, 0);
        for (int i = 0; i < 50; i++) assertThat(x.roll()).isEqualTo(y.roll());
    }

    KartRoomMatch racing(String kind) {
        KartRoomMatch m = new KartRoomMatch("t", kind, "rookie", 4, 0, new Random(1));
        m.join(a, "에이", 1, 0); m.join(b, "비", 1, 0);
        m.attach(a, "sa", 0); m.attach(b, "sb", 0);
        m.ready(a, true); m.ready(b, true); m.start(a, 0);
        m.tick(m.startAt);
        return m;
    }

    @Test
    void 상자를_지나면_아이템_한_바퀴에_한_번() {
        KartRoomMatch m = racing("ITEM");
        KartRoomMatchTest h = new KartRoomMatchTest();
        // 첫 상자(20%) 바로 앞까지 → 지나면 아이템
        int[] seq = {0};
        h.drive(m, a, 0.25, 12, m.startAt, seq, 0);
        KartRoomMatch.Racer r = m.players.get(a);
        assertThat(r.item).isIn((Object[]) KartRoomMatch.ITEMS);
        assertThat(m.events).anyMatch(e -> "got".equals(e.get("type")) && a.equals(e.get("who")));
        // 들고 있는 동안은 더 안 받음
        long got = m.events.stream().filter(e -> "got".equals(e.get("type"))).count();
        assertThat(got).isEqualTo(1);
        // 내 화면엔 내 아이템, 남의 화면엔 "?"
        @SuppressWarnings("unchecked") List<Map<String, Object>> mine = (List<Map<String, Object>>) m.view(a, m.startAt).get("players");
        @SuppressWarnings("unchecked") List<Map<String, Object>> theirs = (List<Map<String, Object>>) m.view(b, m.startAt).get("players");
        assertThat(mine.get(0).get("item")).isEqualTo(r.item);
        assertThat(theirs.get(0).get("item")).isEqualTo("?");
        assertThat(m.view(a, 0)).containsKey("boxes");
    }

    @Test
    void 부스터_방패_미사일은_서버_이벤트() {
        KartRoomMatch m = racing("ITEM");
        KartRoomMatch.Racer ra = m.players.get(a), rb = m.players.get(b);
        ra.rank = 2; rb.rank = 1;
        ra.item = "MISSILE";
        m.useItem(a, m.startAt + 100);
        assertThat(m.events.get(m.events.size() - 1)).containsEntry("type", "hit").containsEntry("target", b);
        rb.item = "SHIELD";
        m.useItem(b, m.startAt + 200);
        assertThat(rb.shieldUntil).isGreaterThan(m.startAt + 200);
        ra.item = "MISSILE";
        m.useItem(a, m.startAt + 300);
        assertThat(m.events.get(m.events.size() - 1)).containsEntry("type", "blocked");
        assertThat(rb.shieldUntil).isZero(); // 방패는 한 번 막고 사라짐
        rb.item = "MISSILE"; // 1위가 쏘면 앞에 아무도 없음
        m.useItem(b, m.startAt + 400);
        assertThat(m.events.get(m.events.size() - 1)).containsEntry("type", "miss");
        ra.item = "BOOST";
        m.useItem(a, m.startAt + 500);
        assertThat(m.events.get(m.events.size() - 1)).containsEntry("type", "boost").containsEntry("who", a);
        assertThatThrownBy(() -> m.useItem(a, m.startAt + 600)).hasMessageContaining("아이템이 없어요");
        // 이벤트 id 는 늘어나는 순서
        for (int i = 1; i < m.events.size(); i++) assertThat((int) m.events.get(i).get("id")).isGreaterThan((int) m.events.get(i - 1).get("id"));
    }

    @Test
    void 기록전_방에는_아이템이_없다() {
        KartRoomMatch m = racing("RANKED");
        int[] seq = {0};
        new KartRoomMatchTest().drive(m, a, 0.5, 12, m.startAt, seq, 0);
        assertThat(m.players.get(a).item).isNull();
        assertThat(m.events).isEmpty();
        assertThat(m.view(a, 0)).doesNotContainKey("events");
        m.players.get(a).item = "BOOST";
        assertThatThrownBy(() -> m.useItem(a, m.startAt + 10)).hasMessageContaining("아이템전이 아니에요");
    }
}
