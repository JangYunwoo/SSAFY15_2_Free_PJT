package com.ssafy.seoulisland.racing.league;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 규칙 데이터 (shared/ — 프런트와 같은 파일, 서버는 기록 검증에 필요한 값만 읽는다).
 *
 * <ul>
 * <li>racing-tiers.json: 티어 · 기록 검증 계수(record.minLapFactor · minSectorFactor)
 * <li>racing-stats.json: 스탯 id · 한 스탯 범위 · 합계
 * <li>racing-tracks/maps.json · refs.json: 티어별 실제 맵 · 맵 기준 랩타임 · 구간 이상 시간
 * <li>racing-seed-pool/&lt;tier&gt;.json: 랭크에 쓸 수 있는 랜덤 맵 시드 · 기준 기록 (3a)
 * </ul>
 *
 * 맵 생성기 · 레이싱 라인은 브라우저 TS 코드라 서버가 돌리지 않는다. 풀 밖 시드는 기록하지 않는다 (설계 5-2).
 */
public final class RacingLeagueData {

    public static final List<String> TIERS = List.of("silver", "gold", "platinum", "diamond");
    private static final Pattern RANDOM = Pattern.compile("^random-(silver|gold|platinum|diamond)-(\\d{1,9})$");
    private static final Pattern DAILY = Pattern.compile("^daily-(silver|gold|platinum|diamond)-(\\d{4}-\\d{2}-\\d{2})$");

    /**
     * 맵 기준 기록: 티어 기본 차(스탯 40씩) 이상 랩타임 · 구간마다 이상 시간 · 구간 시작점 [x, z] (0번 = 출발선 근처, 멀티 방 판정 5단계).
     * aiLap · aiStart: 그 클래스 차 AI 가 페이스 1 로 실제로 내는 랩 · 출발 손실 (racing-tracks/ailaps.json) — 서버 AI 기록의 기준.
     * refLap(레이싱 라인 이론 랩)은 AI 가 낼 수 없는 기록이라 AI 기록에 쓰면 화면 순위와 서버 순위가 어긋난다.
     */
    public record Ref(String mapId, BigDecimal refLap, List<BigDecimal> sectorMin, List<double[]> checkpoints, BigDecimal aiLap, BigDecimal aiStart) {
        public int sectors() {
            return sectorMin.size();
        }
    }

    /** topSpeedKmh = 티어 목표 최고속도 (멀티 방 속도 상한의 바탕). */
    public record TierRule(String id, int laps, BigDecimal minLapFactor, BigDecimal minSectorFactor, double topSpeedKmh) {
    }

    /** base · slope · weight: 배율 = 1 + (스탯 - base) × slope × weight (티어 tierWeights 가 덮어씀). */
    public record StatRule(List<String> ids, int min, int max, int total, int base, double slope, Map<String, Double> weight,
            Map<String, Map<String, Double>> tierWeight) {
        /** 이 티어에서 스탯 하나의 배율. */
        public double multiplier(String tier, String stat, int value) {
            Double w = tierWeight.getOrDefault(tier, Map.of()).get(stat);
            return 1 + (value - base) * slope * (w != null ? w : weight.getOrDefault(stat, 1.0));
        }
    }

    private static final Map<String, TierRule> TIER_RULES;
    /** 주행 보조 프로필 id → 클래스(티어) · 티어 → 기본 프로필 (racing-tiers.json assistProfiles · tiers[].assistProfile). */
    private static final Map<String, String> ASSIST_TIER;
    private static final Map<String, String> DEFAULT_ASSIST;
    /** 티어 → 차 id 앞부분 (차체 body + "-": kart- · gt4- · gt3- · f1-, 프런트 racing/vehicle/cars 티어 차). */
    private static final Map<String, String> CAR_PREFIX;
    /** 티어(클래스) → 이 레이싱 레벨부터 탈 수 있음 (racing-tiers.json tiers[].unlockLevel, 카트 1 → F1 가장 높음). */
    private static final Map<String, Integer> UNLOCK_LEVEL;
    private static final StatRule STATS;
    /** 티어 → 맵 id → 기준 기록 (실제 맵). */
    private static final Map<String, Map<String, Ref>> REAL;
    /** 맵 고르기 · 방 · 랭크전에 내놓는 맵 (maps.json offer: 동글서울 지도 코스) — REAL 의 부분 집합. */
    private static final Map<String, List<String>> OFFER;
    /** 티어 → 풀 순서대로 시드 기준 기록 · 시드 → 기준 기록. */
    private static final Map<String, List<Long>> POOL_ORDER;
    private static final Map<String, Map<Long, Ref>> POOL;

