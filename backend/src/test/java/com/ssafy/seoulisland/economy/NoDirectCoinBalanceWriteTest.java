package com.ssafy.seoulisland.economy;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

/**
 * 13번 9-2: {@code players.coin_balance} 를 바꾸는 SQL({@code SET coin_balance ...})은 {@link CoinLedger} 와
 * 아래 옛 경로 목록 안에서만 허용한다. 새 경로는 CoinLedger 를 쓴다.
 *
 * <p>옛 경로를 CoinLedger 로 옮기면 목록에서 지운다 (목록에 있는데 더는 쓰지 않으면 이 테스트가 실패해 목록이 줄어든다).
 * 완료 기준: 이 목록이 빈다.
 */
class NoDirectCoinBalanceWriteTest {
    private static final Path ROOT = Path.of("src/main/java/com/ssafy/seoulisland");

    /** {@code SET coin_balance} 또는 여러 칼럼 SET 안의 {@code , coin_balance =} */
    private static final Pattern WRITE = Pattern.compile("(?i)\\bset\\s+coin_balance\\b|,\\s*coin_balance\\s*=(?!=)");

    private static final String LEDGER = "economy/CoinLedger.java";

    /** 아직 CoinLedger 로 옮기지 않은 옛 경로 (13번 10장 이후 단계에서 줄인다). */
    static final Set<String> LEGACY = Set.of(
            "admin/AdminPlayerService.java",
            "admin/campaign/CampaignService.java",
            "admin/feedback/QaRewards.java",
            "casino/BlackjackService.java",
            "casino/CasinoEscrow.java",
            "casino/CasinoService.java",
            "casino/roulette/RouletteService.java",
            "coop/CoopRewards.java",
            "customization/DesignMarketService.java",
            "duckboat/DuckboatResults.java",
            "economy/UpkeepService.java",
            "farm/FarmInventory.java",
            "fishing/FishCollectionService.java",
            "kart/KartRaceService.java",
            "loan/LoanService.java",
            "lottery/LotteryService.java",
            "mail/MailService.java",
            "market/MarketService.java",
            "market/VehicleMarketService.java",
            "minigame/MinigameService.java",
            "mvp/CafeService.java",
            "mvp/CustomizationService.java",
            "mvp/QuestService.java",
            "property/PropertyDevelopment.java",
            "property/PropertyEconomyService.java",
            "property/PropertyService.java",
            "racing/multi/KartRoomService.java",
            "story/FinaleService.java",
            "story/StoryProgressionService.java",
            "survival/SurvivalResults.java");

    /** 9-3 에서 고친 경로: 다시 직접 쓰면 안 되고, 옛 경로 목록에 다시 들어가도 안 된다. */
    static final List<String> FIXED = List.of(
            "mvp/TaxiService.java",
            "identity/auth/AuthService.java",
            "property/HomeDecorService.java",
            "property/HomeSiteService.java",
            "drawnvehicle/DrawnVehicleService.java",
            // 10장 #3 (SEASON_REWARD 분리 · economy/SeasonRewards)
            "racing/events/RaceCupService.java",
            "racing/league/RacingRewardService.java",
            "game/season/GameSeasonService.java",
            "game/room/RoomDrainRewards.java",
            // 10장 #4 (하루 전체 활동 수입 소프트캡)
            "fishing/FishingMarketService.java",
            "fishing/FishingBoatService.java",
            // 10장 #9 (차 등록세 · 수리, vehicle/VehicleWear)
            "vehiclemodel/VehicleModelService.java",
            "vehicle/VehicleWear.java");

    @Test
    void coinBalanceIsWrittenOnlyByTheLedgerOrListedLegacyPaths() throws IOException {
        Set<String> writers = writers();
        Set<String> outside = new TreeSet<>(writers);
        outside.remove(LEDGER);
        outside.removeAll(LEGACY);
        assertThat(outside).as("coin_balance 직접 쓰기는 CoinLedger 로 (economy/CoinLedger.debit · credit)").isEmpty();
        assertThat(writers).as("CoinLedger 가 잔액을 바꾼다").contains(LEDGER);
    }

    @Test
    void legacyListOnlyShrinks() throws IOException {
        Set<String> writers = writers();
        Set<String> stale = new TreeSet<>(LEGACY);
        stale.removeAll(writers);
        assertThat(stale).as("더는 직접 쓰지 않는 옛 경로는 LEGACY 목록에서 지운다").isEmpty();
        assertThat(LEGACY).as("9-3 에서 고친 경로는 옛 경로 목록에 없다").doesNotContainAnyElementsOf(FIXED);
        assertThat(writers).as("9-3 에서 고친 경로는 직접 쓰지 않는다").doesNotContainAnyElementsOf(FIXED);
        for (String f : FIXED) assertThat(ROOT.resolve(f)).as("고친 경로 파일이 있다").exists();
    }

    @Test
    void patternCatchesOverwritesAndIncrementsButNotGuards() {
        assertThat(WRITE.matcher("UPDATE players SET coin_balance=?,row_version=row_version+1 WHERE id=?").find()).isTrue();
        assertThat(WRITE.matcher("update players set  coin_balance = coin_balance - ? where id = ?").find()).isTrue();
        assertThat(WRITE.matcher("UPDATE players SET nickname=?, coin_balance = ? WHERE id=?").find()).isTrue();
        assertThat(WRITE.matcher("SELECT coin_balance FROM players WHERE id=? AND coin_balance >= ?").find()).isFalse();
        assertThat(WRITE.matcher("SELECT id, coin_balance FROM players").find()).isFalse();
    }

    private static Set<String> writers() throws IOException {
        Set<String> out = new TreeSet<>();
        try (Stream<Path> files = Files.walk(ROOT)) {
            for (Path f : files.filter(p -> p.toString().endsWith(".java")).toList()) {
                String src = Files.readString(f, StandardCharsets.UTF_8);
                if (WRITE.matcher(src).find()) out.add(ROOT.relativize(f).toString().replace('\\', '/'));
            }
        }
        return out;
    }
}
