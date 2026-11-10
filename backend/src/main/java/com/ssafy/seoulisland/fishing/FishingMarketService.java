package com.ssafy.seoulisland.fishing;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyActiveIncomeSoftCap;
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
    private final FishingFlags flags;
    private final FishingRuleStore rules;
    private final FishingZones zones;
    private final FishingPaceGuard pace;
    private final FishingLiveBite live;
    /** 물고기 도감 (없으면 건너뜀) */
    private FishCollectionService collection;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void fishCollection(FishCollectionService collection) {
        this.collection = collection;
    }

    /** 배낚시 (없으면 배 위 낚시를 막음) */
    private FishingBoatService boats;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void fishingBoats(FishingBoatService boats) {
        this.boats = boats;
    }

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

    private void recordIncome(UUID player, long base, long paid, Instant now) {
        if (income != null)
            income.record(player, com.ssafy.seoulisland.economy.IncomeSource.FISHING, base, paid,
                    com.ssafy.seoulisland.economy.IncomeFatigue.FULL_BPS, now);
    }

    /** 옷 · 소품 목록 (낚시 100마리 선물 이름, 없으면 기본 이름) */
    private com.ssafy.seoulisland.mvp.CustomizationCatalog items;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void customizationCatalog(com.ssafy.seoulisland.mvp.CustomizationCatalog items) {
        this.items = items;
    }

    /** 🐟 낚시 이만큼 잡으면 고등어 크로스백 한 번 (상점에서는 안 팖 · reward 아이템) */
    static final int MACKEREL_BAG_CATCHES = 100;
    static final String MACKEREL_BAG = "bag_mackerel";

    /** 낚은 수(가진 것 · 판 것 · 장사에 쓴 것)가 100 이상이고 아직 가방이 없으면 옷장에 넣고 claim 응답에 giftItem */
    void catchCountGift(UUID player, Map<String, Object> out) {
        int caught = db.sql("SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status IN ('OWNED','SOLD','BUSINESS')")
                .param(player).query(Integer.class).single();
        if (caught < MACKEREL_BAG_CATCHES) return;
        boolean gifted = db.sql("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,1) ON CONFLICT DO NOTHING")
                .params(player, MACKEREL_BAG).update() > 0;
        if (!gifted) return;
        String name = items == null ? "고등어 크로스백" : items.item(MACKEREL_BAG).path("name").asString();
        out.put("giftItem", Map.of("id", MACKEREL_BAG, "name", name, "catches", MACKEREL_BAG_CATCHES));
    }

    /** 강원 아일랜드 생선 판매 카트 (없으면 노량진 매입상에서만 판매) */
    private FishCartSpot cart;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void fishCart(FishCartSpot cart) {
        this.cart = cart;
    }

    /** 생선을 사 주는 곳 앞인지: 노량진 수산시장 매입상(실내) 또는 강원 아일랜드 생선 판매 카트. 판매 규칙은 두 곳이 같다. */
    private void requireFishBuyer(PlayerPrincipal me) {
        if (island.atNoryangjinMarket(me.accountId())) return;
        if (cart != null && island.standingNear(me.accountId(), cart.x(), cart.z(), cart.sellRadius())) return;
        throw new ApiProblem(403, "FISH_NOT_AT_MARKET", "노량진 수산시장 매입상이나 카지노섬 생선 판매 카트 앞에서 판매해 주세요.");
    }

    private final CoinLedger ledger;
    private final DailyActiveIncomeSoftCap softCap;

    /**
     * 판매 대금 지급 (13번 10장 #4): 제값(price)을 하루 전체 활동 수입 소프트캡에 거쳐 원장(CoinLedger)으로 준다.
     * 생선 하루 한도는 그 앞에서 고른다. 소프트캡 뒤 0 이면 냥 원장을 남기지 않는다. @return {paid, balance}
     */
    private long[] pay(UUID player, long price, UUID reasonId, UUID operation, Instant now) {
        long paid = softCap.apply(player, price, now);
        long balance = paid > 0 ? ledger.credit(player, paid, CoinReasonType.FISH_SALE, reasonId, operation, CoinLegType.PRIMARY)
                : db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
        recordIncome(player, price, paid, now);
        return new long[] { paid, balance };
    }

    public FishingMarketService(JdbcClient db, BusinessOperations operations, Island island, DailyFishSaleCap saleCap,
            FishingFlags flags, FishingRuleStore rules, FishingZones zones, CoinLedger ledger, DailyActiveIncomeSoftCap softCap,
            FishingPaceGuard pace, FishingLiveBite live) {
        this.pace = pace;
        this.live = live;
        this.ledger = ledger;
        this.softCap = softCap;
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.saleCap = saleCap;
        this.flags = flags;
        this.rules = rules;
        this.zones = zones;
    }

    /** 던지기 요청 (모두 선택): 찌 위치 · 물 종류(han · sea) · 미끼 코드. 어종 · 길이 · 등급 · 가격은 받지 않는다. */
    public record CastRequest(Double x, Double z, String water, String bait) {
        static final CastRequest NONE = new CastRequest(null, null, null, null);
    }

    /**
     * 끌어올리기 요청 (1101 #9): "!" 뒤 누른 횟수 · "!" 부터 마지막 연타까지 걸린 시간(ms) · 던질 때 받은 1회용 challenge.
     * presses · hookMs 는 화면의 자기신고 값이다 — 서버는 등급 표로 "사람이 낼 수 있는 값인지"만 다시 검증한다 (FishingPaceGuard).
     */
    public record HookResult(Integer presses, Integer hookMs, String challenge) {
        public HookResult(Integer presses, Integer hookMs) {
            this(presses, hookMs, null);
        }

        boolean hasMash() {
            return presses != null || hookMs != null;
        }
    }

    private record Species(String code, String name, int minCm, int maxCm, long basePrice,
                           BigDecimal divisor, int weight, double difficulty, String color) {}
    private record Catch(UUID id, String code, String name, int lengthCm, long basePrice,
                         BigDecimal divisor, String color, Instant caughtAt, Long storedPrice, String grade, String sizeClass,
                         String shape) {
        /** v2 는 잡을 때 정해 둔 판매가, v1(예전 행)은 기준가 + 길이/n */
        long price() {
            return FishPricing.salePrice(storedPrice, basePrice, lengthCm, divisor);
        }
    }

    private UUID lockPlayer(PlayerPrincipal me) {
        return db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE")
                .params(me.playerId(), me.accountId()).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private List<Species> species() {
        return db.sql("SELECT code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color FROM fish_species WHERE legacy ORDER BY code")
                .query((rs, row) -> new Species(rs.getString("code"), rs.getString("name"), rs.getInt("min_cm"),
                        rs.getInt("max_cm"), rs.getLong("base_price"), rs.getBigDecimal("cm_divisor"),
                        rs.getInt("catch_weight"), rs.getDouble("difficulty"), rs.getString("color"))).list();
    }

    @Transactional
    public BusinessOperations.Result cast(PlayerPrincipal me, String key) {
        return cast(me, key, null);
    }

    @Transactional
    public BusinessOperations.Result cast(PlayerPrincipal me, String key, CastRequest request) {
        if (!island.atFishingWorld(me.accountId()))
            throw new ApiProblem(403, "FISH_NOT_OUTDOORS", "섬 야외에서 낚시해 주세요.");
        if (flags.on(FishingFlags.FISHING_V2)) return castV2(me, key, request == null ? CastRequest.NONE : request);
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_CAST", key, "cast:v1", 201, operation -> {
            boolean tooSoon = db.sql("SELECT EXISTS(SELECT 1 FROM sea_fish_catches WHERE player_id=? AND cast_at > now() - interval '3 seconds')")
                    .param(player).query(Boolean.class).single();
            if (tooSoon) throw new ApiProblem(429, "FISH_CAST_COOLDOWN", "낚싯대를 다시 던지기 전에 잠깐 기다려 주세요.");
            pace.checkCanCast(player);
            List<Species> all = species();
            int total = all.stream().mapToInt(Species::weight).sum();
            if (total <= 0) throw new IllegalStateException("설정된 바다 생선이 없습니다.");
            int roll = RANDOM.nextInt(total);
            Species selected = all.getLast();
            for (Species fish : all) { roll -= fish.weight(); if (roll < 0) { selected = fish; break; } }
            int length = RANDOM.nextInt(selected.minCm(), selected.maxCm() + 1);
            UUID id = UUID.randomUUID();
            FishingPaceGuard.Challenge challenge = pace.issueChallenge();
            db.sql("INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,challenge_hash) VALUES(?,?,?,?,?)")
                    .params(id, player, selected.code(), length, challenge.hash()).update();
            // 낚아 올리기 전에는 어종·길이를 공개하지 않는다.
            FishingRules.Hook hook = FishingRules.hook(null, selected.difficulty());
            return Map.of("castId", id, "challenge", challenge.token(), "difficulty", selected.difficulty(),
                    "hook", Map.of("presses", hook.presses(), "windowMs", hook.windowMs()));
        });
    }

    @Transactional
    public BusinessOperations.Result claim(PlayerPrincipal me, UUID castId, String key) {
        return claim(me, castId, key, null);
    }

    /**
     * hook = 필드 낚시 "!" 연타 결과 (없으면 예전 릴 감기 기준: 입질 + MIN_REEL_SECONDS).
     * 연타 결과가 있으면 등급 표(FishingRules.hook)로 불가능한 값을 거절하고, 입질 시각 + 연타 시간보다 빨리 · 너무 늦게 오면 거절한다.
     */
    @Transactional
    public BusinessOperations.Result claim(PlayerPrincipal me, UUID castId, String key, HookResult hook) {
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_CLAIM", key, "claim:v1:" + castId, 201, operation -> {
            // 일회성·최소 소요 시간 검사.
            // 가장 최근에 던진 것만 낚을 수 있다 — 여러 번 던져 두고 한꺼번에 끌어올리지 못하게.
            // 다른 플레이어의 castId 는 여기서 찾지 못한다 (player_id 로 묶음) → 아래 UPDATE 도 0줄 → FISH_CAST_INVALID
            var row = db.sql("SELECT trip_id,challenge_hash,live_bite,hooked_at IS NOT NULL,spooked_at IS NOT NULL FROM sea_fish_catches WHERE id=? AND player_id=?")
                    .params(castId, player)
                    .query((rs, i) -> new Object[] { rs.getObject(1, UUID.class), rs.getBytes(2), rs.getBoolean(3), rs.getBoolean(4), rs.getBoolean(5) })
                    .optional().orElse(null);
            UUID trip = row == null ? null : (UUID) row[0];
            if (row != null) pace.verifyChallenge((byte[]) row[1], hook == null ? null : hook.challenge());
            boolean mash = hook != null && hook.hasMash();
            // 실시간 입질: 서버가 기록한 처음 당기기가 있어야 하고, 달아난 던지기는 끌어올릴 수 없다
            boolean liveBite = row != null && (Boolean) row[2];
            if (liveBite) {
                if ((Boolean) row[4]) throw FishingLiveBite.gone();
                if (!(Boolean) row[3]) throw new ApiProblem(409, "FISH_NOT_HOOKED", "입질에 맞춰 먼저 당겨 주세요. 다시 던져 주세요.");
                if (!mash) throw new ApiProblem(400, "FISH_HOOK_INVALID", "연타 기록을 확인할 수 없어요. 다시 던져 주세요.");
            }
            double minAfterHook = 0, maxAfterHook = 300;
            if (trip != null && boats != null) boats.checkStillAboard(player, castId, island.fishingPose(me.accountId()));
            // 예전 릴 감기: v1 은 던진 뒤 4초, v2 는 서버가 정한 입질 시각(bite_at) + MIN_REEL_SECONDS
            double v1Min = 4, minAfterBite = MIN_REEL_SECONDS, maxAfterBite = 300;
            if (mash) {
                FishingRules.Hook need = db.sql("""
                        SELECT c.grade,s.difficulty FROM sea_fish_catches c JOIN fish_species s ON s.code=c.species_code
                        WHERE c.id=? AND c.player_id=?
                        """).params(castId, player)
                        .query((rs, i) -> FishingRules.hook(rs.getString("grade"), rs.getDouble("difficulty"))).optional()
                        .orElseThrow(() -> new ApiProblem(409, "FISH_CAST_INVALID", "이번 낚시 기록을 확인할 수 없어요. 다시 던져 주세요."));
                if (!need.accepts(hook.presses(), hook.hookMs()))
                    throw new ApiProblem(400, "FISH_HOOK_INVALID", "연타 기록을 확인할 수 없어요. 다시 던져 주세요.");
                minAfterBite = Math.max(0, hook.hookMs() / 1000.0 - HOOK_LATENCY_SLACK_SECONDS);
                maxAfterBite = need.windowMs() / 1000.0 + HOOK_LATE_SECONDS;
                // hookMs는 입질 → 마지막 누름이므로 첫 반응 시간까지 포함한다.
                // 입질부터는 전체 시간, 첫 누름부터는 물리적으로 필요한 최소 연타 시간만 검사한다.
                minAfterHook = Math.max(0, need.fastestMs() / 1000.0 - HOOK_LATENCY_SLACK_SECONDS);
                maxAfterHook = maxAfterBite;
                v1Min = V1_MIN_WAIT_SECONDS + minAfterBite;
            }
            int changed = db.sql("""
                    UPDATE sea_fish_catches c SET status='OWNED',caught_at=now(),hook_presses=?,hook_ms=?,
                           claim_delay_ms=CASE WHEN c.bite_at IS NULL THEN NULL
                                               ELSE LEAST(2147483647, GREATEST(0, EXTRACT(EPOCH FROM now() - c.bite_at) * 1000))::int END
                    WHERE c.id=? AND c.player_id=? AND c.status='CASTING'
                      AND ((c.bite_at IS NULL AND c.cast_at <= now() - make_interval(secs => ?))
                        OR (c.bite_at IS NOT NULL AND c.bite_at <= now() - make_interval(secs => ?)
                            AND c.bite_at >= now() - make_interval(secs => ?)))
                      AND c.cast_at >= now() - interval '5 minutes'
                      AND NOT EXISTS (SELECT 1 FROM sea_fish_catches n WHERE n.player_id=c.player_id AND n.cast_at > c.cast_at)
                      AND (NOT c.live_bite OR (c.spooked_at IS NULL AND c.hooked_at IS NOT NULL
                           AND c.hooked_at <= now() - make_interval(secs => ?) AND c.hooked_at >= now() - make_interval(secs => ?)))
                    """).params(mash ? hook.presses() : null, mash ? hook.hookMs() : null, castId, player, v1Min, minAfterBite, maxAfterBite,
                            minAfterHook, maxAfterHook)
                    .update();
            if (changed != 1) throw new ApiProblem(409, "FISH_CAST_INVALID", "이번 낚시 기록을 확인할 수 없어요. 다시 던져 주세요.");
            Catch fish = owned(player, castId);
            boolean rare = fish.grade() != null ? (fish.grade().equals("S") || fish.grade().equals("S+"))
                    : fish.basePrice() >= FishingXp.RARE_PRICE;
            if (gameXp != null) gameXp.grant(FishingXp.caught(castId, player, fish.lengthCm(), rare));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("id", fish.id());
            out.put("speciesCode", fish.code());
            out.put("name", fish.name());
            out.put("lengthCm", fish.lengthCm());
            out.put("color", fish.color());
            out.put("shape", fish.shape());
            out.put("salePrice", fish.price());
            if (fish.grade() != null) {
                out.put("grade", fish.grade());
                out.put("sizeClass", fish.sizeClass());
            }
            afterCatch(player, castId, fish, out);
            catchCountGift(player, out);
            // 이번 물고기는 그대로 주고, 속도를 다시 봐서 경고 · 쉬어가기를 정한다 (다음 던지기부터 막힘)
            Map<String, Object> paceResult = pace.afterClaim(player);
            if (paceResult != null) out.put("pace", paceResult);
            return out;
        });
    }

    @Transactional(readOnly = true)
    public Map<String, Object> inventory(PlayerPrincipal me) {
        List<Map<String, Object>> items = db.sql("""
                SELECT %s
                FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.caught_at DESC,f.id DESC
                """.formatted(CATCH_COLUMNS)).param(me.playerId()).query((rs, row) -> {
                    Catch fish = readCatch(rs, row);
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", fish.id());
                    m.put("speciesCode", fish.code());
                    m.put("name", fish.name());
                    m.put("lengthCm", fish.lengthCm());
                    m.put("color", fish.color());
                    m.put("shape", fish.shape());
                    m.put("caughtAt", fish.caughtAt());
                    m.put("salePrice", fish.price());
                    if (fish.grade() != null) {
                        m.put("grade", fish.grade());
                        m.put("sizeClass", fish.sizeClass());
                    }
                    return m;
                }).list();
        Instant now = Instant.now();
        return Map.of("items", items, "dailySale", saleCap.view(saleCap.soldToday(me.playerId(), now), now));
    }

    @Transactional
    public BusinessOperations.Result sell(PlayerPrincipal me, UUID fishId, String key) {
        requireFishBuyer(me);
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_SELL", key, "sell:v1:" + fishId, 200, operation -> {
            Catch fish = owned(player, fishId);
            long price = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, player, CoinReasonType.FISH_SALE, fish.price());
            Instant now = Instant.now();
            long sold = saleCap.soldToday(player, now);
            if (saleCap.take(List.of(fish), f -> price, sold).isEmpty()) throw saleCap.limitReached(sold, now);
            int changed = db.sql("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=? WHERE id=? AND player_id=? AND status='OWNED'")
                    .params(price, fishId, player).update();
            if (changed != 1) throw new ApiProblem(409, "FISH_NOT_OWNED", "판매할 수 없는 생선이에요.");
            long[] paid = pay(player, price, fishId, operation, now);
            return Map.of("fishId", fishId, "name", fish.name(), "lengthCm", fish.lengthCm(),
                    "salePrice", price, "paidCoins", paid[0], "coinBalance", paid[1], "dailySale", saleCap.view(sold + paid[0], now));
        });
    }

    @Transactional
    public BusinessOperations.Result sellAll(PlayerPrincipal me, String key) {
        requireFishBuyer(me);
        UUID player = lockPlayer(me);
        return operations.execute(player, "SEA_FISH_SELL_ALL", key, "sell-all:v1", 200, operation -> {
            List<Catch> owned = db.sql("""
                    SELECT %s
                    FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                    WHERE f.player_id=? AND f.status='OWNED' ORDER BY f.caught_at,f.id
                    """.formatted(CATCH_COLUMNS)).param(player).query(FishingMarketService::readCatch).list();
            if (owned.isEmpty()) throw new ApiProblem(409, "FISH_EMPTY", "판매할 생선이 없어요.");
            Instant now = Instant.now();
            long sold = saleCap.soldToday(player, now);
            int incomeBonus = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.percent(db, player);
            List<Catch> fish = saleCap.take(owned, f -> com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.amount(f.price(), incomeBonus), sold);
            if (fish.isEmpty()) throw saleCap.limitReached(sold, now);

            long total = 0;
            for (Catch item : fish) {
                long price = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.amount(item.price(), incomeBonus);
                int changed = db.sql("UPDATE sea_fish_catches SET status='SOLD',sold_at=now(),sold_price=? WHERE id=? AND player_id=? AND status='OWNED'")
                        .params(price, item.id(), player).update();
                if (changed != 1) throw new ApiProblem(409, "FISH_NOT_OWNED", "판매할 수 없는 생선이 있어요. 다시 확인해 주세요.");
                total = Math.addExact(total, price);
            }
            // 원장에는 묶음 판매 1건(소프트캡 뒤 실제 지급), 각 생선에는 개별 판매가(제값)를 남긴다.
            long[] paid = pay(player, total, operation, operation, now);
            // 한도가 차서 못 판 생선은 가방에 남는다 (keptCount). 화면은 soldIds 만 목록에서 뺀다.
            return Map.of("soldCount", fish.size(), "soldIds", fish.stream().map(Catch::id).toList(),
                    "keptCount", owned.size() - fish.size(), "totalPrice", total, "paidCoins", paid[0], "coinBalance", paid[1],
                    "dailySale", saleCap.view(sold + paid[0], now));
        });
    }

    @Transactional(readOnly = true)
    public Map<String, Object> showcase(PlayerPrincipal me, UUID id) {
        Catch fish = owned(me.playerId(), id);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", fish.id()); out.put("speciesCode", fish.code()); out.put("name", fish.name());
        out.put("lengthCm", fish.lengthCm()); out.put("color", fish.color()); out.put("shape", fish.shape());
        if (fish.grade() != null) out.put("grade", fish.grade());
        island.showFish(me.playerId(), out);
        return out;
    }

    private Catch owned(UUID player, UUID id) {
        return db.sql("""
                SELECT %s
                FROM sea_fish_catches f JOIN fish_species s ON s.code=f.species_code
                WHERE f.id=? AND f.player_id=? AND f.status='OWNED'
                """.formatted(CATCH_COLUMNS)).params(id, player).query(FishingMarketService::readCatch).optional()
                .orElseThrow(() -> new ApiProblem(404, "FISH_NOT_OWNED", "보유한 생선을 찾을 수 없어요."));
    }

    private static Catch readCatch(ResultSet rs, int row) throws SQLException {
        return new Catch(rs.getObject("id", UUID.class), rs.getString("species_code"), rs.getString("name"),
                rs.getInt("length_cm"), rs.getLong("base_price"), rs.getBigDecimal("cm_divisor"),
                rs.getString("color"), rs.getObject("caught_at", OffsetDateTime.class).toInstant(),
                rs.getObject("sale_price") == null ? null : rs.getLong("sale_price"), rs.getString("grade"), rs.getString("size_class"),
                rs.getString("shape"));
    }

    private static final String CATCH_COLUMNS =
            "f.id,f.species_code,s.name,f.length_cm,s.base_price,s.cm_divisor,s.color,f.caught_at,f.sale_price,f.grade,f.size_class,s.shape";
    /** 입질 뒤 가장 빨리 낚아도 걸리는 릴 감기 시간 (진행도 0.3 → 1, 초당 0.2 = 3.5초, 지연 여유 0.5초) */
    static final double MIN_REEL_SECONDS = 3.0;
    /** 연타 판정: 화면의 입질은 서버 bite_at 보다 응답 지연만큼 먼저 올 수 있다 — 그만큼 여유 */
    static final double HOOK_LATENCY_SLACK_SECONDS = 0.4;
    /** 연타 판정: 제한 시간이 끝난 뒤에도 이만큼까지는 (네트워크 지연) 받아 준다 */
    static final double HOOK_LATE_SECONDS = 12;
    /** v1(서버 입질 시각 없음) 화면 대기의 최소값 (1.3초) */
    static final double V1_MIN_WAIT_SECONDS = 1.3;

    // ------------------------------------------------------------------ v2 (FISHING_V2)

    private BusinessOperations.Result castV2(PlayerPrincipal me, String key, CastRequest req) {
        String bait = req.bait() == null || req.bait().isBlank() ? "BASIC" : req.bait();
        if (!FishingRules.BAITS.containsKey(bait)) throw new ApiProblem(400, "FISH_BAIT_UNKNOWN", "모르는 미끼예요.");
        String water = "han".equalsIgnoreCase(req.water()) ? "han" : "sea";
        UUID player = lockPlayer(me);
        Spot spot = spot(me, player, req, water);
        String fingerprint = "cast:v2:" + water + ":" + bait + ":" + spot.zone().code() + ":" + spot.access()
                + (req.x() == null ? "" : ":" + Math.round(req.x()) + "," + Math.round(req.z()));
        return operations.execute(player, "SEA_FISH_CAST", key, fingerprint, 201, operation -> {
            boolean tooSoon = db.sql("SELECT EXISTS(SELECT 1 FROM sea_fish_catches WHERE player_id=? AND cast_at > now() - interval '3 seconds')")
                    .param(player).query(Boolean.class).single();
            if (tooSoon) throw new ApiProblem(429, "FISH_CAST_COOLDOWN", "낚싯대를 다시 던지기 전에 잠깐 기다려 주세요.");
            pace.checkCanCast(player);
            FishingRules table = rules.current();
            var conditions = FishingRules.Conditions.at(spot.zone().code(), spot.access(), ZonedDateTime.now(), bait);
            FishingRules.Draw draw = table.draw(conditions, RANDOM::nextDouble);
            if (draw == null) throw new ApiProblem(409, "FISH_ZONE_EMPTY", "이 물에는 아직 물고기가 없어요.");
            // 동승자도 각자 결과 · 각자 3초 재사용 대기 (위 tooSoon 은 플레이어마다)
            double[] delay = FishingRules.biteDelaySeconds(spot.access());
            double bite = delay[0] + (delay[1] - delay[0]) * RANDOM.nextDouble();
            UUID id = UUID.randomUUID();
            FishingPaceGuard.Challenge challenge = pace.issueChallenge();
            boolean liveBite = live.enabled();
            long biteMs = Math.round(bite * 1000);
            List<Integer> nibbles = liveBite ? FishingLiveBite.planNibbles(biteMs) : List.of();
            String nibbleArray = liveBite ? "{" + String.join(",", nibbles.stream().map(String::valueOf).toList()) + "}" : null;
            db.sql("""
                    INSERT INTO sea_fish_catches(id,player_id,species_code,length_cm,grade,size_class,sale_price,zone_code,access,bait,
                                                 rule_version,table_version,bite_at,trip_id,challenge_hash,live_bite,nibble_ms)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,now() + make_interval(secs => ?),?,?,?,CAST(? AS integer[]))
                    """).params(id, player, draw.species().code(), draw.lengthCm(), draw.species().grade(), draw.size().code(),
                    draw.salePrice(), spot.zone().code(), spot.access().name(), bait, FishingRules.RULE_VERSION, table.tableVersion(), bite,
                    spot.tripId(), challenge.hash(), liveBite, nibbleArray).update();
            if (liveBite) live.scheduleSignals(player, id, nibbles, biteMs);
            afterCast(id, spot);
            // 낚아 올리기 전에는 어종 · 길이 · 등급을 공개하지 않는다. 입질까지 남은 시간만 알려 준다.
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("castId", id);
            out.put("challenge", challenge.token()); // 끌어올리기에 그대로 돌려보낸다 (1회용)
            out.put("difficulty", draw.species().difficulty());
            // 실시간 입질이면 입질 시각을 알려 주지 않는다 — 그 순간 서버가 { t:fish-bite } 로 알린다 (FishingLiveBite)
            if (liveBite) out.put("liveBite", true);
            else out.put("biteInMs", biteMs);
            FishingRules.Hook hook = FishingRules.hook(draw.species().grade(), draw.species().difficulty());
            out.put("hook", Map.of("presses", hook.presses(), "windowMs", hook.windowMs()));
            out.put("zone", spot.zone().code());
            out.put("access", spot.access().name());
            out.put("ruleVersion", FishingRules.RULE_VERSION);
            return out;
        });
    }

    /** 서버가 정한 낚시 자리: 구역 · 접근 방식 · (배낚시면) 출항 기록 */
    public record Spot(FishingZones.Zone zone, FishingRules.Access access, UUID tripId) {}

    /** 찌 위치 검증 + 구역 판정 (설계 3장 판정 순서). 서버가 아는 플레이어 위치에서 던질 수 있는 거리 안이어야 한다. */
    Spot spot(PlayerPrincipal me, UUID player, CastRequest req, String water) {
        if ((req.x() == null) != (req.z() == null) || (req.x() != null && (!Double.isFinite(req.x()) || !Double.isFinite(req.z()))))
            throw new ApiProblem(400, "FISH_SPOT_INVALID", "찌 위치를 확인할 수 없어요.");
        var pose = island.fishingPose(me.accountId());
        if (req.x() != null && pose.isPresent()
                && Math.hypot(req.x() - pose.get().x(), req.z() - pose.get().z()) > zones.maxCastDistance())
            throw new ApiProblem(400, "FISH_CAST_TOO_FAR", "찌가 너무 멀리 떨어졌어요. 다시 던져 주세요.");
        if (req.x() != null) {
            FishingZones.Blocked blocked = zones.blocked(req.x(), req.z());
            if (blocked != null) throw new ApiProblem(403, "FISH_ZONE_BLOCKED", "여기서는 낚시할 수 없어요.");
        }
        // 배 위(수상택시 · 동승) = 배낚시: 출항권 · 정박 · 구역을 서버가 다시 검증
        if (pose.isPresent() && "boat".equals(pose.get().place())) {
            if (boats == null) throw new ApiProblem(403, "FISH_BOAT_OFF", "배낚시가 잠시 꺼져 있어요.");
            return boats.boatSpot(player, pose.get(), water);
        }
        return new Spot(zones.shoreZone(water, req.x(), req.z()), FishingRules.Access.SHORE, null);
    }

    /** 던진 뒤 (같은 트랜잭션) — 배낚시 출항 기록 연결 등이 붙는 자리 */
    void afterCast(UUID castId, Spot spot) {
    }

    /** 낚아 올린 뒤 (같은 트랜잭션): 도감 등록 (직접 낚은 것만). out 은 claim 응답 — "collection" 을 덧붙인다. */
    void afterCatch(UUID player, UUID castId, Catch fish, Map<String, Object> out) {
        if (collection == null || !flags.on(FishingFlags.FISH_COLLECTION)) return;
        Map<String, Object> where = db.sql("SELECT zone_code,access FROM sea_fish_catches WHERE id=?").param(castId)
                .query((rs, i) -> {
                    Map<String, Object> m = new java.util.HashMap<>();
                    m.put("zone", rs.getString(1));
                    m.put("access", rs.getString(2));
                    return m;
                }).single();
        out.put("collection", collection.register(player, castId, fish.code(), fish.lengthCm(), fish.sizeClass(),
                (String) where.get("zone"), (String) where.get("access")));
    }

}
