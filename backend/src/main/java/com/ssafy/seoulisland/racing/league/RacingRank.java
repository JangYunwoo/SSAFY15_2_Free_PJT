package com.ssafy.seoulisland.racing.league;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.SplittableRandom;
import java.util.UUID;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 레이싱 리그 랭크 규칙 (4b, shared/racing-rank.json · 설계 3-1). DB 를 모르는 순수 함수만.
 *
 * <ul>
 * <li>RP: 8명 표(+40 … −28), 인원이 적으면 순위를 8명 표 위치로 비례시키고 폭을 (인원−1)/7 배. 다이아 오르는 폭 ×0.8, 실버 내리는 폭 ×0.5.
 * <li>RP 1000 → 승급전(다음 3판 중 2판 3위 안 → 다음 티어 RP 200, 못 하면 RP 800). 다이아는 1000 에서 멈춤.
 * <li>RP 0 에서 또 잃으면 강등 보호전(다음 3판 중 1판 4위 안 → RP 100, 못 하면 아래 티어 RP 700). 실버는 강등 없음.
 * <li>승급전 · 강등전 판은 RP 가 움직이지 않는다.
 * <li>서버 AI 실력표: AI i 기록 = 기준 랩 × 랩 × (ladder[i] × tierPace + 시드 흔들림) + startLoss. 같은 시드 = 같은 AI 기록.
 * </ul>
 */
public final class RacingRank {
    public static final String PROMOTION = "promotion";
    public static final String RELEGATION = "relegation";

    public record SeriesRule(int games, int wins, int topRank, int successRp, int failRp) {
    }

    /** 랭크 상태 (racing_profiles 한 줄). series 가 null 이면 games · wins 는 0. */
    public record Profile(String tier, int rp, String series, int games, int wins, String peakTier) {
    }

    /**
     * 한 판 뒤: 바뀐 상태 · 표에서 나온 RP(delta, 실제로 움직인 양은 rp 차이) · 사건.
     * event: null · promotion_started · promotion_progress · promoted · promotion_failed · relegation_started ·
     * relegation_progress · relegation_saved · relegated
     */
    public record Outcome(Profile before, Profile after, int delta, String event) {
    }

    /** agent = 이 AI 자리에 앉은 에이전트 (플레이어 id, 없으면 이름만 있는 서버 AI) */
    public record AiEntry(String name, BigDecimal time, UUID agent) {
        public AiEntry(String name, BigDecimal time) {
            this(name, time, null);
        }
    }

    static final int SEASON;
    static final int RP_MAX;
    static final int[] RP_TABLE;
    static final Map<String, Double> GAIN;
    static final Map<String, Double> LOSS;
    static final SeriesRule PROMO;
    static final SeriesRule RELEG;
    static final int RANKED_LAPS;
    static final int RANKED_AI;
    static final double REAL_MAP_SHARE;
    static final double[] LADDER;
    static final Map<String, Double> PACE;
    static final double JITTER;
    static final List<String> NAMES;

    static {
        JsonNode r = read();
        SEASON = r.path("season").asInt();
        RP_MAX = r.path("rpMax").asInt();
        JsonNode table = r.path("rpTable");
        RP_TABLE = new int[table.size()];
        for (int i = 0; i < RP_TABLE.length; i++) RP_TABLE[i] = table.get(i).asInt();
        GAIN = tierMap(r.path("gainScale"));
        LOSS = tierMap(r.path("lossScale"));
        PROMO = series(r.path("promotion"));
        RELEG = series(r.path("relegation"));
        RANKED_LAPS = r.path("ranked").path("laps").asInt();
        RANKED_AI = r.path("ranked").path("ai").asInt();
        REAL_MAP_SHARE = r.path("ranked").path("realMapShare").asDouble();
        JsonNode ai = r.path("ai");
        LADDER = new double[ai.path("ladder").size()];
        for (int i = 0; i < LADDER.length; i++) LADDER[i] = ai.path("ladder").get(i).asDouble();
        PACE = tierMap(ai.path("tierPace"));
        JITTER = ai.path("jitter").asDouble();
        List<String> names = new ArrayList<>();
        for (JsonNode n : ai.path("names")) names.add(n.asString());
        NAMES = List.copyOf(names);
        if (RP_TABLE.length != 8 || LADDER.length < RANKED_AI || NAMES.size() < RANKED_AI || SEASON < 1)
            throw new IllegalStateException("racing-rank.json: bad table");
    }

    private RacingRank() {
    }

    /** 처음 랭크전: 실버 RP 0. */
    public static Profile fresh() {
        return new Profile("silver", 0, null, 0, 0, "silver");
    }

    /** 순위(1..field, 미완주 = field) → 표 RP (티어 배율 적용 전). */
    static int tableRp(int rank, int field) {
        if (field <= 1) return 0;
        int idx = (int) Math.round((rank - 1) * 7.0 / (field - 1));
        return (int) Math.round(RP_TABLE[Math.max(0, Math.min(7, idx))] * (field - 1) / 7.0);
    }

    /** 티어 배율까지 적용한 RP. */
    public static int rpDelta(String tier, int rank, int field) {
        int d = tableRp(rank, field);
        return (int) Math.round(d * (d >= 0 ? GAIN.get(tier) : LOSS.get(tier)));
    }

