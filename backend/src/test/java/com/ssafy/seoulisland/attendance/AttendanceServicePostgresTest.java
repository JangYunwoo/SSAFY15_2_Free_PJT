package com.ssafy.seoulisland.attendance;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 📅 14일 연속 출석: 하루 한 번 · 연속 +1 · 건너뛰면 1일째 · 14일 뒤 처음부터 · 옷 · 머리 · 칭호 · 이미 가졌으면 냥 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class AttendanceServicePostgresTest {
    private static final LocalDate DAY1 = LocalDate.of(2026, 11, 1);

    @Autowired JdbcTemplate jdbc;
    @Autowired AttendanceService attendance;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "attend" + playerId.toString().substring(0, 6));
    }

    private long coins() {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId);
    }

    private boolean owns(String item) {
        return jdbc.queryForObject("SELECT count(*) FROM customization_stock WHERE player_id=? AND item_code=?", Integer.class, playerId, item) == 1;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> claimed(Map<String, Object> r) {
        return (Map<String, Object>) r.get("claimed");
    }

    /** from 부터 n일 동안 매일 받기 → 마지막 응답 */
    private Map<String, Object> claimDays(LocalDate from, int n) {
        Map<String, Object> r = null;
        for (int i = 0; i < n; i++) r = attendance.claim(playerId, from.plusDays(i));
        return r;
    }

    @Test
    void firstDayPaysOnceAndTheCalendarShowsTheStamp() {
        assertThat(attendance.view(playerId, DAY1)).containsEntry("day", 1).containsEntry("claimedToday", false).containsEntry("stamped", 0);
        var r = attendance.claim(playerId, DAY1);
        assertThat(claimed(r)).containsEntry("day", 1).containsEntry("coins", 100);
        assertThat(r).containsEntry("coinBalance", 100L).containsEntry("claimedToday", true).containsEntry("stamped", 1);
        assertThat(coins()).isEqualTo(100);

        var again = attendance.claim(playerId, DAY1);
        assertThat(again.get("claimed")).as("같은 날 두 번은 안 줌").isNull();
        assertThat(coins()).isEqualTo(100);
        assertThat((List<?>) attendance.view(playerId, DAY1).get("days")).hasSize(14);
    }

    @Test
    void consecutiveDaysCountUpAndAGapStartsOver() {
        claimDays(DAY1, 2);
        assertThat(attendance.view(playerId, DAY1.plusDays(2))).as("3일째 차례").containsEntry("day", 3).containsEntry("stamped", 2);
        assertThat(attendance.view(playerId, DAY1.plusDays(3))).as("하루 건너뜀 → 1일째").containsEntry("day", 1).containsEntry("stamped", 0);
        var r = attendance.claim(playerId, DAY1.plusDays(3));
        assertThat(claimed(r)).containsEntry("day", 1);
        assertThat(coins()).isEqualTo(100 + 150 + 100);
    }

    @Test
    void milestonesGiveLimitedClothesHairAndTitles() {
        var day3 = claimDays(DAY1, 3);
        assertThat(claimed(day3)).containsEntry("day", 3).containsEntry("coins", 0);
        assertThat(owns("attend_cap_mint")).isTrue();

        var day7 = claimDays(DAY1.plusDays(3), 4);
        assertThat(claimed(day7)).containsEntry("day", 7).containsEntry("title", "일주일 주민");
        assertThat(owns("attend_hoodie_mint")).isTrue();
        assertThat(jdbc.queryForObject("SELECT label FROM player_titles WHERE player_id=? AND code='attendance:7'", String.class, playerId)).isEqualTo("일주일 주민");

        var day10 = claimDays(DAY1.plusDays(7), 3);
        assertThat(claimed(day10)).containsEntry("day", 10);
        assertThat((List<?>) claimed(day10).get("items")).as("미용실 머리 하나").hasSize(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM customization_stock WHERE player_id=? AND item_code LIKE 'hair\\_%'", Integer.class, playerId)).isEqualTo(1);

        var day14 = claimDays(DAY1.plusDays(10), 4);
        assertThat(claimed(day14)).containsEntry("day", 14).containsEntry("coins", 1000).containsEntry("title", "서울섬 단골");
        assertThat(owns("attend_bag_gold")).isTrue();
        assertThat(owns("attend_shoes_mint")).isTrue();
        assertThat(coins()).as("14일 냥 합계").isEqualTo(4200);

        assertThat(claimed(attendance.claim(playerId, DAY1.plusDays(14)))).as("다음 날은 다시 1일째").containsEntry("day", 1);
    }

    @Test
    void secondRoundSwapsOwnedClothesAndTitlesForCoins() {
        claimDays(DAY1, 14);
        long before = coins();
        var day3 = claimDays(DAY1.plusDays(14), 3);
        assertThat(claimed(day3)).as("이미 가진 모자 → 냥").containsEntry("coins", AttendanceRewards.FALLBACK_COINS).containsEntry("swapped", 1);
        var day7 = claimDays(DAY1.plusDays(17), 4);
        assertThat(claimed(day7)).as("후드 · 칭호 모두 있음").containsEntry("coins", 2 * AttendanceRewards.FALLBACK_COINS).containsEntry("title", null);
        assertThat(coins() - before).isEqualTo(100 + 150 + 300 + 200 + 250 + 500 + 600);
    }
}