    static {
        JsonNode tiers = read("racing-tiers.json");
        Map<String, TierRule> rules = new LinkedHashMap<>();
        for (JsonNode t : tiers.path("tiers")) {
            JsonNode rec = t.path("record");
            rules.put(t.path("id").asString(), new TierRule(t.path("id").asString(), t.path("laps").asInt(),
                    rec.path("minLapFactor").decimalValue(), rec.path("minSectorFactor").decimalValue(), t.path("topSpeedKmh").asDouble()));
        }
        if (!rules.keySet().containsAll(TIERS)) throw new IllegalStateException("racing-tiers.json: missing tier");
        for (TierRule r : rules.values())
            if (r.minLapFactor().signum() <= 0 || r.minSectorFactor().signum() <= 0)
                throw new IllegalStateException("racing-tiers.json: record factors for " + r.id());
        TIER_RULES = Collections.unmodifiableMap(rules);
        Map<String, String> prefix = new HashMap<>(), defaults = new HashMap<>(), assist = new HashMap<>();
        for (JsonNode t : tiers.path("tiers")) {
            prefix.put(t.path("id").asString(), t.path("body").asString() + "-");
            defaults.put(t.path("id").asString(), t.path("assistProfile").asString());
        }
        for (var e : tiers.path("assistProfiles").properties())
            if (!e.getKey().startsWith("_")) assist.put(e.getKey(), e.getValue().path("tier").asString());
        for (String t : TIERS)
            if (prefix.get(t).length() < 2 || !t.equals(assist.get(defaults.get(t))))
                throw new IllegalStateException("racing-tiers.json: body · assistProfile for " + t);
        CAR_PREFIX = Map.copyOf(prefix);
        Map<String, Integer> unlock = new HashMap<>();
        int prevLevel = 0;
        for (String t : TIERS) {
            int lv = 1;
            for (JsonNode n : tiers.path("tiers"))
                if (t.equals(n.path("id").asString())) lv = n.path("unlockLevel").asInt(1);
            if (lv < 1 || lv < prevLevel) throw new IllegalStateException("racing-tiers.json: unlockLevel for " + t);
            unlock.put(t, lv);
            prevLevel = lv;
        }
        UNLOCK_LEVEL = Map.copyOf(unlock);
        DEFAULT_ASSIST = Map.copyOf(defaults);
        ASSIST_TIER = Map.copyOf(assist);

        JsonNode stats = read("racing-stats.json");
        List<String> ids = new ArrayList<>();
        Map<String, Double> weight = new HashMap<>();
        for (JsonNode s : stats.path("stats")) {
            ids.add(s.path("id").asString());
            weight.put(s.path("id").asString(), s.path("weight").asDouble(1));
        }
        Map<String, Map<String, Double>> tierWeight = new HashMap<>();
        for (var e : stats.path("tierWeights").properties()) {
            Map<String, Double> w = new HashMap<>();
            for (var x : e.getValue().properties()) w.put(x.getKey(), x.getValue().asDouble());
            tierWeight.put(e.getKey(), Map.copyOf(w));
        }
        STATS = new StatRule(List.copyOf(ids), stats.path("min").asInt(), stats.path("max").asInt(), stats.path("total").asInt(),
                stats.path("base").asInt(40), stats.path("slope").asDouble(0.004), Map.copyOf(weight), Map.copyOf(tierWeight));

        JsonNode maps = read("racing-tracks/maps.json").path("tiers");
        JsonNode refs = read("racing-tracks/refs.json").path("tiers");
        // 노출 검증(scripts/racing-validate-tracks.mjs) 통과 맵만 기록 · 랭크 맵 (없는 맵 id 는 서버가 막음)
        JsonNode validated = read("racing-tracks/validated.json").path("tiers");
        // AI 실제 랩 · 출발 손실 (scripts/racing-ai-laps.mjs): 맵마다, 없으면(시드 맵) 클래스 중앙값 비율
        JsonNode aiLaps = read("racing-tracks/ailaps.json");
        Map<String, Map<String, Ref>> real = new HashMap<>();
        Map<String, List<Long>> order = new HashMap<>();
        Map<String, Map<Long, Ref>> pool = new HashMap<>();
        for (String tier : TIERS) {
            Map<String, Ref> byId = new LinkedHashMap<>();
            java.util.Set<String> ok = new java.util.HashSet<>();
            for (JsonNode v : validated.path(tier)) ok.add(v.asString());
            for (JsonNode id : maps.path(tier)) {
                if (!ok.contains(id.asString())) continue;
                JsonNode r = refs.path(tier).path(id.asString());
                if (r.isMissingNode()) throw new IllegalStateException("refs.json: no " + tier + "/" + id.asString());
                byId.put(id.asString(), ref(id.asString(), r, aiLaps.path("tiers").path(tier).path(id.asString()), aiLaps.path("factor").path(tier)));
            }
            real.put(tier, Collections.unmodifiableMap(byId));
            List<Long> seeds = new ArrayList<>();
            Map<Long, Ref> bySeed = new HashMap<>();
            for (JsonNode s : read("racing-seed-pool/" + tier + ".json").path("seeds")) {
                long seed = s.path("seed").asLong();
                seeds.add(seed);
                bySeed.put(seed, ref("random-" + tier + "-" + seed, s, null, aiLaps.path("factor").path(tier)));
            }
            if (seeds.isEmpty()) throw new IllegalStateException("seed pool empty: " + tier);
            order.put(tier, List.copyOf(seeds));
            pool.put(tier, Collections.unmodifiableMap(bySeed));
        }
        REAL = Collections.unmodifiableMap(real);
        Map<String, List<String>> offer = new HashMap<>();
        for (String tier : TIERS) {
            List<String> offered = new ArrayList<>();
            for (JsonNode id : read("racing-tracks/maps.json").path("offer").path(tier)) if (real.get(tier).containsKey(id.asString())) offered.add(id.asString());
            offer.put(tier, List.copyOf(offered.isEmpty() ? new ArrayList<>(real.get(tier).keySet()) : offered));
        }
        OFFER = Collections.unmodifiableMap(offer);
        POOL_ORDER = Collections.unmodifiableMap(order);
        POOL = Collections.unmodifiableMap(pool);
    }

