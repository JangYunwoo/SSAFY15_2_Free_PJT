package com.ssafy.seoulisland.booth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.ssafy.seoulisland.fishing.DailyFishSaleCap;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.story.MainStoryService;
import com.ssafy.seoulisland.story.StoryProgressionService;
import com.ssafy.seoulisland.support.FakeIslandPositions;
import com.ssafy.seoulisland.story.MainStoryDtos;
import com.ssafy.seoulisland.support.PostgresInitializer;

/** 농부의마켓 부스: 부스마다 사들이는 품목만 · 서버 가격 · 광장 안에서만 · 같은 요청은 한 번만 */
@SpringBootTest(properties = "app.story.act1-net-income=1500")
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
@org.springframework.context.annotation.Import(FakeIslandPositions.Config.class)
class MarketBoothServiceTest {
    @Autowired MarketBoothService booths;
    @Autowired DailyFishSaleCap fishCap;
    @Autowired JdbcTemplate db;
    @Autowired MainStoryService story;
    @Autowired StoryProgressionService progression;
    @Autowired FakeIslandPositions positions;
    @MockitoBean Island island;

    private PlayerPrincipal player(long coins) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,?)",
                player, account, "b" + player.toString().substring(0, 8), coins);
        PlayerPrincipal me = new PlayerPrincipal(account, player, "장꾼");
        when(island.atGyeongdongMarket(account)).thenReturn(true);
        return me;
    }

    private void give(PlayerPrincipal me, String code, String name, int quantity) {
        db.update("INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES (?,?,'RESOURCE',0,TRUE,FALSE) ON CONFLICT(code) DO NOTHING", code, name);
        UUID def = db.queryForObject("SELECT id FROM item_definitions WHERE code=?", UUID.class, code);
        db.update("INSERT INTO inventory_stacks(player_id,item_definition_id,quantity) VALUES (?,?,?)", me.playerId(), def, quantity);
    }

    private int held(PlayerPrincipal me, String code) {
        List<Integer> n = db.queryForList("SELECT s.quantity FROM inventory_stacks s JOIN item_definitions d ON d.id=s.item_definition_id WHERE s.player_id=? AND d.code=?",
                Integer.class, me.playerId(), code);
        return n.isEmpty() ? 0 : n.get(0);
    }

    private long coins(PlayerPrincipal me) { return db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId()); }

    private UUID fish(PlayerPrincipal me, String species, int length) {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,status,caught_at) VALUES (?,?,?,?,'OWNED',now())", id, me.playerId(), species, length);
        return id;
    }

    private static MarketBoothService.SellRequest crops(String code, int n) {
        return new MarketBoothService.SellRequest(List.of(new MarketBoothService.CropLine(code, n)), List.of(), false);
    }

    private PlayerPrincipal farmingPlayer(int chapter) {
        PlayerPrincipal me = player(0);
        story.enrollNewAccount(me.playerId());
        db.update("UPDATE main_story_progress SET current_chapter=?,max_reached_chapter=?,current_step='FARM_HARVEST' WHERE player_id=?", chapter, chapter, me.playerId());
        if (chapter == 2) {
            income(me, "QUEST_REWARD", 750);
            income(me, "GAME_REWARD", 750);
        }
        return me;
    }

    private void income(PlayerPrincipal me, String reason, long amount) {
        long balance = db.queryForObject("UPDATE players SET coin_balance=coin_balance+? WHERE id=? RETURNING coin_balance",
                Long.class, amount, me.playerId());
        db.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id) VALUES (?,?,?,?,?,?)",
                UUID.randomUUID(), me.playerId(), amount, balance, reason, UUID.randomUUID());
    }

    private void harvest(PlayerPrincipal me, String code) {
        UUID operation = UUID.randomUUID();
        db.update("""
                INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status)
                VALUES (?,?,'FARM_HARVEST',?,repeat('0',64),'COMMITTED')
                """, operation, me.playerId(), operation.toString());
        db.update("""
                INSERT INTO item_transactions(player_id,item_definition_id,quantity_delta,reason_type,reason_id,business_operation_id)
                SELECT ?,id,1,'FARM_HARVEST',?,? FROM item_definitions WHERE code=?
                """, me.playerId(), operation, operation, code);
    }

    @ParameterizedTest
    // 첫 수확 · 판매는 2장 (3장에 남았던 옛 진행자는 V20261102151248 로 2장에 · S15P31B206-379)
    @CsvSource({"2,false", "2,true"})
    void selling_harvested_lettuce_at_the_market_unlocks_the_walking_race(int chapter, boolean all) {
        PlayerPrincipal me = farmingPlayer(chapter);
        give(me, "CROP_LETTUCE", "상추", 1);
        harvest(me, "CROP_LETTUCE");
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("SELL_AT_BOOTH");

        var request = all ? new MarketBoothService.SellRequest(null, null, true) : crops("CROP_LETTUCE", 1);
        var sold = booths.sell(me, "vegetable", request, "story-lettuce");
        assertThat(sold.body().path("total").asLong()).isEqualTo(45);

        var next = story.get(me.playerId());
        assertThat(next.currentChapter()).isEqualTo(3);
        assertThat(next.currentStep()).isEqualTo("WALKING_CHALLENGE");
        assertThat(next.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("FARM_HARVEST", "SELL_AT_BOOTH");
        assertThat(held(me, "CROP_LETTUCE")).isZero();
        long expectedBalance = chapter == 2 ? 1645 : 45;
        assertThat(coins(me)).isEqualTo(expectedBalance);

        booths.sell(me, "vegetable", request, "story-lettuce");
        story.get(me.playerId());
        assertThat(coins(me)).isEqualTo(expectedBalance);
        assertThat(db.queryForObject("SELECT count(*) FROM main_story_reward_claims WHERE player_id=? AND reward_code='ACT1_C_EXPERIENCE'",
                Integer.class, me.playerId())).isEqualTo(chapter == 2 ? 1 : 0);

        // 1101 #11: 서울 7개 스팟 시계방향 → 자동차 매장 길음점 (StoryProgressionService.WALKING_CHALLENGE 와 같은 자리)
        for (double[] checkpoint : new double[][] {{101, -50}, {94.5, 25}, {74, 25}, {22.5, 29}, {-44.5, 18}, {-47, -32}, {1, -48}, {57.6, -86.3}}) {
            positions.put(me.playerId(), checkpoint[0], checkpoint[1]);
            progression.advanceWalkingChallenge(me.playerId());
        }
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("GET_DRIVING_LICENSE");
        assertThat(story.get(me.playerId()).completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("COMPLETE_WALKING_CHALLENGE");
    }

    @ParameterizedTest
    @ValueSource(ints = {2})
    void market_sales_require_an_earlier_harvest_of_the_same_crop(int chapter) {
        PlayerPrincipal me = farmingPlayer(chapter);
        give(me, "CROP_LETTUCE", "상추", 2);
        give(me, "CROP_TOMATO", "토마토", 1);

        booths.sell(me, "vegetable", crops("CROP_LETTUCE", 1), "before-harvest");
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("FARM_HARVEST");

        harvest(me, "CROP_LETTUCE");
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("SELL_AT_BOOTH");

        booths.sell(me, "vegetable", crops("CROP_TOMATO", 1), "different-crop");
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("SELL_AT_BOOTH");

        booths.sell(me, "vegetable", crops("CROP_LETTUCE", 1), "after-harvest");
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("WALKING_CHALLENGE");
    }

    @Test
    void crop_sale_completes_the_task_without_bypassing_the_current_main_income_goal() {
        PlayerPrincipal me = farmingPlayer(2);
        db.update("DELETE FROM coin_transactions WHERE player_id=?", me.playerId());
        db.update("UPDATE players SET coin_balance=0 WHERE id=?", me.playerId());
        give(me, "CROP_LETTUCE", "상추", 1);
        harvest(me, "CROP_LETTUCE");

        booths.sell(me, "vegetable", crops("CROP_LETTUCE", 1), "income-goal-sale");
        var waiting = story.get(me.playerId());
        assertThat(waiting.currentChapter()).isEqualTo(2);
        assertThat(waiting.currentStep()).isEqualTo("EARN_ACT1_INCOME");
        assertThat(waiting.completedSteps()).extracting(MainStoryDtos.StepCompletion::stepCode)
                .contains("SELL_AT_BOOTH");

        income(me, "QUEST_REWARD", 750);
        income(me, "GAME_REWARD", 750);
        assertThat(story.get(me.playerId()).currentStep()).isEqualTo("WALKING_CHALLENGE");
    }

    @Test
    void each_booth_buys_only_its_own_goods_at_server_prices() {
        PlayerPrincipal me = player(0);
        give(me, "CROP_STRAWBERRY", "딸기", 3);
        give(me, "CROP_LETTUCE", "상추", 2);
        UUID minnow = fish(me, "MINNOW", 6); // 15 + 6/0.2 = 45

        // 청과는 딸기만 · 채소는 상추만 · 건어물은 생선만 · 떡은 아무것도 안 삼
        assertThatThrownBy(() -> booths.sell(me, "vegetable", crops("CROP_STRAWBERRY", 1), "k1"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_BUY");
        assertThatThrownBy(() -> booths.sell(me, "fruit", crops("CROP_LETTUCE", 1), "k2"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_BUY");
        assertThatThrownBy(() -> booths.sell(me, "fruit", new MarketBoothService.SellRequest(List.of(), List.of(minnow), false), "k3"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_BUY");
        assertThatThrownBy(() -> booths.sell(me, "ricecake", new MarketBoothService.SellRequest(null, null, true), "k4"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_BUY");
        assertThat(coins(me)).isZero();

        var fruit = booths.sell(me, "fruit", crops("CROP_STRAWBERRY", 2), "fruit-1");
        assertThat(fruit.body().path("total").asLong()).isEqualTo(300); // 딸기 150 × 2 (crops.json)
        assertThat(coins(me)).isEqualTo(300);
        assertThat(held(me, "CROP_STRAWBERRY")).isEqualTo(1);
        // 같은 키로 다시 와도 한 번만
        booths.sell(me, "fruit", crops("CROP_STRAWBERRY", 2), "fruit-1");
        assertThat(coins(me)).isEqualTo(300);

        var veg = booths.sell(me, "vegetable", new MarketBoothService.SellRequest(null, null, true), "veg-all");
        assertThat(veg.body().path("total").asLong()).isEqualTo(90); // 상추 45 × 2
        assertThat(held(me, "CROP_LETTUCE")).isZero();

        var dry = booths.sell(me, "dry", new MarketBoothService.SellRequest(List.of(), List.of(minnow), false), "dry-1");
        assertThat(dry.body().path("total").asLong()).isEqualTo(45);
        assertThat(coins(me)).isEqualTo(300 + 90 + 45);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, minnow)).isEqualTo("SOLD");
        // 원장: 작물 판매 · 생선 판매로 남음
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type IN ('FARM_CROP_SELL','FISH_SALE')", Integer.class, me.playerId())).isEqualTo(3);
    }

    @Test
    void cannot_sell_what_you_do_not_have_or_someone_elses_fish_or_outside_the_market() {
        PlayerPrincipal me = player(0), other = player(0);
        give(me, "CROP_TOMATO", "토마토", 1);
        UUID theirs = fish(other, "MACKEREL", 30);
        assertThatThrownBy(() -> booths.sell(me, "vegetable", crops("CROP_TOMATO", 2), "x1"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "INSUFFICIENT_ITEM");
        assertThatThrownBy(() -> booths.sell(me, "dry", new MarketBoothService.SellRequest(List.of(), List.of(theirs), false), "x2"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "FISH_NOT_OWNED");
        assertThatThrownBy(() -> booths.sell(me, "dry", new MarketBoothService.SellRequest(null, null, true), "x3"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "NOTHING_TO_SELL");
        when(island.atGyeongdongMarket(me.accountId())).thenReturn(false);
        assertThatThrownBy(() -> booths.sell(me, "vegetable", crops("CROP_TOMATO", 1), "x4"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "NOT_AT_MARKET");
        assertThat(coins(me)).isZero();
        assertThat(held(me, "CROP_TOMATO")).isEqualTo(1);
    }

    @Test
    void flower_booth_sells_bouquets_for_coins_and_nobody_else_does() {
        PlayerPrincipal me = player(400);
        var bought = booths.buy(me, "flower", new MarketBoothService.BuyRequest("FLOWER_BOUQUET", 2), "buy-1");
        assertThat(bought.body().path("price").asLong()).isEqualTo(300);
        assertThat(coins(me)).isEqualTo(100);
        assertThat(held(me, "FLOWER_BOUQUET")).isEqualTo(2);
        assertThatThrownBy(() -> booths.buy(me, "flower", new MarketBoothService.BuyRequest("FLOWER_BOUQUET", 1), "buy-2"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "INSUFFICIENT_COIN");
        assertThatThrownBy(() -> booths.buy(me, "ricecake", new MarketBoothService.BuyRequest("FLOWER_BOUQUET", 1), "buy-3"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_SELL");
        assertThat(held(me, "FLOWER_BOUQUET")).isEqualTo(2);
        // 꽃다발은 어느 부스에서도 되팔 수 없음
        assertThatThrownBy(() -> booths.sell(me, "fruit", crops("FLOWER_BOUQUET", 1), "x"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", "BOOTH_DOES_NOT_BUY");
    }

    @Test
    void dry_booth_shares_the_daily_fish_cap_and_crops_still_sell() {
        PlayerPrincipal me = player(0);
        long cap = fishCap.cap();
        db.update("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type) VALUES (?,?,?,?,'FISH_SALE')",
                UUID.randomUUID(), me.playerId(), cap, cap);
        db.update("UPDATE players SET coin_balance=? WHERE id=?", cap, me.playerId());
        UUID minnow = fish(me, "MINNOW", 6);

        assertThat(booths.view(me, "dry")).containsKey("fishSale");
        assertThatThrownBy(() -> booths.sell(me, "dry", new MarketBoothService.SellRequest(null, null, true), "cap-dry"))
                .isInstanceOf(ApiProblem.class).hasFieldOrPropertyWithValue("code", DailyFishSaleCap.LIMIT_CODE);
        assertThat(db.queryForObject("SELECT status FROM sea_fish_catches WHERE id=?", String.class, minnow)).isEqualTo("OWNED");
        assertThat(coins(me)).isEqualTo(cap);

        // 작물은 생선 한도와 상관없이 팔린다
        give(me, "CROP_LETTUCE", "상추", 2);
        var sold = booths.sell(me, "vegetable", crops("CROP_LETTUCE", 2), "cap-veg");
        assertThat(sold.body().path("soldCount").asInt()).isEqualTo(2);
        assertThat(coins(me)).isEqualTo(cap + 90);
    }
}
