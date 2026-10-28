package com.ssafy.seoulisland.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.ssafy.seoulisland.support.AdminFixtures;
import com.ssafy.seoulisland.support.AdminFixtures.Who;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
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

/** 아이디 · 비밀번호 로그인: 관리자는 다 깬 상태로 채워지고 일반 회원은 그대로 (AdminProgressFill). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class AdminProgressFillApiTest {

    @Value("${local.server.port}")
    int port;

    @Autowired
    JdbcTemplate jdbc;

    private AdminFixtures fixtures() {
        return new AdminFixtures(new ApiClient(port), jdbc);
    }

    private long count(String sql, UUID player) {
        return jdbc.queryForObject(sql, Long.class, player);
    }

    @Test
    @DisplayName("관리자 로그인: 메인 스토리 완료 · 레이싱 경험치 5단계 · 다이아 F1 지급 차량 · 승급 보상 (벨 없이), 다시 로그인해도 한 번만")
    void adminFilled() {
        AdminFixtures f = fixtures();
        Who admin = f.admin();
        long coins = jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, admin.playerId());
        new ApiClient(port)
                .send("POST", "/api/v1/auth/login", Map.of("loginId", admin.loginId(), "password", "testpassword1"), null);

        assertThat(jdbc.queryForObject("SELECT status || ':' || current_chapter FROM main_story_progress WHERE player_id = ?",
                String.class, admin.playerId())).isEqualTo("COMPLETED:6");
        assertThat(count("SELECT count(*) FROM main_story_completion_acknowledgements WHERE player_id = ?", admin.playerId())).isEqualTo(6);
        assertThat(count("SELECT xp FROM racing_xp WHERE player_id = ?", admin.playerId())).isGreaterThanOrEqualTo(AdminProgressFill.RACING_XP);
        assertThat(count("""
                SELECT count(*) FROM racing_reward_vehicles rv JOIN vehicle_instances vi ON vi.owned_asset_id = rv.owned_asset_id
                 WHERE rv.player_id = ? AND vi.model_code = 'racing-f1'
                """, admin.playerId())).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM racing_rewards WHERE player_id = ? AND code IN ('promo:gold','promo:platinum','promo:diamond')",
                admin.playerId())).isEqualTo(3);
        assertThat(count("SELECT count(*) FROM racing_rewards WHERE player_id = ? AND code LIKE 'promo:diamond:title:%'", admin.playerId())).isEqualTo(1);
        // 승급 보상 벨은 주지 않는다
        assertThat(jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?", Long.class, admin.playerId())).isEqualTo(coins);
        assertThat(count("SELECT count(*) FROM player_vehicle_models WHERE player_id = ? AND model_code = 'racing-f1'", admin.playerId())).isZero();
        assertThat(count("""
                SELECT count(*) FROM vehicle_models v WHERE v.status IN ('ACTIVE','HIDDEN') AND v.model_code <> 'racing-f1'
                   AND NOT EXISTS (SELECT 1 FROM player_vehicle_models o WHERE o.player_id = ? AND o.model_code = v.model_code)
                """, admin.playerId())).isZero();
    }

    @Test
    @DisplayName("일반 회원 로그인은 아무것도 채우지 않는다")
    void memberUntouched() {
        Who member = fixtures().member();
        assertThat(count("SELECT count(*) FROM racing_rewards WHERE player_id = ?", member.playerId())).isZero();
        assertThat(count("SELECT count(*) FROM racing_xp WHERE player_id = ?", member.playerId())).isZero();
        assertThat(count("SELECT count(*) FROM main_story_progress WHERE player_id = ? AND status = 'COMPLETED'", member.playerId())).isZero();
    }
}
