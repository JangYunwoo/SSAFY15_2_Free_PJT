package com.ssafy.seoulisland.fishing;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.DoubleSupplier;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 낚시 v2 확률표 (7번 작업, docs/fishing/fishing-collection-design.md 2장).
 *
 * <p>순수 계산만 한다 (DB · 스프링 없음). 서버는 {@link FishingRuleStore} 가 DB(fish_species · fishing_grade_mix)에서,
 * 테스트 · CI 는 {@code fishing/fish-catalog.v2.json} 에서 같은 모양으로 만든다.
 *
 * <ol>
 *   <li>풀: 구역에 살고 · 그 접근 방식 전용이고 · 공개된 어종. 물가 · 연안 배 · 먼바다 배는 서로 다른 어종만 낚는다 (minAccess = 그 어종을 낚는 접근 방식). 어종이 없는 등급은 빼고 나머지 등급 확률을 100% 로 다시 나눈다.</li>
 *   <li>등급 안에서는 어종 가중치 × 시간대 · 계절 · 미끼 배율. 배율은 등급 안 비율만 바꾼다 — 등급 확률(= 기대 수익)은 그대로, 전설 확정 없음.</li>
 *   <li>크기 구간(소형 25% … 기록급 0.5%) → 길이 → 판매가 = max(1, round(기준가 × 크기 배율)).</li>
 * </ol>
 */
public final class FishingRules {
    public static final String RULE_VERSION = "fishing-rules:v2";
    public static final List<String> GRADES = List.of("S+", "S", "A", "B", "C");
    /** 등급대: 고급(S+ · S · A) · 저급(B · C). 확률은 등급대 합(fishing_grade_mix)으로 나누고, 등급대 안에서는 어종 무게대로 */
    public static final List<List<String>> TIERS = List.of(List.of("S+", "S", "A"), List.of("B", "C"));
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    public enum Access {
        SHORE, COASTAL_BOAT, OFFSHORE_BOAT;

        /** 이 접근 방식으로 낚는 어종인지 — 이제 물가 · 배 구분 없이 모두 (강 · 바다는 구역(zones)이 가른다) */
        public boolean catches(Species s) {
            return true;
        }
    }

    public record SizeClass(String code, String label, double share, double mult, double bandLo, double bandHi) {}

    /** 3장 크기 배율 표 (평균 ×1.1065) */
    public static final List<SizeClass> SIZES = List.of(
            new SizeClass("SMALL", "소형", 25, 0.75, 0.00, 0.25),
            new SizeClass("NORMAL", "보통", 50, 1.00, 0.25, 0.75),
            new SizeClass("LARGE", "대형", 20, 1.50, 0.75, 0.95),
            new SizeClass("HUGE", "특대", 4.5, 2.20, 0.95, 1.00),
            new SizeClass("RECORD", "기록급", 0.5, 4.00, 1.00, 1.20));

    public record Grade(String code, String label, int dexXp, double firstRewardRate) {}

    /** 3장 등급 표: 도감 등록 경험치 · 최초 등록 보상 비율 (2026-11-03 판매가 0.46배에 맞춰 올림 — 도감 51종 합계 약 990냥 유지) */
    public static final Map<String, Grade> GRADE_INFO = Map.of(
            "C", new Grade("C", "일반", 10, 0.45),
            "B", new Grade("B", "고급", 25, 0.55),
            "A", new Grade("A", "희귀", 60, 0.65),
            "S", new Grade("S", "특급", 150, 0.85),
            "S+", new Grade("S+", "전설", 400, 1.10));

    /** 미끼 코드 (기본 미끼는 배율 없음). 미끼 값은 배 이용료에 들어 있다 (설계 결정 7). */
    public static final Map<String, String> BAITS = mapOf("BASIC", "기본 미끼", "SHRIMP", "새우", "LUGWORM", "갯지렁이",
            "SQUID", "오징어 살", "DOUGH", "떡밥");
    public static final double BAIT_BOOST = 1.5;
    public static final List<String> SEASONS = List.of("SPRING", "SUMMER", "AUTUMN", "WINTER");

    /** 서버가 정하는 입질 대기 (초): 물가 4~10 · 배 3.5~9 (설계 결정 6) */
    public static double[] biteDelaySeconds(Access access) {
        return access == Access.SHORE ? new double[] {4, 10} : new double[] {3.5, 9};
    }

