package com.ssafy.seoulisland.admin.dash;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** 하루 숫자 배치 (daily_metrics) · 지난 날 채우기 · 대시보드 API (F-6). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class DailyMetricsApiTest {

    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    DailyMetricsService metrics;

    private AdminFixtures fx() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private static Timestamp at(LocalDate day, int hour, int minute) {
        return Timestamp.from(LocalDateTime.of(day, java.time.LocalTime.of(0, 0)).plusHours(hour).plusMinutes(minute)
                .atZone(SEOUL).toInstant());
    }

    private UUID session(UUID player, UUID guest, Timestamp from, Timestamp to) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO play_sessions (id, instance_id, player_id, guest_key, started_at, last_seen_at, ended_at, end_reason)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'CLOSE')
                """, id, UUID.randomUUID(), player, guest, from, to, to);
        return id;
    }

    /** 다른 테스트가 쓰지 않는 지난 날 (오늘 기준 20~60일 전 중 아무것도 없는 날) */
    private LocalDate emptyDay() {
        LocalDate today = metrics.today();
        for (int back = 20; back < 60; back++) {
            LocalDate d = today.minusDays(back);
            long used = jdbc.queryForObject("SELECT count(*) FROM play_sessions WHERE started_at < ? AND COALESCE(ended_at, now()) > ?",
                    Long.class, at(d.plusDays(2), 0, 0), at(d.minusDays(1), 0, 0));
            long signups = jdbc.queryForObject("SELECT count(*) FROM players WHERE created_at >= ? AND created_at < ?",
                    Long.class, at(d.minusDays(1), 0, 0), at(d.plusDays(2), 0, 0));
            if (used == 0 && signups == 0) {
                return d;
            }
        }
        throw new AssertionError("빈 날을 찾지 못했어요");
    }

    @Test
    @DisplayName("하루 집계: DAU 회원 · 손님 · 3초 미만 빼기 · 자정 넘는 세션 자르기 · 장소 · 미니게임 · 최대 동접 · D1 리텐션 · 다시 돌려도 같음")
    @SuppressWarnings("unchecked")
    void 하루_집계() {
        LocalDate day = emptyDay();
        Who a = fx().member();
        Who b = fx().member();
        // a · b 는 그날 가입한 것으로
        jdbc.update("UPDATE players SET created_at = ? WHERE id IN (?, ?)", at(day, 9, 0), a.playerId(), b.playerId());
        // a: 10:00~10:30 (30분) · b: 23:50~다음날 00:20 (그날 몫 10분) · 손님 하나 20분 · a 의 2초짜리 새로고침은 뺌
        UUID sa = session(a.playerId(), null, at(day, 10, 0), at(day, 10, 30));
        session(b.playerId(), null, at(day, 23, 50), at(day.plusDays(1), 0, 20));
        session(null, UUID.randomUUID(), at(day, 12, 0), at(day, 12, 20));
        session(a.playerId(), null, at(day, 13, 0), Timestamp.from(at(day, 13, 0).toInstant().plusSeconds(2)));
        // 다음 날 a 만 다시 옴 → D1 = 1/2
        session(a.playerId(), null, at(day.plusDays(1), 15, 0), at(day.plusDays(1), 15, 5));
        jdbc.update("INSERT INTO place_visits (session_id, player_id, place_kind, place_ref, entered_at, left_at) VALUES (?, ?, 'MINI', 'fish', ?, ?)",
                sa, a.playerId(), at(day, 10, 0), at(day, 10, 20));
        jdbc.update("INSERT INTO place_visits (session_id, player_id, place_kind, place_ref, entered_at, left_at) VALUES (?, ?, 'WORLD', NULL, ?, ?)",
                sa, a.playerId(), at(day, 10, 20), at(day, 10, 30));
        jdbc.update("""
                INSERT INTO minigame_runs (id, player_id, game_id, seed, started_at, status, submitted_at, score, awarded_coins)
                VALUES (?, ?, 'fish', 1, ?, 'ACCEPTED', ?, 120, 120)
                """, UUID.randomUUID(), a.playerId(), at(day, 10, 1), at(day, 10, 3));
        jdbc.update("INSERT INTO presence_snapshots (at, online, members, guests) VALUES (?, 3, 2, 1) ON CONFLICT (at) DO NOTHING", at(day, 12, 10));

        Map<String, Object> m = metrics.rebuild(day);
        assertThat(m.get("dauMembers")).isEqualTo(2);
        assertThat(m.get("dauGuests")).isEqualTo(1);
        assertThat(m.get("sessions")).isEqualTo(3);
        assertThat(m.get("newSignups")).isEqualTo(2);
        assertThat(m.get("avgSessionSec")).isEqualTo((30 + 10 + 20) * 60 / 3);
        assertThat(m.get("medianSessionSec")).isEqualTo(20 * 60);
        assertThat(m.get("peakCcu")).isEqualTo(3);
        Map<String, Object> places = (Map<String, Object>) m.get("byPlace");
        assertThat(((Map<String, Object>) places.get("MINI:fish")).get("minutes")).isEqualTo(20.0);
        assertThat(((Map<String, Object>) ((Map<String, Object>) m.get("byMinigame")).get("fish")).get("runs")).isEqualTo(1);
        assertThat(m.get("d1Retention")).isEqualTo(new BigDecimal("0.5000"));

        Map<String, Object> row = jdbc.queryForMap("SELECT dau_members, avg_session_sec, d1_retention FROM daily_metrics WHERE day = ?", day);
        metrics.rebuild(day);
        assertThat(jdbc.queryForMap("SELECT dau_members, avg_session_sec, d1_retention FROM daily_metrics WHERE day = ?", day)).isEqualTo(row);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM daily_metrics WHERE day = ?", Long.class, day)).isEqualTo(1);
    }

    @Test
    @DisplayName("지난 날 채우기: 표에서 빠진 날을 계산해 넣는다")
    void 채우기() {
        LocalDate day = emptyDay();
        Who a = fx().member();
        session(a.playerId(), null, at(day, 8, 0), at(day, 8, 40));
        jdbc.update("DELETE FROM daily_metrics WHERE day = ?", day);
        assertThat(metrics.backfill()).isGreaterThanOrEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT dau_members FROM daily_metrics WHERE day = ?", Integer.class, day)).isEqualTo(1);
        assertThat(metrics.backfill()).as("두 번째는 채울 게 없음").isZero();
    }

    @Test
    @DisplayName("대시보드 · 하루 숫자 API: 관리자 200 (실시간 · 오늘 · 7일 · 인기 · 서버), 일반 회원 403")
    @SuppressWarnings("unchecked")
    void 대시보드() {
        Who admin = fx().admin();
        Res res = fx().call(admin, "GET", "/api/v1/admin/dashboard", null);
        assertThat(res.status()).as(String.valueOf(res.body())).isEqualTo(200);
        assertThat(res.body()).containsKeys("live", "today", "days", "ccu24h", "popularity", "open", "server");
        assertThat((List<?>) res.body().get("days")).hasSize(7);
        assertThat(res.child("server")).containsKeys("tickLagP99Ms", "wsServerClosed", "bytesPerSec", "generationQueue", "submitRejected");
        Res daily = fx().call(admin, "GET", "/api/v1/admin/metrics/daily", null);
        assertThat(daily.status()).isEqualTo(200);
        Res rebuild = fx().call(admin, "POST", "/api/v1/admin/metrics/daily/rebuild",
                Map.of("from", metrics.today().minusDays(2).toString(), "reason", "다시 계산 테스트"));
        assertThat(rebuild.status()).as(String.valueOf(rebuild.body())).isEqualTo(200);
        assertThat(((Number) rebuild.body().get("days")).intValue()).isEqualTo(2);
        Who member = fx().member();
        assertThat(fx().call(member, "GET", "/api/v1/admin/dashboard", null).status()).isEqualTo(403);
    }
}