    private RacingLeagueData() {
    }

    private static Ref ref(String mapId, JsonNode r, JsonNode ai, JsonNode factor) {
        List<BigDecimal> sectors = new ArrayList<>();
        for (JsonNode x : r.path("sectorMin")) sectors.add(x.decimalValue());
        List<double[]> points = new ArrayList<>();
        for (JsonNode p : r.path("checkpoints")) points.add(new double[] { p.path(0).asDouble(), p.path(1).asDouble() });
        BigDecimal lap = r.path("refLap").decimalValue();
        if (lap.signum() <= 0 || sectors.isEmpty() || points.size() != sectors.size()) throw new IllegalStateException("bad reference: " + mapId);
        boolean measured = ai != null && ai.path("lap").asDouble() > 0;
        if (!measured && factor.path("lap").asDouble() <= 0) throw new IllegalStateException("ailaps.json: no factor for " + mapId);
        BigDecimal aiLap = measured ? ai.path("lap").decimalValue() : lap.multiply(factor.path("lap").decimalValue()).setScale(2, RoundingMode.HALF_UP);
        BigDecimal aiStart = measured ? ai.path("start").decimalValue() : factor.path("start").decimalValue();
        return new Ref(mapId, lap, List.copyOf(sectors), List.copyOf(points), aiLap, aiStart);
    }