    /** 사람이 낼 수 있는 가장 빠른 연타 (초당). 이보다 빠른 연타 결과는 거절한다. */
    public static final double MAX_MASH_PER_SECOND = 16;

    /**
     * 필드 낚시 "!" 연타 (1101 #9): 진짜 입질 뒤 windowMs 안에 presses 번 눌러야 낚인다. 등급이 높을수록 훨씬 많이 · 조금 길게 (어려운 물고기는 잡기 힘들게).
     * 화면(frontend/src/game/fishingBite.js HOOK_BY_GRADE)과 같은 표여야 한다.
     */
    public record Hook(int presses, int windowMs) {
        /** 가장 빨리 눌러도 걸리는 시간 (ms) — 첫 번째는 "!" 직후, 나머지는 MAX_MASH_PER_SECOND 간격 */
        public long fastestMs() { return Math.round((presses - 1) * 1000 / MAX_MASH_PER_SECOND); }

        /** 화면이 보낸 연타 결과가 가능한 값인지: 필요 횟수 이상 · 사람 속도 이하 · 시간 안 */
        public boolean accepts(Integer pressed, Integer hookMs) {
            if (pressed == null || hookMs == null) return false;
            if (pressed < presses || hookMs < fastestMs() || hookMs > windowMs + 150) return false;
            return pressed <= 1 + Math.floor(hookMs * MAX_MASH_PER_SECOND / 1000.0);
        }
    }

    /** 등급별 연타 표. 등급이 없는 예전(v1) 물고기는 난이도로 4~9번. */
    public static Hook hook(String grade, double difficulty) {
        if (grade == null) return new Hook(4 + (int) Math.round(Math.max(0, Math.min(1, difficulty)) * 5), 2400);
        return switch (grade) {
            case "S+" -> new Hook(22, 3000);
            case "S" -> new Hook(17, 2800);
            case "A" -> new Hook(12, 2600);
            case "B" -> new Hook(7, 2400);
            default -> new Hook(4, 2200);
        };
    }

    public record Species(String code, String name, String grade, int rank, String water, Set<String> zones, Access minAccess,
            int minCm, int maxCm, int weight, double difficulty, long price, boolean visible, String color,
            double night, Map<String, Double> seasons, Set<String> baits) {
        public double modifier(Conditions c) {
            double m = 1;
            if (c.night()) m *= night;
            m *= seasons.getOrDefault(c.season(), 1.0);
            if (c.bait() != null && baits.contains(c.bait())) m *= BAIT_BOOST;
            return m;
        }
    }

    /** 한 번 던질 때의 조건 (모두 서버가 정한다) */
    public record Conditions(String zone, Access access, boolean night, String season, String bait) {
        public static Conditions at(String zone, Access access, ZonedDateTime now, String bait) {
            ZonedDateTime kst = now.withZoneSameInstant(KST);
            return new Conditions(zone, access, isNight(kst.getHour()), FishingRules.season(kst.getMonthValue()), bait);
        }
    }

    public record Entry(Species species, double p) {}

    public record Draw(Species species, SizeClass size, int lengthCm, long salePrice) {}

    private final List<Species> species;
    private final Map<Access, Map<String, Double>> mix;
    private final String tableVersion;

    public FishingRules(List<Species> species, Map<Access, Map<String, Double>> mix) {
        this.species = List.copyOf(species);
        Map<Access, Map<String, Double>> copy = new java.util.EnumMap<>(Access.class);
        mix.forEach((a, m) -> copy.put(a, Collections.unmodifiableMap(new TreeMap<>(m))));
        this.mix = Collections.unmodifiableMap(copy);
        this.tableVersion = hash();
    }

    public List<Species> species() {
        return species;
    }

    public Map<Access, Map<String, Double>> mix() {
        return mix;
    }

    /** 확률표 내용의 해시 앞 12자리 — 관리자가 표를 바꾸면 바뀐다 (결과 행 table_version, 재현용) */
    public String tableVersion() {
        return tableVersion;
    }

    public Species byCode(String code) {
        return species.stream().filter(s -> s.code().equals(code)).findFirst().orElse(null);
    }

    public static boolean isNight(int hour) {
        return hour >= 19 || hour < 6;
    }

    public static String season(int month) {
        return switch (month) {
            case 3, 4, 5 -> "SPRING";
            case 6, 7, 8 -> "SUMMER";
            case 9, 10, 11 -> "AUTUMN";
            default -> "WINTER";
        };
    }

