package com.ssafy.seoulisland.mvp;

import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;

class DailyQuestRotationTest {
    final List<String> pool=java.util.stream.IntStream.range(0,12).mapToObj(i->"DAILY_"+i).toList();
    @Test void stable_three_quests_regardless_of_input_order_and_reload() {
        Instant now=Instant.parse("2026-10-20T21:00:00Z");
        List<String> reversed=new ArrayList<>(pool);Collections.reverse(reversed);
        var selected=DailyQuestRotation.select(pool,now);
        assertThat(selected).hasSize(3).containsAll(DailyQuestRotation.select(reversed,now));
        assertThat(DailyQuestRotation.select(pool,now.plusSeconds(10))).isEqualTo(selected);
    }
    @Test void changes_at_five_am_and_never_repeats_the_previous_day_set() {
        Instant boundary=Instant.parse("2026-10-21T20:00:00Z");
        assertThat(DailyQuestRotation.select(pool,boundary.minusSeconds(1)))
            .isNotEqualTo(DailyQuestRotation.select(pool,boundary));
        for(int day=0;day<60;day++) assertThat(DailyQuestRotation.select(pool,boundary.plusSeconds(day*86400L)))
            .isNotEqualTo(DailyQuestRotation.select(pool,boundary.plusSeconds((day+1)*86400L)));
    }
    @Test void all_candidates_get_offered_and_small_pools_are_safe() {
        Set<String> seen=new HashSet<>();Instant now=Instant.parse("2026-10-20T21:00:00Z");
        for(int day=0;day<12;day++) seen.addAll(DailyQuestRotation.select(pool,now.plusSeconds(day*86400L)));
        assertThat(seen).containsExactlyInAnyOrderElementsOf(pool);
        assertThat(DailyQuestRotation.select(List.of(),now)).isEmpty();
        assertThat(DailyQuestRotation.select(List.of("ONE","ONE"),now)).containsExactly("ONE");
    }
}