    private static JsonNode read(String path) {
        try (InputStream in = new ClassPathResource(path).getInputStream()) {
            return JsonMapper.builder().build().readTree(in);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public static TierRule tier(String id) {
        return id == null ? null : TIER_RULES.get(id);
    }

    /** 그 티어 검증된 실제 맵 id (출시 점검 · 관리용). */
    public static List<String> realMapIds(String tier) {
        return List.copyOf(REAL.getOrDefault(tier, Map.of()).keySet());
    }

    /** 검증된 실제 맵인지 (랭크전 · 랭크방 맵 고르기). */
    public static boolean isRealMap(String tier, String mapId) {
        return tier != null && mapId != null && REAL.getOrDefault(tier, Map.of()).containsKey(mapId);
    }

    /** 그 티어(클래스) 차 id 앞부분 ("kart-" …), 없는 티어면 null. */
    public static String carPrefix(String tier) {
        return tier == null ? null : CAR_PREFIX.get(tier);
    }

    /** 차가 그 클래스 성능 모델인지 (외형 · 그린 차와 상관없이 성능 · 충돌체는 carId 가 정함). */
    public static boolean carFitsTier(String tier, String carId) {
        String p = carPrefix(tier);
        return p != null && carId != null && carId.startsWith(p);
    }

    /** 주행 보조 프로필이 그 클래스 것인지. null = 예전 클라이언트(안 보냄) → 그 클래스 기본으로 본다. */
    public static boolean assistFitsTier(String tier, String assistProfile) {
        return assistProfile == null ? tier(tier) != null : tier != null && tier.equals(ASSIST_TIER.get(assistProfile));
    }

    /** 그 클래스 기본 주행 보조 프로필 (KART_ASSISTED · GT4_BALANCED · GT3_LIMITED · F1_RAW). */
    /** 이 클래스를 탈 수 있는 레이싱 레벨 (없는 티어 = 아주 큰 값). */
    public static int unlockLevel(String tier) {
        return tier == null ? Integer.MAX_VALUE : UNLOCK_LEVEL.getOrDefault(tier, Integer.MAX_VALUE);
    }

    public static String defaultAssist(String tier) {
        return tier == null ? null : DEFAULT_ASSIST.get(tier);
    }

    public static StatRule stats() {
        return STATS;
    }

    /**
     * 기록할 수 있는 맵이면 기준 기록, 아니면 null.
     * 실제 맵은 그 티어 목록 안, 랜덤 맵은 그 티어 시드 풀 안, 오늘의 서킷은 오늘 · 어제(한국 날짜, 자정을 걸친 판) 만.
     */
    public static Ref resolve(String tier, String mapId, LocalDate todayKst) {
        if (tier == null || mapId == null || !REAL.containsKey(tier)) return null;
        Ref real = REAL.get(tier).get(mapId);
        if (real != null) return real;
        Matcher m = RANDOM.matcher(mapId);
        if (m.matches()) return m.group(1).equals(tier) ? POOL.get(tier).get(Long.parseLong(m.group(2))) : null;
        m = DAILY.matcher(mapId);
        if (m.matches() && m.group(1).equals(tier)) {
            String date = m.group(2);
            if (!date.equals(todayKst.toString()) && !date.equals(todayKst.minusDays(1).toString())) return null;
            List<Long> seeds = POOL_ORDER.get(tier);
            Ref r = POOL.get(tier).get(seeds.get(dailyPoolIndex(date, tier, seeds.size())));
            return new Ref(mapId, r.refLap(), r.sectorMin(), r.checkpoints(), r.aiLap(), r.aiStart());
        }
        return null;
    }

    /** 티어 실제 맵 id (maps.json 순서). */
    /** 티어에 내놓는 맵 (동글서울 지도 코스, maps.json offer 순서): 랭크전이 고르는 맵. */
    public static List<String> offeredMaps(String tier) {
        return OFFER.get(tier);
    }

    public static List<String> realMaps(String tier) {
        return List.copyOf(REAL.get(tier).keySet());
    }

    /** 티어 시드 풀 시드 (풀 순서). */
    public static List<Long> poolSeeds(String tier) {
        return POOL_ORDER.get(tier);
    }

    /** 프런트 TrackGenerator.dailyPoolIndex 와 같은 값 (FNV-1a 32비트, UTF-16 코드 단위). */
    static int dailyPoolIndex(String date, String tier, int count) {
        return (int) (hashString("daily:" + date + ":" + tier) % count);
    }

    static long hashString(String s) {
        int h = 0x811c9dc5;
        for (int i = 0; i < s.length(); i++) h = (h ^ s.charAt(i)) * 0x01000193;
        return Integer.toUnsignedLong(h);
    }
}
