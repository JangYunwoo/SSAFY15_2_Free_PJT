package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.support.PostgresInitializer;

/** 옷장 무료 얼굴을 줄이면서 그 모양을 쓰던 사람에게 같은 모양의 성형외과 아이템을 주는 마이그레이션 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class ClinicBaseFaceMigrationTest {

    private static final String MIGRATION = "db/migration/V20261102013114__grant_clinic_items_for_paid_base_faces.sql";

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @Transactional
    void paidBaseShapesBecomeOwnedAndEquippedClinicItems() throws Exception {
        UUID player = player("""
                {"type":"human","eyes":"round","mouth":"cat","brows":"thick","cheek":"freckles","eyeItem":"none"}""", "{}");

        migrate();

        assertThat(stock(player)).containsExactlyInAnyOrder("cheek_freckles", "eyes_round", "mouth_cat");
        assertThat(text(player, "equipped->>'eyeItem'")).isEqualTo("eyes_round");
        assertThat(text(player, "equipped->>'mouthItem'")).isEqualTo("mouth_cat");
        assertThat(text(player, "equipped->>'cheekItem'")).isEqualTo("cheek_freckles");
        // 기본 모습은 무료 기본값으로 · 눈썹처럼 무료로 남은 부위는 그대로
        assertThat(text(player, "base_look->>'eyes'")).isEqualTo("dot");
        assertThat(text(player, "base_look->>'mouth'")).isEqualTo("small");
        assertThat(text(player, "base_look->>'cheek'")).isEqualTo("blush");
        assertThat(text(player, "base_look->>'brows'")).isEqualTo("thick");
    }

    @Test
    @Transactional
    void anAlreadyEquippedClinicItemStaysOnAndNoneShapesAreGrantedToo() throws Exception {
        UUID player = player("""
                {"type":"cat","eyes":"wink","mouth":"none","cheek":"none"}""", """
                {"eyeItem":"eyes_sparkle"}""");
        jdbc.update("INSERT INTO customization_stock(player_id, item_code, quantity) VALUES (?, 'eyes_sparkle', 1)", player);

        migrate();

        assertThat(stock(player)).containsExactlyInAnyOrder("eyes_sparkle", "eyes_wink", "mouth_none", "cheek_none");
        assertThat(text(player, "equipped->>'eyeItem'")).isEqualTo("eyes_sparkle");
        assertThat(text(player, "equipped->>'mouthItem'")).isEqualTo("mouth_none");
        assertThat(text(player, "equipped->>'cheekItem'")).isEqualTo("cheek_none");
        assertThat(text(player, "base_look->>'eyes'")).isEqualTo("dot");
    }

    @Test
    @Transactional
    void freeDefaultFacesAreLeftAlone() throws Exception {
        UUID player = player("""
                {"type":"human","eyes":"dot","mouth":"small","cheek":"blush"}""", "{}");

        migrate();

        assertThat(stock(player)).isEmpty();
        assertThat(text(player, "equipped::text")).isEqualTo("{}");
        assertThat(text(player, "revision::text")).isEqualTo("0");
    }

    private UUID player(String baseLook, String equipped) {
        UUID accountId = UUID.randomUUID();
        UUID playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id, role, status) VALUES (?, 'USER', 'ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id, account_id, nickname) VALUES (?, ?, ?)", playerId, accountId, "face-" + playerId.toString().substring(0, 8));
        jdbc.update("INSERT INTO player_customization(player_id, base_look, equipped) VALUES (?, CAST(? AS jsonb), CAST(? AS jsonb))",
                playerId, baseLook, equipped);
        return playerId;
    }

    private void migrate() throws Exception {
        try (var input = new ClassPathResource(MIGRATION).getInputStream()) {
            jdbc.execute(new String(input.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    private List<String> stock(UUID player) {
        return jdbc.queryForList("SELECT item_code FROM customization_stock WHERE player_id=? AND quantity=1", String.class, player);
    }

    private String text(UUID player, String expression) {
        return jdbc.queryForObject("SELECT " + expression + " FROM player_customization WHERE player_id=?", String.class, player);
    }
}