    public static long salePrice(long price, SizeClass size) {
        return Math.max(1, Math.round(price * size.mult()));
    }

    /** 구역 · 접근 방식 · 조건의 추첨 풀. 확률 합은 1 (풀이 비면 빈 목록). */
    public List<Entry> pool(Conditions c) {
        List<Species> here = species.stream().filter(s -> s.visible() && s.weight() > 0 && s.zones().contains(c.zone())
                && c.access().catches(s)).toList();
        Map<String, Double> gradeMix = mix.getOrDefault(c.access(), Map.of());
        // 강 · 바다 모두 고급 45 · 저급 55 (등급대 합). 등급대 안에서는 등급 비율(fishing_grade_mix)대로 — S+ 는 드물게.
        // 이 물에 없는 등급의 몫은 같은 등급대의 다른 등급이 나눠 가진다 (한강에는 S+ 가 없어도 고급 합은 45).
        // 같은 등급 안에서는 어종마다 거의 같은 확률 (무게 · 조건 배율)
        List<double[]> pcts = new ArrayList<>();
        List<List<Species>> members = new ArrayList<>();
        for (List<String> tier : TIERS) {
            double tierPct = tier.stream().mapToDouble(g -> gradeMix.getOrDefault(g, 0.0)).sum();
            List<String> present = tier.stream().filter(g -> here.stream().anyMatch(s -> s.grade().equals(g))).toList();
            double presentPct = present.stream().mapToDouble(g -> gradeMix.getOrDefault(g, 0.0)).sum();
            for (String g : present) {
                double pct = presentPct > 0 ? tierPct * gradeMix.getOrDefault(g, 0.0) / presentPct : 0;
                if (pct > 0) { pcts.add(new double[] {pct}); members.add(here.stream().filter(s -> s.grade().equals(g)).toList()); }
            }
        }
        double total = pcts.stream().mapToDouble(p -> p[0]).sum();
        List<Entry> out = new ArrayList<>();
        for (int i = 0; i < members.size(); i++) {
            double w = members.get(i).stream().mapToDouble(s -> s.weight() * s.modifier(c)).sum();
            for (Species s : members.get(i)) out.add(new Entry(s, pcts.get(i)[0] / total * (s.weight() * s.modifier(c) / w)));
        }
        return out;
    }

    /** 어종 · 크기 · 길이 · 판매가 추첨. rnd 는 [0,1) 균등 난수 (서버 SecureRandom, 테스트는 시드 고정). */
    public Draw draw(Conditions c, DoubleSupplier rnd) {
        return draw(pool(c), rnd);
    }

    /** 이미 만든 추첨 풀에서 뽑기 (같은 조건으로 여러 번 뽑을 때 풀을 한 번만 만든다). */
    public Draw draw(List<Entry> pool, DoubleSupplier rnd) {
        if (pool.isEmpty()) return null;
        double roll = rnd.getAsDouble();
        Species picked = pool.getLast().species();
        for (Entry e : pool) {
            roll -= e.p();
            if (roll < 0) {
                picked = e.species();
                break;
            }
        }
        double sizeRoll = rnd.getAsDouble() * 100;
        SizeClass size = SIZES.getLast();
        for (SizeClass s : SIZES) {
            sizeRoll -= s.share();
            if (sizeRoll < 0) {
                size = s;
                break;
            }
        }
        double band = size.bandLo() + (size.bandHi() - size.bandLo()) * rnd.getAsDouble();
        int length = Math.max(1, (int) Math.round(picked.minCm() + (picked.maxCm() - picked.minCm()) * band));
        return new Draw(picked, size, length, salePrice(picked.price(), size));
    }

