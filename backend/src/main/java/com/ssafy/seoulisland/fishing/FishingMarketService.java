package com.ssafy.seoulisland.fishing;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** 어획 개체·판매·냥 원장을 서버에서 관리한다. 요청에 어종, 길이, 가격, 소유자를 받지 않는다. */
@Service
public class FishingMarketService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final DailyFishSaleCap saleCap;
    /** 공통 숙련 경험치 (없으면 건너뜀) */
    private com.ssafy.seoulisland.game.xp.GameXpService gameXp;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(com.ssafy.seoulisland.game.xp.GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    /** 콘텐츠별 수입 원장 (없으면 건너뜀). 낚시 판매는 피로도 대상이 아니고 하루 판매 한도로 묶인다 — 기록만 남겨 다른 콘텐츠 연속을 끊는다. */
    private com.ssafy.seoulisland.economy.IncomeFatigue income;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void incomeFatigue(com.ssafy.seoulisland.economy.IncomeFatigue income) {
        this.income = income;
    }

    private void recordIncome(UUID player, long amount, Instant now) {
        if (income != null)
            income.record(player, com.ssafy.seoulisland.economy.IncomeSource.FISHING, amount, amount,
                    com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS, now);
    }

    public FishingMarketService(JdbcClient db, BusinessOperations operations, Island island, DailyFishSaleCap saleCap) {
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.saleCap = saleCap;
    }

    private record Species(String code, String name, int minCm, int maxCm, long basePrice,
                           BigDecimal divisor, int weight, double difficulty, String color) {}
    private record Catch(UUID id, String code, String name, int lengthCm, long basePrice,
                         BigDecimal divisor, String color, Instant caughtAt) {}

    private UUID lockPlayer(PlayerPrincipal me) {
        return db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private List<Species> species() {
        return db.sql("SELECT code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color FROM fish_species ORDER BY code")
                .query((rs, row) -> new Species(rs.getString("code"), rs.getString("name"), rs.getInt("min_cm"),
                        rs.getInt("max_cm"), rs.getLong("base_price"), rs.getBigDecimal("cm_divisor"),
                        rs.getInt("catch_weight"), rs.getDouble("difficulty"), rs.getString("color"))).list();
    }

    @Transactional
    public BusinessOperations.Result cast(PlayerPrincipal me, String key) {
        if (!island.atFishingWorld(me.accountId()))
            throw new ApiProblem(403, "FISH_NOT_OUTDOORS", "섬 야외에서 낚시해 주세요.");
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_CAST", key, "cast:v1", 201, operation -> {
            boolean tooSoon = db.sql("SELECT EXISTS(SELECT 1 FROM sea_fish_catches WHERE player_id=? AND cast_at > now() - interval '3 seconds')")
                    .param(player).query(Boolean.class).single();
            if (tooSoon) throw new ApiProblem(429, "FISH_CAST_COOLDOWN", "낚싯대를 다시 던지기 전에 잠깐 기다려 주세요.");
            List<Species> all = species();
            int total = all.stream().mapToInt(Species::weight).sum();
            if (total <= 0) throw new IllegalStateException("설정된 바다 생선이 없습니다.");
            int roll = RANDOM.nextInt(total);
            Species selected = all.getLast();
            for (Species fish : all) { roll -= fish.weight(); if (roll < 0) { selected = fish; break; } }
            int length = RANDOM.nextInt(selected.minCm(), selected.maxCm() + 1);
            UUID id = UUID.randomUUID();
            db.sql("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm) VALUES(?,?,?,?)")
                    .params(id, player, selected.code(), length).update();
            // 낚아 올리기 전에는 어종·길이를 공개하지 않는다.
            return Map.of("castId", id, "difficulty", selected.difficulty());
        });
    }

    @Transactional
    public BusinessOperations.Result claim(PlayerPrincipal me, UUID castId, String key) {
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_CLAIM", key, "claim:v1:" + castId, 201, operation -> {
            // 일회성·최소 소요 시간 검사. 현재는 클라이언트의 릴 조작 실력까지 서버가 재현하지는 않는다.
            // 4초: 화면에서 가장 빨리 낚아도 던진 뒤 입질(1.3초~) · 릴 감기(3.5초~)가 걸린다.
            // 가장 최근에 던진 것만 낚을 수 있다 — 여러 번 던져 두고 한꺼번에 끌어올리지 못하게.
            int changed = db.sql("""
                    UPDATE sea_fish_catches c SET status='OWNED',caught_at=now()
                    WHERE c.id=? AND c.player_id=? AND c.status='CASTING'
                      AND c.cast_at <= now() - interval '4 seconds' AND c.cast_at >= now() - interval '5 minutes'
                      AND NOT EXISTS (SELECT 1 FROM sea_fish_catches n WHERE n.player_id=c.player_id AND n.cast_at > c.cast_at)
                    """).params(castId, player).update();
            if (changed != 1) throw new ApiProblem(409, "FISH_CAST_INVALID", "이번 낚시 기록을 확인할 수 없어요. 다시 던져 주세요.");
            Catch fish = owned(player, castId);
            if (gameXp != null) gameXp.grant(FishingXp.caught(castId, player, fish.lengthCm(), fish.basePrice()));
            return Map.of("id", fish.id(), "speciesCode", fish.code(), "name", fish.name(),
                    "lengthCm", fish.lengthCm(), "color", fish.color(),
                    "salePrice", FishPricing.price(fish.basePrice(), fish.lengthCm(), fish.divisor()));
        });
    }

    @Transactional(readOnly = true)
    public Map<String, Object> inventory(PlayerPrincipal me) {
        List<Map<String, Object>> items = db.sql("""
                SELECT f.id,f.species_code,s.name,f.length_cm,s.base_price,s.cm_divisor,s.color,f.caught_at
                FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.caught_at DESC,f.id DESC
                """).param(me.playerId()).query((rs, row) -> {
                    Catch fish = readCatch(rs, row);
                    return Map.<String, Object>of("id", fish.id(), "speciesCode", fish.code(), "name", fish.name(),
                            "lengthCm", fish.lengthCm(), "color", fish.color(), "caughtAt", fish.caughtAt(),
                            "salePrice", FishPricing.price(fish.basePrice(), fish.lengthCm(), fish.divisor()));
                }).list();
        Instant now = Instant.now();
        return Map.of("items", items, "dailySale", saleCap.view(saleCap.soldToday(me.playerId(), now), now));
    }

    @Transactional
    public BusinessOperations.Result sell(PlayerPrincipal me, UUID fishId, String key) {
        if (!island.atNoryangjinMarket(me.accountId()))
            throw new ApiProblem(403, "FISH_NOT_AT_MARKET", "노량진 수산시장 매입상 앞에서 판매해 주세요.");
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_SELL", key, "sell:v1:" + fishId, 200, operation -> {
            Catch fish = owned(player, fishId);
            long price = FishPricing.price(fish.basePrice(), fish.lengthCm(), fish.divisor());
            Instant now = Instant.now();
            long sold = saleCap.soldToday(player, now);
            if (saleCap.take(List.of(fish), f -> price, sold).isEmpty()) throw saleCap.limitReached(sold, now);
            int changed = db.sql("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=? WHERE id=? AND player_id=? AND status='OWNED'")
                    .params(price, fishId, player).update();
            if (changed != 1) throw new ApiProblem(409, "FISH_NOT_OWNED", "판매할 수 없는 생선이에요.");
            long before = db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
            long balance = Math.addExact(before, price);
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                    .params(balance, player).update();
            db.sql("""
                    INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                    VALUES(?,?,?,?,'FISH_SALE',?,?)
                    """).params(UUID.randomUUID(), player, price, balance, fishId, operation).update();
            recordIncome(player, price, now);
            return Map.of("fishId", fishId, "name", fish.name(), "lengthCm", fish.lengthCm(),
                    "salePrice", price, "coinBalance", balance, "dailySale", saleCap.view(sold + price, now));
        });
    }

    @Transactional
    public BusinessOperations.Result sellAll(PlayerPrincipal me, String key) {
        if (!island.atNoryangjinMarket(me.accountId()))
            throw new ApiProblem(403, "FISH_NOT_AT_MARKET", "노량진 수산시장 매입상 앞에서 판매해 주세요.");
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_SELL_ALL", key, "sell-all:v1", 200, operation -> {
            List<Catch> owned = db.sql("""
                    SELECT f.id,f.species_code,s.name,f.length_cm,s.base_price,s.cm_divisor,s.color,f.caught_at
                    FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                    WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.caught_at,f.id
                    """).param(player).query(FishingMarketService::readCatch).list();
            if (owned.isEmpty()) throw new ApiProblem(409, "FISH_EMPTY", "판매할 생선이 없어요.");
            Instant now = Instant.now();
            long sold = saleCap.soldToday(player, now);
            List<Catch> fish = saleCap.take(owned, c -> FishPricing.price(c.basePrice(), c.lengthCm(), c.divisor()), sold);
            if (fish.isEmpty()) throw saleCap.limitReached(sold, now);

            long total = 0;
            for (Catch item : fish) {
                long price = FishPricing.price(item.basePrice(), item.lengthCm(), item.divisor());
                int changed = db.sql("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=? WHERE id=? AND player_id=? AND status='OWNED'")
                        .params(price, item.id(), player).update();
                if (changed != 1) throw new ApiProblem(409, "FISH_NOT_OWNED", "판매할 수 없는 생선이 있어요. 다시 확인해 주세요.");
                total = Math.addExact(total, price);
            }
            long before = db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
            long balance = Math.addExact(before, total);
            db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                    .params(balance, player).update();
            // 원장에는 묶음 판매 1건, 각 생선에는 개별 판매가를 남긴다.
            db.sql("""
                    INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                    VALUES(?,?,?,?,'FISH_SALE',?,?)
                    """).params(UUID.randomUUID(), player, total, balance, operation, operation).update();
            recordIncome(player, total, now);
            // 한도가 차서 못 판 생선은 가방에 남는다 (keptCount). 화면은 soldIds 만 목록에서 뺀다.
            return Map.of("soldCount", fish.size(), "soldIds", fish.stream().map(Catch::id).toList(),
                    "keptCount", owned.size() - fish.size(), "totalPrice", total, "coinBalance", balance,
                    "dailySale", saleCap.view(sold + total, now));
        });
    }

    private Catch owned(UUID player, UUID id) {
        return db.sql("""
                SELECT f.id,f.species_code,s.name,f.length_cm,s.base_price,s.cm_divisor,s.color,f.caught_at
                FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                WHERE f.id=? AND f.player_id=? AND f.status='OWNED'
                """).params(id, player).query(FishingMarketService::readCatch).optional()
                .orElseThrow(() -> new ApiProblem(404, "FISH_NOT_OWNED", "보유한 생선을 찾을 수 없어요."));
    }

    private static Catch readCatch(ResultSet rs, int row) throws SQLException {
        return new Catch(rs.getObject("id", UUID.class), rs.getString("species_code"), rs.getString("name"),
                rs.getInt("length_cm"), rs.getLong("base_price"), rs.getBigDecimal("cm_divisor"),
                rs.getString("color"), rs.getObject("caught_at", OffsetDateTime.class).toInstant());
    }
}
