package com.ssafy.seoulisland.racing.league;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 사람 없을 때 에이전트끼리 가상 경주: 고르기 · 절반 경험치 · 쉬는 시간(돌아가며) · 사람이 달리면 건너뜀. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class RacingVirtualRacesTest {
    @Autowired JdbcClient db;
    @Autowired RacingVirtualRaces virtual;
    @Autowired RacingAgentDrivers drivers;

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;

    AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    /** 에이전트 계정 (카드가 있는 회원) */
    UUID agent() {
        AdminFixtures.Who w = fx().member();
        db.sql("INSERT INTO agent_cards(login_id, nickname, card) VALUES (?, ?, CAST('{}' AS jsonb))").params(w.loginId(), "v" + w.loginId().substring(1, 8)).update();
        return w.playerId();
    }

    @Test
    void 사람이_없으면_에이전트끼리_달리고_절반_경험치_뒤_쉰다() {
        for (int i = 0; i < 4; i++) agent();
        // 하루 뒤 시각: 다른 테스트가 남긴 판은 사람이 달리는 중으로 보지 않음
        Instant later = Instant.now().plus(Duration.ofDays(1));
        RacingVirtualRaces.Run run = virtual.runOnce(later);
        assertThat(run.ran()).as(run.reason()).isTrue();
        assertThat(run.agents()).isBetween(RacingVirtualRaces.MIN_FIELD, 6);
        record Row(UUID player, int place, int field, boolean simulated, int xp) {}
        List<Row> rows = db.sql("SELECT player_id, place, field, simulated, xp_points FROM racing_agent_results WHERE race_id=? ORDER BY place")
                .param(run.raceId()).query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getInt(2), rs.getInt(3), rs.getBoolean(4), rs.getInt(5))).list();
        assertThat(rows).hasSize(run.agents());
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            assertThat(r.place()).isEqualTo(i + 1);
            assertThat(r.field()).isEqualTo(run.agents());
            assertThat(r.simulated()).isTrue();
            assertThat(r.xp()).isLessThanOrEqualTo(RacingXpService.points(r.place(), true) / 2);
        }
        // 기록 시간은 빠른 순
        List<java.math.BigDecimal> times = db.sql("SELECT finish_time FROM racing_agent_results WHERE race_id=? ORDER BY place").param(run.raceId())
                .query(java.math.BigDecimal.class).list();
        for (int i = 1; i < times.size(); i++) assertThat(times.get(i)).isGreaterThanOrEqualTo(times.get(i - 1));
        // 달린 에이전트는 쉬는 시간 (지금 쉬는 목록에 없음)
        List<UUID> ran = rows.stream().map(Row::player).toList();
        assertThat(drivers.idle(Instant.now(), 10_000)).extracting(Map.Entry::getKey).doesNotContainAnyElementsOf(ran);
        assertThat(db.sql("SELECT count(*) FROM racing_agent_turns WHERE player_id IN (:ids) AND cooldown_until > now() + interval '20 minutes'")
                .param("ids", ran).query(Integer.class).single()).isEqualTo(ran.size());
    }

    @Test
    void 사람이_달리는_중이면_건너뛴다() {
        UUID human = fx().member().playerId();
        Instant later = Instant.now().plus(Duration.ofDays(2));
        UUID race = UUID.randomUUID();
        db.sql("INSERT INTO f1_races(id, host_player_id, track_id, created_at, laps) VALUES (?, ?, 'monza', ?, 3)")
                .params(race, human, later.minusSeconds(60).atOffset(java.time.ZoneOffset.UTC)).update();
        for (int i = 0; i < 3; i++) agent();
        RacingVirtualRaces.Run run = virtual.runOnce(later);
        assertThat(run.ran()).isFalse();
        assertThat(run.reason()).isEqualTo("humans");
        // 사람 판이 끝나면 다시 달린다
        db.sql("UPDATE f1_races SET ended_at=created_at + interval '30 seconds' WHERE id=?").param(race).update();
        assertThat(virtual.runOnce(later).ran()).isTrue();
    }
}
