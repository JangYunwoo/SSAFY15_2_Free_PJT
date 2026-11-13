package com.ssafy.seoulisland.fishing;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.title.PlayerTitleService;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 물고기 도감 (7번 작업 6 · 7장). 직접 낚아 올린 물고기({@link FishingMarketService#claim})만 등록한다 — 거래로 얻은 것 없음.
 *
 * <ul>
 *   <li>fish_collection: 계정 + 어종 한 줄 (최초 획득 시각 · 장소, 누적 횟수, 최고 크기, 최근)</li>
 *   <li>최초 등록 보상: 냥 = max(1, round(기준가 × 등급 비율)) + 등급별 도감 경험치 (GameXpService, 게임 id fish).
 *       냥은 하루 생선 판매 한도 밖, 원장 사유 FISH_COLLECTION_REWARD.</li>
 *   <li>수집 단계 칭호 (2026-11-07 개편, 보상 버전 dex2): 전체 종 수의 5 · 15 · 30 · 50 · 75 · 100% (200종이면 10 · 30 · 60 · 100 · 150 · 200종).
 *       전체 종 수는 {@code seoulisland.fishing.dex-total-species} (0 = 지금 공개 어종 수). 구역 도감 100% 칭호는 그대로.</li>
 *   <li>예전 단계(1 · 5 · 15 · 25 · 35종, 보상 코드 dex:N)는 legacy: 이미 받은 사람에게서 회수하지 않고 도감에 '이전 칭호'로 보이며 새로 주지 않는다.
 *       예전 보유자도 새 기준에 닿으면 새 칭호를 추가로 받는다.</li>
 * </ul>
 * 모든 보상은 fish_collection_rewards (player_id, reward_code) 유일 키로 한 번만 준다 — 재전송 · 재정산 · 동시 요청에도 한 번.
 */
@Service
public class FishCollectionService {
    public static final String XP_SOURCE = "FISH_DEX";
    public static final String COIN_REASON = "FISH_COLLECTION_REWARD";

    /** 예전 수집 단계 (legacy, 보상 코드 dex:N): 새로 주지 않는다. 받은 기록 · 칭호는 그대로 둔다. */
    record Milestone(int count, String code, String title, long coins) {}

    static final List<Milestone> MILESTONES = List.of(
            new Milestone(1, "dex:1", "초보 낚시꾼", 0),
            new Milestone(5, "dex:5", null, 30),
            new Milestone(15, "dex:15", "한강 탐험가", 0),
            new Milestone(25, "dex:25", "전국 어부", 0),
            new Milestone(35, "dex:35", "한국 어류 박사", 0));

    /** 새 수집 단계 (보상 버전 dex2): 전체 종 수의 비율. 칭호 코드는 비율로 정해 전체 종 수가 바뀌어도 같은 칭호다. */
    record Tier(int percent, String code, String titleCode, String title, long coins) {
        int count(int total) {
            return Math.max(1, (int) Math.ceil(total * percent / 100.0));
        }
    }

    static final List<Tier> TIERS = List.of(
            new Tier(5, "dex2:p5", "fishdex:v2:p5", "새싹 낚시꾼", 30),
            new Tier(15, "dex2:p15", "fishdex:v2:p15", "물길 탐험가", 0),
            new Tier(30, "dex2:p30", "fishdex:v2:p30", "바다 사냥꾼", 0),
            new Tier(50, "dex2:p50", "fishdex:v2:p50", "어류 연구가", 0),
            new Tier(75, "dex2:p75", "fishdex:v2:p75", "어류 박사", 0),
            new Tier(100, "dex2:p100", "fishdex:v2:p100", "서울 어류 대도감", 0));

    /** 관리자 도감 전체 열기가 표시해야 하는 모든 단계 보상 코드 (예전 + 새) */
    public static List<String> milestoneCodes() {
        List<String> out = new ArrayList<>();
        MILESTONES.forEach(m -> out.add(m.code()));
        TIERS.forEach(t -> out.add(t.code()));
        return out;
    }

    /** 0 이면 지금 공개 어종 수. 도감이 200종으로 늘기 전에 기준을 고정하고 싶을 때 설정한다. */
    @org.springframework.beans.factory.annotation.Value("${seoulisland.fishing.dex-total-species:0}")
    private int dexTotalSpecies;

    private final JdbcClient db;
    private final FishingRuleStore rules;
    private final FishingZones zones;
    private final ObjectProvider<GameXpService> xp;
    private final ObjectProvider<PlayerTitleService> titles;

    public FishCollectionService(JdbcClient db, FishingRuleStore rules, FishingZones zones, ObjectProvider<GameXpService> xp,
            ObjectProvider<PlayerTitleService> titles) {
        this.db = db;
        this.rules = rules;
        this.zones = zones;
        this.xp = xp;
        this.titles = titles;
    }

    /** 낚아 올린 한 마리를 도감에 올린다 (claim 트랜잭션 안). 새 어종이면 보상. 돌려주는 값은 claim 응답 "collection". */
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public Map<String, Object> register(UUID player, UUID catchId, String code, int lengthCm, String sizeClass, String zone, String access) {
        boolean first = db.sql("""
                INSERT INTO fish_collection(player_id,species_code,first_caught_at,first_catch_id,first_zone,first_access,
                                            catch_count,best_cm,best_size_class,last_caught_at)
                VALUES (?,?,now(),?,?,?,1,?,?,now())
                ON CONFLICT (player_id,species_code) DO NOTHING
                """).params(player, code, catchId, zone, access, lengthCm, sizeClass).update() == 1;
        if (!first) {
            db.sql("""
                    UPDATE fish_collection SET catch_count=catch_count+1,last_caught_at=now(),
                           best_size_class=CASE WHEN ? > best_cm THEN ? ELSE best_size_class END,
                           best_cm=GREATEST(best_cm, ?)
                    WHERE player_id=? AND species_code=?
                    """).params(lengthCm, sizeClass, lengthCm, player, code).update();
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("newSpecies", first);
        List<Map<String, Object>> rewards = new ArrayList<>();
        if (first) rewards.addAll(rewardsFor(player, code, catchId));
        out.put("rewards", rewards);
        return out;
    }

    /** 새로 등록한 어종의 최초 보상 + 단계 · 구역 칭호 (모두 멱등) */
    List<Map<String, Object>> rewardsFor(UUID player, String code, UUID reasonId) {
        List<Map<String, Object>> rewards = new ArrayList<>();
        FishingRules table = rules.current();
        FishingRules.Species s = table.byCode(code);
        if (s != null) {
            FishingRules.Grade g = FishingRules.GRADE_INFO.get(s.grade());
            long coins = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, player,
                    com.ssafy.seoulisland.economy.CoinReasonType.FISH_COLLECTION_REWARD, Math.max(1, Math.round(s.price() * g.firstRewardRate())));
            if (claimReward(player, "first:" + code, coins, g.dexXp(), null)) {
                credit(player, coins, reasonId);
                GameXpService service = xp.getIfAvailable();
                if (service != null)
                    service.grant(new GameXpService.Award(XP_SOURCE, player + ":" + code, player, FishingXp.GAME,
                            GameXpService.Outcome.COMPLETE, g.dexXp(), null, null, null));
                rewards.add(reward("first", s.name() + " 첫 등록", coins, g.dexXp(), null));
            }
        }
        int count = obtainedCount(player, table);
        int total = dexTotal(table);
        for (Tier t : TIERS) {
            int need = t.count(total);
            if (count < need) continue;
            long coins = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, player,
                    com.ssafy.seoulisland.economy.CoinReasonType.FISH_COLLECTION_REWARD, t.coins());
            // (player, reward_code) 유일 키: 재접속 · 동시 어획 · 재정산에서도 한 번만
            if (claimReward(player, t.code(), coins, 0, t.titleCode())) {
                if (coins > 0) credit(player, coins, reasonId);
                grantTitle(player, t.titleCode(), t.title());
                rewards.add(reward("milestone", need + "종 등록", coins, 0, t.title()));
            }
        }
        for (FishingZones.Zone z : zones.zones()) {
            Set<String> need = new LinkedHashSet<>();
            table.species().stream().filter(x -> x.visible() && x.zones().contains(z.code())).forEach(x -> need.add(x.code()));
            if (need.isEmpty() || !need.contains(code)) continue;
            int have = db.sql("SELECT count(*) FROM fish_collection WHERE player_id=? AND species_code IN (" + placeholders(need.size()) + ")")
                    .params(concat(player, need)).query(Integer.class).single();
            if (have < need.size()) continue;
            String titleCode = "fishdex:zone:" + z.code();
            String label = z.name() + " 도감 완성";
            if (claimReward(player, "zone:" + z.code(), 0, 0, titleCode)) {
                grantTitle(player, titleCode, label);
                rewards.add(reward("zone", label, 0, 0, label));
            }
        }
        return rewards;
    }

    private boolean claimReward(UUID player, String code, long coins, int xpAmount, String titleCode) {
        return db.sql("""
                INSERT INTO fish_collection_rewards(player_id,reward_code,coins,xp,title_code) VALUES (?,?,?,?,?)
                ON CONFLICT (player_id,reward_code) DO NOTHING
                """).params(player, code, coins, xpAmount, titleCode).update() == 1;
    }

    private void credit(UUID player, long coins, UUID reasonId) {
        if (coins <= 0) return;
        long before = db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(player).query(Long.class).single();
        long balance = Math.addExact(before, coins);
        db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?").params(balance, player).update();
        db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id)
                VALUES(?,?,?,?,'FISH_COLLECTION_REWARD',?)
                """).params(UUID.randomUUID(), player, coins, balance, reasonId).update();
    }

    private void grantTitle(UUID player, String code, String label) {
        PlayerTitleService service = titles.getIfAvailable();
        if (service != null) service.grantCollection(player, code, FishingXp.GAME, label);
    }

    private static Map<String, Object> reward(String kind, String label, long coins, int xpAmount, String title) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", kind);
        m.put("label", label);
        m.put("coins", coins);
        m.put("xp", xpAmount);
        m.put("title", title);
        return m;
    }

    /** 단계 기준 전체 종 수: 설정값(>0) 또는 지금 공개 어종 수 */
    int dexTotal(FishingRules table) {
        if (dexTotalSpecies > 0) return dexTotalSpecies;
        return (int) Math.max(1, table.species().stream().filter(FishingRules.Species::visible).count());
    }

    void dexTotalSpecies(int total) {
        this.dexTotalSpecies = total;
    }

    private int obtainedCount(UUID player, FishingRules table) {
        Set<String> visible = new LinkedHashSet<>();
        table.species().stream().filter(FishingRules.Species::visible).forEach(s -> visible.add(s.code()));
        if (visible.isEmpty()) return 0;
        return db.sql("SELECT count(*) FROM fish_collection WHERE player_id=? AND species_code IN (" + placeholders(visible.size()) + ")")
                .params(concat(player, visible)).query(Integer.class).single();
    }

    // ------------------------------------------------------------------ 읽기

    /** 내 도감: 공개 어종 전부 (미획득은 이름 · 학명 · 특징 · 기준가 없이 실루엣 힌트만), 전체 · 구역별 수집률, 받은 보상 */
    @Transactional(readOnly = true)
    public Map<String, Object> mine(UUID player) {
        FishingRules table = rules.current();
        Map<String, Map<String, Object>> mineRows = new LinkedHashMap<>();
        db.sql("""
                SELECT species_code,first_caught_at,first_zone,first_access,catch_count,best_cm,best_size_class,last_caught_at
                FROM fish_collection WHERE player_id=?
                """).param(player).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("firstCaughtAt", rs.getObject("first_caught_at", OffsetDateTime.class).toInstant().toString());
            m.put("firstZone", rs.getString("first_zone"));
            m.put("firstAccess", rs.getString("first_access"));
            m.put("count", rs.getInt("catch_count"));
            m.put("bestCm", rs.getInt("best_cm"));
            m.put("bestSizeClass", rs.getString("best_size_class"));
            m.put("lastCaughtAt", rs.getObject("last_caught_at", OffsetDateTime.class).toInstant().toString());
            mineRows.put(rs.getString("species_code"), m);
            return null;
        }).list();
        Map<String, String> meta = speciesMeta();
        List<Map<String, Object>> list = new ArrayList<>();
        Map<String, int[]> byZone = new LinkedHashMap<>();
        zones.zones().forEach(z -> byZone.put(z.code(), new int[2]));
        int obtained = 0, total = 0;
        for (FishingRules.Species s : table.species()) {
            if (!s.visible()) continue;
            total++;
            Map<String, Object> row = mineRows.get(s.code());
            boolean have = row != null;
            if (have) obtained++;
            for (String z : s.zones()) {
                int[] c = byZone.computeIfAbsent(z, k -> new int[2]);
                c[1]++;
                if (have) c[0]++;
            }
            list.add(card(s, row, meta));
        }
        Map<String, Object> zoneRates = new LinkedHashMap<>();
        for (var e : byZone.entrySet()) {
            if (e.getValue()[1] == 0) continue;
            Map<String, Object> z = new LinkedHashMap<>();
            z.put("name", zones.byCode(e.getKey()).map(FishingZones.Zone::name).orElse(e.getKey()));
            z.put("obtained", e.getValue()[0]);
            z.put("total", e.getValue()[1]);
            zoneRates.put(e.getKey(), z);
        }
        List<Map<String, Object>> rewards = db.sql("""
                SELECT reward_code,coins,xp,title_code,granted_at FROM fish_collection_rewards WHERE player_id=? ORDER BY granted_at,reward_code
                """).param(player).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", rs.getString("reward_code"));
            m.put("coins", rs.getLong("coins"));
            m.put("xp", rs.getInt("xp"));
            m.put("titleCode", rs.getString("title_code"));
            m.put("grantedAt", rs.getObject("granted_at", OffsetDateTime.class).toInstant().toString());
            return m;
        }).list();
        List<Map<String, Object>> steps = new ArrayList<>();
        int dexTotal = dexTotal(table);
        for (Tier t : TIERS) {
            Map<String, Object> step = new LinkedHashMap<>();
            step.put("count", t.count(dexTotal));
            step.put("percent", t.percent());
            step.put("title", t.title());
            step.put("coins", t.coins());
            step.put("reached", obtained >= t.count(dexTotal));
            step.put("legacy", false);
            steps.add(step);
        }
        // 예전 단계는 받은 칭호만 '이전 칭호'로 보인다 (회수하지 않음)
        Set<String> got = new java.util.HashSet<>();
        rewards.forEach(r -> got.add((String) r.get("code")));
        for (Milestone m : MILESTONES) {
            if (m.title() == null || !got.contains(m.code())) continue;
            Map<String, Object> step = new LinkedHashMap<>();
            step.put("count", m.count());
            step.put("title", m.title());
            step.put("coins", m.coins());
            step.put("reached", true);
            step.put("legacy", true);
            steps.add(step);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("species", list);
        out.put("obtained", obtained);
        out.put("total", total);
        out.put("zones", zoneRates);
        out.put("milestones", steps);
        out.put("rewards", rewards);
        out.put("ruleVersion", FishingRules.RULE_VERSION);
        return out;
    }

    /** 한 어종 상세. 미획득이면 힌트만 (이름 · 3D 비노출). */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(UUID player, String code) {
        FishingRules.Species s = rules.current().byCode(code);
        if (s == null || !s.visible()) throw new ApiProblem(404, "FISH_SPECIES_NOT_FOUND", "도감에 없는 어종이에요.");
        Map<String, Object> row = mine(player).get("species") instanceof List<?> l
                ? l.stream().map(x -> (Map<?, ?>) x).filter(x -> code.equals(x.get("code"))).findFirst().map(FishCollectionService::copy).orElse(null)
                : null;
        if (row == null || !Boolean.TRUE.equals(row.get("obtained"))) return row;
        Map<String, Object> sales = db.sql("""
                SELECT count(*) FILTER (WHERE status='SOLD') AS sold, COALESCE(sum(sold_price) FILTER (WHERE status='SOLD'),0) AS earned,
                       count(*) FILTER (WHERE status IN ('OWNED','SOLD','BUSINESS','AQUARIUM')) AS caught
                FROM sea_fish_catches WHERE player_id=? AND species_code=?
                """).params(player, code).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("sold", rs.getLong("sold"));
            m.put("earned", rs.getLong("earned"));
            return m;
        }).single();
        row.put("sales", sales);
        row.put("showcaseCatchId", db.sql("""
                SELECT id FROM sea_fish_catches WHERE player_id=? AND species_code=?
                AND status IN ('OWNED','SOLD','AQUARIUM') ORDER BY length_cm DESC, caught_at DESC, id LIMIT 1
                """).params(player, code).query(UUID.class).optional().orElse(null));
        row.put("bestByBait", db.sql("""
                SELECT COALESCE(bait,'BASIC') AS bait, max(length_cm) AS best FROM sea_fish_catches
                WHERE player_id=? AND species_code=? AND status IN ('OWNED','SOLD','BUSINESS','AQUARIUM') GROUP BY 1 ORDER BY 1
                """).params(player, code).query((rs, i) -> Map.<String, Object>of("bait", rs.getString("bait"), "bestCm", rs.getInt("best"))).list());
        row.put("bestByAccess", db.sql("""
                SELECT COALESCE(access,'SHORE') AS access, max(length_cm) AS best FROM sea_fish_catches
                WHERE player_id=? AND species_code=? AND status IN ('OWNED','SOLD','BUSINESS','AQUARIUM') GROUP BY 1 ORDER BY 1
                """).params(player, code).query((rs, i) -> Map.<String, Object>of("access", rs.getString("access"), "bestCm", rs.getInt("best"))).list());
        row.put("serverBestCm", db.sql("SELECT max(best_cm) FROM fish_collection WHERE species_code=?").param(code).query(Integer.class).single());
        return row;
    }

    private static Map<String, Object> copy(Map<?, ?> m) {
        Map<String, Object> out = new LinkedHashMap<>();
        m.forEach((k, v) -> out.put(String.valueOf(k), v));
        return out;
    }

    private Map<String, String> speciesMeta() {
        Map<String, String> meta = new LinkedHashMap<>();
        db.sql("SELECT code,sci_name,traits,shape,sources,toxic,kind FROM fish_species").query((rs, i) -> {
            meta.put(rs.getString("code") + ".sci", rs.getString("sci_name"));
            meta.put(rs.getString("code") + ".traits", rs.getString("traits"));
            meta.put(rs.getString("code") + ".shape", rs.getString("shape"));
            meta.put(rs.getString("code") + ".kind", rs.getString("kind"));
            meta.put(rs.getString("code") + ".sources", rs.getString("sources"));
            meta.put(rs.getString("code") + ".toxic", String.valueOf(rs.getBoolean("toxic")));
            return null;
        }).list();
        return meta;
    }

    private static Map<String, Object> card(FishingRules.Species s, Map<String, Object> row, Map<String, String> meta) {
        Map<String, Object> m = new LinkedHashMap<>();
        boolean have = row != null;
        m.put("code", s.code());
        m.put("obtained", have);
        m.put("rank", s.rank());
        m.put("grade", s.grade());
        m.put("water", s.water());
        m.put("zones", List.copyOf(s.zones()));
        m.put("minAccess", s.minAccess().name());
        m.put("shape", meta.get(s.code() + ".shape"));
        m.put("kind", meta.getOrDefault(s.code() + ".kind", "FISH")); // 물고기 · 갑각류 · 두족류 (미획득도 필터용으로 보임)
        if (have) {
            m.put("name", s.name());
            m.put("sci", meta.get(s.code() + ".sci"));
            m.put("traits", meta.get(s.code() + ".traits"));
            m.put("color", s.color());
            m.put("basePrice", s.price());
            m.put("cm", List.of(s.minCm(), s.maxCm()));
            m.put("toxic", Boolean.parseBoolean(meta.get(s.code() + ".toxic")));
            m.put("sources", meta.get(s.code() + ".sources") == null ? List.of() : Arrays.asList(meta.get(s.code() + ".sources").split(",")));
            m.putAll(row);
        }
        return m;
    }

    private static String placeholders(int n) {
        return String.join(",", java.util.Collections.nCopies(n, "?"));
    }

    private static Object[] concat(UUID player, Set<String> codes) {
        List<Object> p = new ArrayList<>();
        p.add(player);
        p.addAll(codes);
        return p.toArray();
    }
}