    /** 관리자 저장 · CI 검사: 접근 방식마다 등급 확률 합 100, 공개 어종이 있는 등급, 이름 · code 중복 없음. 빈 목록 = 정상. */
    public List<String> validate() {
        List<String> errors = new ArrayList<>();
        for (Access a : Access.values()) {
            Map<String, Double> m = mix.get(a);
            if (m == null) {
                errors.add(a + " 등급 확률 없음");
                continue;
            }
            double sum = m.values().stream().mapToDouble(Double::doubleValue).sum();
            if (Math.abs(sum - 100) > 1e-6) errors.add(a + " 등급 확률 합 " + sum + " ≠ 100");
            for (var e : m.entrySet()) {
                if (!GRADES.contains(e.getKey())) errors.add(a + " 모르는 등급 " + e.getKey());
                if (e.getValue() < 0) errors.add(a + " " + e.getKey() + " 음수 확률");
            }
        }
        Set<String> codes = new LinkedHashSet<>(), names = new LinkedHashSet<>();
        for (Species s : species) {
            if (!codes.add(s.code())) errors.add("code 중복 " + s.code());
            if (!names.add(s.name())) errors.add("이름 중복 " + s.name());
            if (!GRADES.contains(s.grade())) errors.add(s.code() + " 등급 " + s.grade());
            if (s.price() < 1) errors.add(s.code() + " 기준가 1 미만");
            if (s.minCm() <= 0 || s.maxCm() < s.minCm()) errors.add(s.code() + " 크기 범위");
            if (s.difficulty() < 0 || s.difficulty() > 1) errors.add(s.code() + " 난이도");
            if (s.zones().isEmpty()) errors.add(s.code() + " 구역 없음");
        }
        return errors;
    }

    // ---------------------------------------------------------------- 원본 JSON (테스트 · CI)

    /** {@code fishing/fish-catalog.v2.json} → 확률표 (DB 시드와 같은 값) */
    public static FishingRules fromCatalog(InputStream in) throws IOException {
        JsonNode root = JsonMapper.builder().build().readTree(in);
        List<Species> list = new ArrayList<>();
        for (JsonNode s : root.path("species")) list.add(speciesFromJson(s, true));
        Map<Access, Map<String, Double>> mix = new LinkedHashMap<>();
        for (Access a : Access.values()) {
            Map<String, Double> m = new LinkedHashMap<>();
            root.path("accessGradeMix").path(a.name()).properties().forEach(e -> m.put(e.getKey(), e.getValue().asDouble()));
            mix.put(a, m);
        }
        return new FishingRules(list, mix);
    }

    public static FishingRules fromCatalogResource() {
        try (InputStream in = FishingRules.class.getResourceAsStream("/fishing/fish-catalog.v2.json")) {
            return fromCatalog(in);
        } catch (IOException e) {
            throw new IllegalStateException("fish-catalog.v2.json 을 읽지 못했어요", e);
        }
    }

    static Species speciesFromJson(JsonNode s, boolean visible) {
        Set<String> zones = new LinkedHashSet<>();
        s.path("zones").forEach(z -> zones.add(z.asString()));
        JsonNode m = s.path("modifiers");
        return new Species(s.path("code").asString(), s.path("name").asString(), s.path("grade").asString(), s.path("rank").asInt(),
                s.path("water").asString(), zones, Access.valueOf(s.path("minAccess").asString()),
                s.path("cm").path(0).asInt(), s.path("cm").path(1).asInt(), s.path("weight").asInt(), s.path("difficulty").asDouble(),
                s.path("basePrice").asLong(), visible, s.path("color").asString(), night(m), seasons(m), baits(m));
    }

    static double night(JsonNode modifiers) {
        return modifiers.path("night").isNumber() ? modifiers.path("night").asDouble() : 1.0;
    }

    static Map<String, Double> seasons(JsonNode modifiers) {
        Map<String, Double> out = new LinkedHashMap<>();
        modifiers.path("seasons").properties().forEach(e -> out.put(e.getKey(), e.getValue().asDouble()));
        return out;
    }

    static Set<String> baits(JsonNode modifiers) {
        Set<String> out = new LinkedHashSet<>();
        modifiers.path("baits").forEach(b -> out.add(b.asString()));
        return out;
    }

    private String hash() {
        StringBuilder sb = new StringBuilder();
        for (Species s : species)
            sb.append(s.code()).append('|').append(s.grade()).append('|').append(s.zones()).append('|').append(s.minAccess()).append('|')
                    .append(s.minCm()).append('-').append(s.maxCm()).append('|').append(s.weight()).append('|').append(s.price()).append('|')
                    .append(s.visible()).append('|').append(s.night()).append(new TreeMap<>(s.seasons())).append(s.baits()).append('\n');
        for (Access a : Access.values()) sb.append(a).append(mix.get(a)).append('\n'); // DB 행 순서와 상관없이 같은 해시
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(sb.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(d).substring(0, 12);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Map<String, String> mapOf(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return Collections.unmodifiableMap(m);
    }
}