    public static Outcome apply(Profile p, int rank, int field) {
        if (PROMOTION.equals(p.series())) {
            int games = p.games() + 1, wins = p.wins() + (rank <= PROMO.topRank() ? 1 : 0);
            if (wins >= PROMO.wins()) {
                String up = next(p.tier());
                return new Outcome(p, new Profile(up, PROMO.successRp(), null, 0, 0, higher(p.peakTier(), up)), 0, "promoted");
            }
            if (games - wins > PROMO.games() - PROMO.wins())
                return new Outcome(p, new Profile(p.tier(), PROMO.failRp(), null, 0, 0, p.peakTier()), 0, "promotion_failed");
            return new Outcome(p, new Profile(p.tier(), p.rp(), PROMOTION, games, wins, p.peakTier()), 0, "promotion_progress");
        }
        if (RELEGATION.equals(p.series())) {
            int games = p.games() + 1, wins = p.wins() + (rank <= RELEG.topRank() ? 1 : 0);
            if (wins >= RELEG.wins())
                return new Outcome(p, new Profile(p.tier(), RELEG.successRp(), null, 0, 0, p.peakTier()), 0, "relegation_saved");
            if (games - wins > RELEG.games() - RELEG.wins())
                return new Outcome(p, new Profile(prev(p.tier()), RELEG.failRp(), null, 0, 0, p.peakTier()), 0, "relegated");
            return new Outcome(p, new Profile(p.tier(), p.rp(), RELEGATION, games, wins, p.peakTier()), 0, "relegation_progress");
        }
        int d = rpDelta(p.tier(), rank, field);
        if (d < 0 && p.rp() == 0 && !"silver".equals(p.tier()))
            return new Outcome(p, new Profile(p.tier(), 0, RELEGATION, 0, 0, p.peakTier()), d, "relegation_started");
        int rp = Math.max(0, Math.min(RP_MAX, p.rp() + d));
        if (rp == RP_MAX && !"diamond".equals(p.tier()))
            return new Outcome(p, new Profile(p.tier(), rp, PROMOTION, 0, 0, p.peakTier()), d, "promotion_started");
        return new Outcome(p, new Profile(p.tier(), rp, null, 0, 0, p.peakTier()), d, null);
    }

    /**
     * 서버 AI 기록 (빠른 순). 같은 seed · 기준 랩 = 같은 결과.
     * aiLap · startLoss = 그 맵 AI 가 페이스 1 로 내는 랩 · 출발 손실 (RacingLeagueData.Ref): 사다리 × 클래스 페이스 ≥ 1 이라
     * 화면 속 AI 가 실제로 낼 수 있는 시간 (클라이언트가 이 시각에 들어오게 페이스를 맞춤).
     */
    public static List<AiEntry> aiField(String tier, BigDecimal aiLap, BigDecimal startLoss, int laps, int count, long seed) {
        SplittableRandom rnd = new SplittableRandom(seed);
        List<String> names = new ArrayList<>(NAMES);
        for (int i = names.size() - 1; i > 0; i--) Collections.swap(names, i, rnd.nextInt(i + 1));
        List<AiEntry> out = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            double f = ladder(i) * PACE.get(tier) + (rnd.nextDouble() * 2 - 1) * JITTER;
            double t = aiLap.doubleValue() * laps * f + startLoss.doubleValue();
            out.add(new AiEntry(names.get(i), BigDecimal.valueOf(t).setScale(3, RoundingMode.HALF_UP)));
        }
        out.sort((a, b) -> a.time().compareTo(b.time()));
        return out;
    }

    /** 사다리 i 번째 (AI 레이스는 9대까지라 랭크전 표 7칸을 넘으면 마지막 간격으로 이어 감). */
    static double ladder(int i) {
        int n = LADDER.length;
        if (i < n) return LADDER[i];
        double step = n > 1 ? LADDER[n - 1] - LADDER[n - 2] : 0.05;
        return LADDER[n - 1] + step * (i - n + 1);
    }

    /** 서버 순위: 내 기록보다 빠른 AI 수 + 1. 미완주는 꼴찌. */
    public static int rankAgainst(List<AiEntry> ai, BigDecimal finish) {
        if (finish == null) return ai.size() + 1;
        int faster = 0;
        for (AiEntry a : ai) if (a.time().compareTo(finish) < 0) faster++;
        return faster + 1;
    }

    static String next(String tier) {
        int i = RacingLeagueData.TIERS.indexOf(tier);
        return RacingLeagueData.TIERS.get(Math.min(i + 1, RacingLeagueData.TIERS.size() - 1));
    }

    static String prev(String tier) {
        int i = RacingLeagueData.TIERS.indexOf(tier);
        return RacingLeagueData.TIERS.get(Math.max(i - 1, 0));
    }

    static String higher(String a, String b) {
        return RacingLeagueData.TIERS.indexOf(a) >= RacingLeagueData.TIERS.indexOf(b) ? a : b;
    }

    private static SeriesRule series(JsonNode s) {
        return new SeriesRule(s.path("games").asInt(), s.path("wins").asInt(), s.path("topRank").asInt(),
                s.path("successRp").asInt(), s.path("failRp").asInt());
    }

    private static Map<String, Double> tierMap(JsonNode n) {
        LinkedHashMap<String, Double> m = new LinkedHashMap<>();
        for (String t : RacingLeagueData.TIERS) {
            if (!n.has(t)) throw new IllegalStateException("racing-rank.json: missing " + t);
            m.put(t, n.path(t).asDouble());
        }
        return Collections.unmodifiableMap(m);
    }

    private static JsonNode read() {
        try (InputStream in = new ClassPathResource("racing-rank.json").getInputStream()) {
            return JsonMapper.builder().build().readTree(in);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
