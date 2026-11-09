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

/** 📅 7일 출석: 하루 한 번 · 다음 날 다음 칸 · 쉬어도 이어서 · 7일 뒤 처음부터 · 성별 머리 · 눈 · 집업 · 칭호 · 이미 가졌으면 냥 */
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

    /** 캐릭터 만들기 (player_customization.base_look 의 type · gender) */
    private void look(String type, String gender) {
        jdbc.update("INSERT INTO player_customization(player_id,base_look) VALUES (?, jsonb_build_object('type',?::text,'gender',?::text))"
                + " ON CONFLICT (player_id) DO UPDATE SET base_look=EXCLUDED.base_look", playerId, type, gender);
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

    @SuppressWarnings("unchecked")
    private List<Object> itemIds(Map<String, Object> claimed) {
        return ((List<Map<String, Object>>) claimed.get("items")).stream().map(m -> m.get("id")).toList();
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

        var again = attendance.claim(playerId, DAY1);
        assertThat(again.get("claimed")).as("같은 날 두 번은 안 줌").isNull();
        assertThat(coins()).isEqualTo(100);
        assertThat((List<?>) attendance.view(playerId, DAY1).get("days")).hasSize(7);
    }

    @Test
    void missedDaysDoNotResetTheNextBoxContinues() {
        claimDays(DAY1, 2);
        assertThat(attendance.view(playerId, DAY1.plusDays(2))).as("3일째 차례").containsEntry("day", 3).containsEntry("stamped", 2);
        assertThat(attendance.view(playerId, DAY1.plusDays(5))).as("사흘 쉬어도 3일째 · 도장 그대로").containsEntry("day", 3).containsEntry("stamped", 2);
        assertThat(claimed(attendance.claim(playerId, DAY1.plusDays(5)))).containsEntry("day", 3).containsEntry("title", "서울섬 단골");
    }

    @Test
    void aWomanGetsTwinTailsEyesZipUpAndBothTitlesOverSevenDays() {
        look("human", "f");
        assertThat(itemIds(claimed(claimDays(DAY1, 2)))).containsExactly("hair_braid_twin");
        assertThat(claimed(claimDays(DAY1.plusDays(2), 1))).containsEntry("title", "서울섬 단골");
        claimDays(DAY1.plusDays(3), 1);
        assertThat(itemIds(claimed(claimDays(DAY1.plusDays(4), 1)))).containsExactly("eyes_cool");
        assertThat(itemIds(claimed(claimDays(DAY1.plusDays(5), 1)))).containsExactly("zipup_black_over");
        assertThat(claimed(claimDays(DAY1.plusDays(6), 1))).containsEntry("day", 7).containsEntry("title", "서울섬 원주민");
        assertThat(owns("hair_braid_twin") && owns("eyes_cool") && owns("zipup_black_over")).isTrue();
        assertThat(coins()).as("100 + 200").isEqualTo(300);
        assertThat(claimed(attendance.claim(playerId, DAY1.plusDays(7)))).as("다음 날은 다시 1일째").containsEntry("day", 1);
    }

    @Test
    @SuppressWarnings("unchecked")
    void aManGetsTheBuzzCutAndTheCalendarShowsItForHim() {
        look("human", "m");
        var day2 = ((List<Map<String, Object>>) attendance.view(playerId, DAY1).get("days")).get(1);
        assertThat(((List<Map<String, Object>>) day2.get("items")).stream().map(m -> m.get("id")).toList()).containsExactly("hair_buzz");
        claimDays(DAY1, 2);
        assertThat(owns("hair_buzz")).isTrue();
        assertThat(owns("hair_braid_twin")).isFalse();
    }

    @Test
    void animalResidentsAndOwnedThingsGetCoinsInstead() {
        look("cat", "f");
        assertThat(claimed(claimDays(DAY1, 2))).as("동물 주민은 머리 대신 냥").containsEntry("coins", AttendanceRewards.FALLBACK_COINS).containsEntry("swapped", 1);
        assertThat(owns("hair_braid_twin")).isFalse();

        jdbc.update("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES (?, 'eyes_cool', 1)", playerId);
        assertThat(claimed(claimDays(DAY1.plusDays(2), 3))).as("이미 가진 눈 → 냥").containsEntry("coins", AttendanceRewards.FALLBACK_COINS).containsEntry("swapped", 1);
    }

    @Test
    void secondRoundSwapsOwnedHairAndTitlesForCoins() {
        look("human", "m");
        claimDays(DAY1, 7);
        long before = coins();
        assertThat(claimed(claimDays(DAY1.plusDays(7), 3))).as("이미 가진 칭호 → 냥").containsEntry("coins", AttendanceRewards.FALLBACK_COINS).containsEntry("title", null);
        assertThat(coins() - before).as("1일 100 + 2일 머리(있음) 300 + 3일 칭호(있음) 300").isEqualTo(700);
    }
}
