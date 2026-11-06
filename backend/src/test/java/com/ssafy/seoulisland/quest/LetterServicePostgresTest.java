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
 * 새 퀘스트: 주민 편지 (폰 메일 NPC_LETTER) — 처음엔 3통 한꺼번에 · 편지가 온 뒤의 증거로 완료 · 끝내면 편지마다 정한 범위의 냥을 한 번 ·
 * 끝낸 뒤 일정 시간이 지나야 다음 편지 · 이미 해 둔 일(면허)의 편지는 안 보냄 · 같은 편지 두 번 안 감.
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

    /** 보낸 · 끝낸 시각을 한 시간 앞으로 당겨 '끝낸 뒤 기다리는 시간'이 지난 것으로 만든다 */
    private void ageLetters() {
        jdbc.update("UPDATE npc_letters SET sent_at=sent_at - interval '1 hour', done_at=done_at - interval '1 hour' WHERE player_id=?", playerId);
    }

    /** 편지가 한 시간 전에 온 것으로 직접 만든다 (증거만 따로 시험할 때) */
    private void sentAnHourAgo(String code) {
        jdbc.update("INSERT INTO npc_letters(player_id,code,sent_at) VALUES (?,?,now() - interval '1 hour')", playerId, code);
    }

    private boolean done(String code) {
        return list(letters.list(playerId)).stream().filter(m -> code.equals(m.get("code"))).map(m -> (Boolean) m.get("done")).findFirst().orElseThrow();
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
    void finishingALetterPaysItsRangeOnceEvenWithoutReadingIt() {
        letters.next(playerId);
        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?,'PASSED',now())", UUID.randomUUID(), playerId);

        var done = letters.list(playerId);
        assertThat(list(done)).filteredOn(m -> "LICENSE".equals(m.get("code"))).extracting(m -> m.get("done")).containsExactly(true);
        long paid = coins();
        assertThat(paid).as("면허 편지 보상 범위").isBetween(200L, 350L);
        assertThat(done.get("coinBalance")).isEqualTo(paid);
        assertThat(list(done)).filteredOn(m -> "LICENSE".equals(m.get("code"))).extracting(m -> m.get("reward")).containsExactly((int) paid);

        letters.list(playerId);
        assertThat(coins()).as("두 번 안 줌").isEqualTo(paid);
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
        ageLetters(); // 끝낸 뒤 기다리는 시간이 지났다고 치고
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
        assertThat(coins()).as("야경 편지 보상 범위").isBetween(30L, 60L);
        assertThat(seen.get("coinBalance")).isEqualTo(coins());
        assertThat(letters.nightViewSeen(playerId, sevenPm).get("reason")).as("두 번 안 줌").isEqualTo("NOT_OPEN");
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

        assertThat(letters.next(playerId).get("sent")).as("끝낸 게 없어도 열린 편지가 있으면 한참(20분) 막혀야 하나 더").isEqualTo(List.of());
        ageLetters();
        var second = letters.next(playerId);
        assertThat(second.get("sent")).as("그다음은 하나씩").isEqualTo(List.of("GOLDEN_STRAWBERRY"));
        assertThat(second.get("remaining")).isEqualTo(LetterCatalog.LETTERS.size() - 4);
        assertThat(letters.next(playerId).get("sent")).as("열린 편지 3통이면 그만").isEqualTo(List.of());
        assertThat(mails()).isEqualTo(3);
    }

    @Test
    void whileLettersAreStillOpenFinishingOneDoesNotBringANewOneSoon() {
        letters.next(playerId);
        jdbc.update("INSERT INTO driving_license_tests(id,player_id,status,finished_at) VALUES (?,?,'PASSED',now())", UUID.randomUUID(), playerId);
        var done = letters.list(playerId); // 면허 끝 → 열린 편지 2통 (자리는 있음)
        assertThat(done.get("open")).isEqualTo(2);
        assertThat((Long) done.get("nextInSeconds")).as("열린 편지가 남아 있으면 쉬는 시간보다 훨씬 김 (막혔을 때만)")
                .isGreaterThan((long) LetterService.REST_SECONDS).isLessThanOrEqualTo((long) LetterService.STUCK_SECONDS);

        var tooSoon = letters.next(playerId);
        assertThat(tooSoon.get("sent")).as("열린 편지가 있으면 다음 편지를 안 줌").isEqualTo(List.of());
        assertThat(mails()).isEqualTo(3);

        ageLetters(); // 한 시간 동안 아무것도 못 끝냄 → 막힘
        assertThat(letters.list(playerId).get("nextInSeconds")).as("시간이 지나면 바로 받을 수 있음").isEqualTo(0L);
        assertThat((List<?>) letters.next(playerId).get("sent")).as("시간이 지나면 다음 편지 하나").hasSize(1);
        assertThat(mails()).isEqualTo(4);
    }

    @Test
    void afterEveryOpenLetterIsDoneTheNextOneWaitsForTheRestTime() {
        letters.next(playerId); // starter 3통
        jdbc.update("UPDATE npc_letters SET done_at=now(), reward_coins=50 WHERE player_id=?", playerId); // 셋 다 끝냄
        var rest = letters.list(playerId);
        assertThat(rest.get("open")).isEqualTo(0);
        assertThat((Long) rest.get("nextInSeconds")).as("다 끝내자마자는 안 오고 쉬는 시간(5분) 뒤")
                .isGreaterThan((long) LetterService.REST_SECONDS - 5).isLessThanOrEqualTo((long) LetterService.REST_SECONDS);
        assertThat(letters.next(playerId).get("sent")).as("쉬는 동안엔 편지 없음").isEqualTo(List.of());

        jdbc.update("UPDATE npc_letters SET sent_at=sent_at - interval '6 minutes', done_at=done_at - interval '6 minutes' WHERE player_id=?", playerId);
        assertThat(letters.list(playerId).get("nextInSeconds")).as("쉬는 시간이 지나면 바로").isEqualTo(0L);
        assertThat((List<?>) letters.next(playerId).get("sent")).as("한 통만").hasSize(1);
        assertThat(letters.list(playerId).get("open")).isEqualTo(1);
    }

    @Test
    void everyLetterPayYouInsideItsOwnRange() {
        for (LetterCatalog.Letter l : LetterCatalog.LETTERS) {
            for (int i = 0; i < 30; i++) assertThat(l.rollReward(java.util.concurrent.ThreadLocalRandom.current())).isBetween(l.rewardMin(), l.rewardMax());
        }
    }

    @Test
    void theSubwayLetterFinishesOnlyForARealRideWhileOpen() {
        assertThat(letters.subwayRidden(playerId, "cityhall", "gangnam").get("ridden")).as("편지가 아직 안 옴").isEqualTo(false);
        sentAnHourAgo("SUBWAY_RIDE");
        assertThat(letters.subwayRidden(playerId, "cityhall", "cityhall").get("ridden")).as("같은 역").isEqualTo(false);
        assertThat(letters.subwayRidden(playerId, "cityhall", "nowhere").get("ridden")).as("없는 역").isEqualTo(false);
        var ride = letters.subwayRidden(playerId, "cityhall", "gangnam");
        assertThat(ride.get("ridden")).isEqualTo(true);
        assertThat(coins()).as("순환열차 편지 보상 범위").isBetween(40L, 80L);
        assertThat(letters.subwayRidden(playerId, "cityhall", "gangnam").get("ridden")).as("두 번 안 줌").isEqualTo(false);
    }

    @Test
    void evidenceLettersFinishOnlyWithWhatHappenedAfterTheLetter() {
        sentAnHourAgo("TOMATO_TEN");
        for (int i = 0; i < 9; i++) { UUID op = operation(); inventory.grant(playerId, LetterService.TOMATO_ITEM, 1, "FARM_HARVEST", op, op); }
        assertThat(done("TOMATO_TEN")).as("9개").isFalse();
        UUID tenth = operation();
        inventory.grant(playerId, LetterService.TOMATO_ITEM, 1, "FARM_HARVEST", tenth, tenth);
        assertThat(done("TOMATO_TEN")).as("10개").isTrue();

        sentAnHourAgo("HOMERUN_DERBY");
        assertThat(done("HOMERUN_DERBY")).isFalse();
        jdbc.update("INSERT INTO minigame_runs(id,player_id,game_id,seed,started_at,status,submitted_at,score) VALUES (?,?,'homerun',1,now(),'ACCEPTED',now(),10)", UUID.randomUUID(), playerId);
        assertThat(done("HOMERUN_DERBY")).isTrue();

        sentAnHourAgo("TALK_RESIDENT");
        assertThat(done("TALK_RESIDENT")).isFalse();
        jdbc.update("INSERT INTO npc_bonds(player_id,npc_code) VALUES (?,'mongsil')", playerId);
        assertThat(done("TALK_RESIDENT")).isTrue();

        sentAnHourAgo("RED_GROUPER");
        assertThat(done("RED_GROUPER")).isFalse();
        jdbc.update("INSERT INTO sea_fish_catches(player_id,species_code,length_cm,status,caught_at) VALUES (?, 'RED_SPOTTED_GROUPER', 30, 'OWNED', now())", playerId);
        assertThat(done("RED_GROUPER")).isTrue();

        sentAnHourAgo("NEW_FISH");
        assertThat(done("NEW_FISH")).isFalse();
        jdbc.update("INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,best_cm,last_caught_at) SELECT ?, code, now(), gen_random_uuid(), 30, now() FROM fish_species LIMIT 1", playerId);
        assertThat(done("NEW_FISH")).isTrue();
    }

    @Test
    void theBankVisitLetterWaitsForThreeThousandCoins() {
        for (LetterCatalog.Letter l : LetterCatalog.LETTERS) {
            if (!"BANK_VISIT".equals(l.code())) {
                jdbc.update("INSERT INTO npc_letters(player_id,code,sent_at,done_at,reward_coins) VALUES (?,?,now() - interval '1 hour',now() - interval '1 hour',0)", playerId, l.code());
            }
        }
        assertThat(letters.next(playerId).get("sent")).as("돈이 모자라면 안 옴").isEqualTo(List.of());
        jdbc.update("UPDATE players SET coin_balance=? WHERE id=?", LetterCatalog.BANK_BALANCE, playerId);
        assertThat(letters.next(playerId).get("sent")).isEqualTo(List.of("BANK_VISIT"));
    }
}
