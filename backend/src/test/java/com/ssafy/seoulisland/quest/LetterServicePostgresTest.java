package com.ssafy.seoulisland.quest;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.mvp.QuestService;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 새 퀘스트 1차: 주민 편지 (폰 메일 NPC_LETTER) — 처음엔 3통 한꺼번에 · 편지가 온 뒤의 증거로 완료 · 끝내면 100냥 한 번 ·
 * 이미 해 둔 일(면허)의 편지는 안 보냄 · 같은 편지 두 번 안 감.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@Import(FakeIslandPositions.Config.class)
class LetterServicePostgresTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired LetterService letters;
    @Autowired FarmInventory inventory;
    @Autowired FakeIslandPositions positions;
    private UUID playerId;

    @BeforeEach
    void createPlayer() {
        UUID accountId = UUID.randomUUID();
        playerId = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", accountId);
        jdbc.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,0)",
                playerId, accountId, "letter" + playerId.toString().substring(0, 6));
    }

    private int mails() {
        return jdbc.queryForObject("SELECT count(*) FROM player_mail WHERE player_id=? AND kind='NPC_LETTER'", Integer.class, playerId);
    }

    private long coins() {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, playerId);
    }

    private UUID operation() {
        UUID op = UUID.randomUUID();
        jdbc.update("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')",
                op, playerId, "seed-" + op, "0".repeat(64));
        return op;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> result) {
        return (List<Map<String, Object>>) result.get("letters");
    }

    @Test
    void firstNextSendsTheStarterLettersAtOnce() {
        assertThat(list(letters.list(playerId))).isEmpty();

        var first = letters.next(playerId);
        assertThat(first.get("sent")).as("첫 편지는 물고기 · 야경 · 면허 (위에서부터)").isEqualTo(List.of("FISH_THREE", "NIGHT_VIEW", "LICENSE"));
        assertThat(first.get("open")).isEqualTo(3);
        assertThat(mails()).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT data->>'action' FROM player_mail WHERE player_id=? AND dedupe_key='letter:NIGHT_VIEW'",
                String.class, playerId)).isEqualTo("namsan");
        assertThat(list(first)).extracting(m -> m.get("face")).containsExactly("pado", "mayor", "examiner");

        assertThat(letters.next(playerId).get("sent")).as("열린 편지가 3통이면 더 안 보냄").isEqualTo(List.of());
        assertThat(mails()).isEqualTo(3);
    }

    @Test
    void threeFishCaughtAfterTheLetterFinishIt() {
        letters.next(playerId);
        for (int i = 0; i < 3; i++) {
            assertThat(list(letters.list(playerId))).filteredOn(m -> "FISH_THREE".equals(m.get("code"))).extracting(m -> m.get("done")).containsExactly(false);
            jdbc.update("INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,caught_at) SELECT ?, code, 30, 'OWNED', now() FROM fish_species LIMIT 1", playerId);
        }
        assertThat(list(letters.list(playerId))).filteredOn(m -> "FISH_THREE".equals(m.get("code"))).extracting(m -> m.get("done")).containsExactly(true);
    }

    @Test
    void finishingALetterPays100CoinsOnceEvenWithoutReadingIt() {
        letters.next(playerId);
        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?,'PASSED',now())", UUID.randomUUID(), playerId);

        var done = letters.list(playerId);
        assertThat(list(done)).filteredOn(m -> "LICENSE".equals(m.get("code"))).extracting(m -> m.get("done")).containsExactly(true);
        assertThat(done.get("coinBalance")).isEqualTo(100L);
        assertThat(coins()).isEqualTo(100);

        letters.list(playerId);
        assertThat(coins()).as("두 번 안 줌").isEqualTo(100);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='QUEST_REWARD'", Integer.class, playerId))
                .isOne();
    }

    @Test
    void goldenStrawberryCountsOnlyWhenHarvestedAfterTheLetter() {
        UUID before = operation();
        inventory.grant(playerId, LetterService.GOLDEN_STRAWBERRY_ITEM, 1, "FARM_HARVEST", before, before);
        jdbc.update("UPDATE item_transactions SET created_at=now() - interval '1 day' WHERE player_id=?", playerId);
        letters.next(playerId);
        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?,'PASSED',now())", UUID.randomUUID(), playerId);
        letters.list(playerId); // 면허 끝 → 열린 편지 2통
        letters.next(playerId); // 그다음 황금딸기
        assertThat(list(letters.list(playerId))).filteredOn(m -> "GOLDEN_STRAWBERRY".equals(m.get("code")))
                .extracting(m -> m.get("done")).containsExactly(false);

        UUID after = operation();
        inventory.grant(playerId, LetterService.GOLDEN_STRAWBERRY_ITEM, 1, "FARM_HARVEST", after, after);
        assertThat(list(letters.list(playerId))).filteredOn(m -> "GOLDEN_STRAWBERRY".equals(m.get("code")))
                .extracting(m -> m.get("done")).containsExactly(true);
    }

    @Test
    void nightViewNeedsNamsanEntranceBetweenSixAndNinePm() {
        Instant sevenPm = Instant.ofEpochSecond(504), noon = Instant.ofEpochSecond(210);
        assertThat(QuestService.islandHour(sevenPm)).isEqualTo(19.0);
        assertThat(QuestService.islandHour(noon)).isEqualTo(12.0);
        var spot = jdbc.queryForMap("SELECT (position->>'x')::float8 AS x, (position->>'z')::float8 AS z FROM quest_checkpoints WHERE code='BUGAK_NIGHT' AND active LIMIT 1");
        double x = ((Number) spot.get("x")).doubleValue(), z = ((Number) spot.get("z")).doubleValue();

        positions.put(playerId, x, z);
        assertThat(letters.atNamsanInEvening(playerId, sevenPm)).isTrue();
        assertThat(letters.atNamsanInEvening(playerId, noon)).as("한낮엔 안 됨").isFalse();
        positions.put(playerId, x + 40, z);
        assertThat(letters.atNamsanInEvening(playerId, sevenPm)).as("멀리 있으면 안 됨").isFalse();
        letters.next(playerId);
        assertThat(letters.list(playerId).get("open")).as("목록을 볼 때는 야경이 안 끝남 (내려올 때만)").isEqualTo(3);
        positions.put(playerId, x, z);
        var noonTry = letters.nightViewSeen(playerId, noon);
        assertThat(noonTry.get("seen")).isEqualTo(false);
        assertThat(noonTry.get("reason")).isEqualTo("NOT_EVENING");
        var seen = letters.nightViewSeen(playerId, sevenPm);
        assertThat(seen.get("seen")).isEqualTo(true);
        assertThat(seen.get("coinBalance")).isEqualTo(100L);
        assertThat(letters.nightViewSeen(playerId, sevenPm).get("reason")).as("두 번 안 줌").isEqualTo("NOT_OPEN");
        assertThat(coins()).isEqualTo(100);
        positions.clear(playerId);
        assertThat(LetterService.eveningHour(17.5)).isFalse();
        assertThat(LetterService.eveningHour(21.5)).isFalse();
    }

    @Test
    void aLicenseHeldBeforeIsSkippedAndLaterLettersComeOneByOne() {
        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?,'PASSED',now() - interval '1 day')", UUID.randomUUID(), playerId);
        var first = letters.next(playerId);
        assertThat(first.get("sent")).as("면허가 이미 있으면 그 편지는 안 감").isEqualTo(List.of("FISH_THREE", "NIGHT_VIEW"));
        assertThat(first.get("open")).isEqualTo(2);
        assertThat(coins()).as("넘긴 편지는 보상 없음").isZero();

        var second = letters.next(playerId);
        assertThat(second.get("sent")).as("그다음은 하나씩").isEqualTo(List.of("GOLDEN_STRAWBERRY"));
        assertThat(second.get("remaining")).isEqualTo(1);
        assertThat(letters.next(playerId).get("sent")).as("열린 편지 3통이면 그만").isEqualTo(List.of());
        assertThat(mails()).isEqualTo(3);
    }
}
