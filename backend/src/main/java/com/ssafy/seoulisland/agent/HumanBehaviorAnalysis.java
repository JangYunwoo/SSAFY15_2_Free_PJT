package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * 실제 회원의 생활 패턴을 에이전트 설계에 쓸 수 있는 익명 집계로 바꾼다.
 * 사용자 id, 닉네임, 채팅 원문은 응답에 포함하지 않는다.
 */
@Service
public class HumanBehaviorAnalysis {

    static final int MIN_SESSIONS = 2;
    static final int MIN_TOTAL_MINUTES = 10;
    static final int HIGH_PLAY_WEIGHT = 3;
    /** 15단계: 이 수보다 적은 사람 집단은 패턴으로 쓰지 않는다 (한두 사람의 행동이 그대로 드러나지 않게) */
    static final int MIN_GROUP = 20;
    /** 한 사람이 활동 전환 집계에 줄 수 있는 최대 이동 수 (많이 하는 한 명이 분포를 끌고 가지 않게) */
    static final int TRANSITION_CAP_PER_USER = 20;
    /** 에이전트가 쓰는 활동 이름 */
    static final List<String> ACTIVITIES = List.of("fishing", "farming", "minigame", "chat", "explore", "story", "casino", "shopping");
    private static final int MAX_DAYS = 90;
    private static final List<String> STAT_KEYS = List.of("life", "story", "minigame", "social", "explore");

    private final JdbcClient db;
    private final AgentAccounts agents;
    private Clock clock = Clock.systemUTC();

    public HumanBehaviorAnalysis(JdbcClient db, AgentAccounts agents) {
        this.db = db;
        this.agents = agents;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public Map<String, Object> analyze(int requestedDays) {
        int days = Math.max(1, Math.min(MAX_DAYS, requestedDays));
        Instant since = clock.instant().minus(Duration.ofDays(days));
        String excludedIds = uuidArray(excludedPlayers());

        Map<UUID, Profile> profiles = loadSessions(since, excludedIds);
        loadPlaces(since, excludedIds, profiles);
        loadMinigames(since, excludedIds, profiles);
        loadChatCounts(since, excludedIds, profiles);
        loadLifeActions(since, excludedIds, profiles);
        loadStoryActions(since, excludedIds, profiles);

        List<Profile> eligible = profiles.values().stream().filter(Profile::eligible).toList();
        Map<String, Long> schedules = new TreeMap<>();
        Map<String, Long> signals = new TreeMap<>();
        Map<String, Aggregate> places = new TreeMap<>();
        Map<String, Aggregate> games = new TreeMap<>();
        long sessions = 0;
        long minutes = 0;
        for (Profile p : eligible) {
            sessions += p.sessions;
            minutes += p.totalSeconds / 60;
            schedules.merge(p.dominantSchedule(), 1L, Long::sum);
            for (String signal : p.signals()) signals.merge(signal, 1L, Long::sum);
            p.places.forEach((key, value) -> places.computeIfAbsent(key, ignored -> new Aggregate()).add(value));
            p.games.forEach((key, value) -> games.computeIfAbsent(key, ignored -> new Aggregate()).add(value));
        }

        Map<String, Object> sample = new LinkedHashMap<>();
        sample.put("activeUsers", profiles.size());
        sample.put("eligibleUsers", eligible.size());
        sample.put("excludedLowActivityUsers", profiles.size() - eligible.size());
        sample.put("sessions", sessions);
        sample.put("observedMinutes", minutes);
        sample.put("minimumSessions", MIN_SESSIONS);
        sample.put("minimumMinutes", MIN_TOTAL_MINUTES);
        long highPlayCutoff = highPlayCutoff(eligible);
        sample.put("highPlayCutoffMinutes", highPlayCutoff);
        sample.put("highPlayUsers", eligible.stream().filter(p -> p.totalSeconds / 60 >= highPlayCutoff).count());
        sample.put("highPlayWeight", HIGH_PLAY_WEIGHT);

        Map<String, Object> session = new LinkedHashMap<>();
        session.put("averageSessionsPerUser", average(sessions, eligible.size()));
        session.put("averageMinutes", average(minutes, sessions));
        session.put("medianUserSessionMinutes", median(eligible.stream().mapToDouble(Profile::averageSessionMinutes).sorted().toArray()));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("windowDays", days);
        out.put("sample", sample);
        out.put("session", session);
        out.put("schedules", rows(schedules, eligible.size()));
        out.put("behaviorSignals", rows(signals, eligible.size()));
        out.put("learnedStats", learnedStats(eligible, highPlayCutoff));
        out.put("favoritePlaces", top(places, "place", 12));
        out.put("minigames", top(games, "game", 12));
        out.put("transitions", transitions(since, uuidArray(eligible.stream().map(p -> p.id).toList())));
        out.put("privacy", Map.of(
                "identifiersReturned", false,
                "chatTextRead", false,
                "agentAccountsExcluded", true,
                "experimentAccountsExcluded", true,
                "adminAccountsIncluded", true,
                "retentionDays", MAX_DAYS));
        return out;
    }

    /**
     * 15단계: 에이전트가 쓰는 사람 집단 패턴 (익명 집계만). 한 사람은 시간대 · 활동 비율에 합이 1인 몫만 주고(기여 상한),
     * 활동 전환은 한 사람 이동 수를 {@value #TRANSITION_CAP_PER_USER} 로 자른다. {@value #MIN_GROUP}명 미만이면 usable=false.
     * vectors 는 서버 안에서만(실제 유저와 지나치게 같은 프로필 경고) 쓰고 API 로 내보내지 않는다.
     */
    public Population populationPatterns(int requestedDays) {
        int days = Math.max(7, Math.min(MAX_DAYS, requestedDays));
        Instant since = clock.instant().minus(Duration.ofDays(days));
        // 에이전트가 따라 할 표본에서는 관리자(운영 · 시험 플레이)도 뺀다 (관리자 화면의 분석은 그대로 포함)
        List<UUID> excluded = new ArrayList<>(excludedPlayers());
        excluded.addAll(db.sql("SELECT p.id FROM players p JOIN accounts a ON a.id=p.account_id WHERE a.role='ADMIN'").query(UUID.class).list());
        String excludedIds = uuidArray(excluded);
        Map<UUID, Profile> profiles = loadSessions(since, excludedIds);
        loadPlaces(since, excludedIds, profiles);
        loadMinigames(since, excludedIds, profiles);
        loadChatCounts(since, excludedIds, profiles);
        loadLifeActions(since, excludedIds, profiles);
        loadStoryActions(since, excludedIds, profiles);
        loadHours(since, excludedIds, profiles);
        List<Profile> eligible = profiles.values().stream().filter(Profile::eligible).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("eligibleUsers", eligible.size());
        out.put("usable", eligible.size() >= MIN_GROUP);
        out.put("windowDays", days);
        List<double[]> vectors = new ArrayList<>();
        if (eligible.size() < MIN_GROUP) {
            out.put("reason", "사람 표본이 " + MIN_GROUP + "명보다 적어 패턴으로 쓰지 않음");
            return new Population(out, vectors);
        }
        double[] hourly = new double[24];
        Map<String, Double> mix = new LinkedHashMap<>();
        ACTIVITIES.forEach(a -> mix.put(a, 0.0));
        double[] minutes = eligible.stream().mapToDouble(Profile::averageSessionMinutes).sorted().toArray();
        for (Profile p : eligible) {
            double hs = java.util.Arrays.stream(p.hours).sum();
            for (int h = 0; h < 24; h++) hourly[h] += hs == 0 ? 1.0 / 24 : p.hours[h] / hs;
            double[] v = p.activityShares();
            for (int i = 0; i < ACTIVITIES.size(); i++) mix.merge(ACTIVITIES.get(i), v[i], Double::sum);
            double[] vec = java.util.Arrays.copyOf(v, v.length + 1);
            vec[v.length] = Math.min(1, p.averageSessionMinutes() / 120.0);
            vectors.add(vec);
        }
        List<Double> hourRow = new ArrayList<>();
        for (int h = 0; h < 24; h++) hourRow.add(Math.round(hourly[h] / eligible.size() * 10000) / 10000.0);
        mix.replaceAll((k, v) -> Math.round(v / eligible.size() * 10000) / 10000.0);
        out.put("hourly", hourRow);
        out.put("activityMix", mix);
        out.put("sessionMinutes", Map.of("p25", percentile(minutes, 0.25), "median", median(minutes), "p75", percentile(minutes, 0.75)));
        out.put("transitions", activityTransitions(since, uuidArray(eligible.stream().map(p -> p.id).toList())));
        return new Population(out, vectors);
    }

    /** 패턴 + 서버 안에서만 쓰는 익명 행동 벡터 (활동 비율 8칸 + 세션 길이) */
    public record Population(Map<String, Object> patterns, List<double[]> vectors) {
    }

    private void loadHours(Instant since, String excludedIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT player_id, extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul')::int AS h, count(*) AS n FROM play_sessions
                 WHERE player_id IS NOT NULL AND started_at >= ? AND NOT (player_id = ANY (?::uuid[])) GROUP BY player_id, h
                """).params(Timestamp.from(since), excludedIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.hours[rs.getInt("h")] = rs.getLong("n");
            return 0;
        }).list();
    }

    /** 장소 이동 → 활동 전환 확률 (한 사람 기여 상한, 전환마다 5명 이상일 때만) */
    private Map<String, Map<String, Double>> activityTransitions(Instant since, String eligibleIds) {
        Map<String, Map<String, Double>> counts = new LinkedHashMap<>();
        if ("{}".equals(eligibleIds)) return counts;
        db.sql("""
                WITH ordered AS (
                  SELECT player_id, place_kind || coalesce(':' || place_ref,'') AS from_place,
                         lead(place_kind || coalesce(':' || place_ref,'')) OVER (PARTITION BY session_id ORDER BY entered_at,id) AS to_place
                    FROM place_visits WHERE entered_at >= ? AND player_id = ANY (?::uuid[])
                ), per_user AS (
                  SELECT player_id, from_place, to_place, LEAST(count(*), ?) AS moves FROM ordered
                   WHERE to_place IS NOT NULL AND from_place <> to_place GROUP BY player_id, from_place, to_place
                )
                SELECT from_place, to_place, sum(moves) AS moves, count(DISTINCT player_id) AS users FROM per_user
                 GROUP BY from_place, to_place HAVING count(DISTINCT player_id) >= 5
                """).params(Timestamp.from(since), eligibleIds, TRANSITION_CAP_PER_USER).query((rs, i) -> {
            String from = activityOfPlace(rs.getString("from_place")), to = activityOfPlace(rs.getString("to_place"));
            if (from != null && to != null && !from.equals(to)) counts.computeIfAbsent(from, k -> new LinkedHashMap<>()).merge(to, (double) rs.getLong("moves"), Double::sum);
            return 0;
        }).list();
        counts.values().forEach(row -> {
            double total = row.values().stream().mapToDouble(Double::doubleValue).sum();
            row.replaceAll((k, v) -> Math.round(v / total * 1000) / 1000.0);
        });
        return counts;
    }

    /** 섬 장소 → 에이전트 활동 이름 (모르는 곳은 null) */
    static String activityOfPlace(String place) {
        if (place == null) return null;
        String p = place.toLowerCase(java.util.Locale.ROOT);
        if (p.startsWith("mini")) return "minigame";
        if (p.startsWith("farm")) return "farming";
        if (p.startsWith("casino")) return "casino";
        if (p.equals("shop:noryangjin") || p.startsWith("shop:market")) return "fishing";
        if (p.startsWith("shop")) return "shopping";
        if (p.startsWith("world")) return "explore";
        return null;
    }

    private List<UUID> excludedPlayers() {
        var ids = new java.util.LinkedHashSet<UUID>();
        agents.players().forEach(x -> ids.add((UUID) x.get("playerId")));
        ids.addAll(db.sql("""
                SELECT p.id FROM players p
                 WHERE p.nickname ~* '^bot([rgsmb]?[0-9]+)?$' OR EXISTS (
                   SELECT 1 FROM auth_identities ai WHERE ai.account_id=p.account_id AND ai.provider='LOCAL'
                    AND (ai.provider_subject ~* '^bot([rgsmb]?[0-9]+)?$'
                      OR ai.provider_subject ~* '^ec2[a-z]?[rgsmb][0-9]+$'
                      OR ai.provider_subject ~* '^syn[0-9a-z]+[ab]$'))
                """).query(UUID.class).list());
        return List.copyOf(ids);
    }

    private Map<UUID, Profile> loadSessions(Instant since, String agentIds) {
        Map<UUID, Profile> out = new LinkedHashMap<>();
        db.sql("""
                SELECT player_id, count(*) AS sessions,
                       sum(extract(epoch FROM (coalesce(ended_at,last_seen_at)-started_at)))::bigint AS seconds,
                       count(*) FILTER (WHERE extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul') BETWEEN 5 AND 10) AS morning,
                       count(*) FILTER (WHERE extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul') BETWEEN 11 AND 16) AS daytime,
                       count(*) FILTER (WHERE extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul') BETWEEN 17 AND 22) AS evening,
                       count(*) FILTER (WHERE extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul') >= 23
                                         OR extract(hour FROM started_at AT TIME ZONE 'Asia/Seoul') < 5) AS night
                  FROM play_sessions
                 WHERE player_id IS NOT NULL AND started_at >= ?
                   AND coalesce(ended_at,last_seen_at) > started_at + interval '30 seconds'
                   AND coalesce(ended_at,last_seen_at) <= started_at + interval '12 hours'
                   AND NOT (player_id = ANY (?::uuid[]))
                 GROUP BY player_id
                """).params(Timestamp.from(since), agentIds).query((rs, i) -> {
            UUID id = rs.getObject("player_id", UUID.class);
            Profile p = new Profile(id, rs.getLong("sessions"), rs.getLong("seconds"));
            p.schedule.put("morning", rs.getLong("morning"));
            p.schedule.put("daytime", rs.getLong("daytime"));
            p.schedule.put("evening", rs.getLong("evening"));
            p.schedule.put("night", rs.getLong("night"));
            out.put(id, p);
            return id;
        }).list();
        return out;
    }

    private void loadPlaces(Instant since, String agentIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT v.player_id, v.place_kind || coalesce(':' || v.place_ref,'') AS place,
                       count(*) AS visits,
                       sum(greatest(0, extract(epoch FROM (coalesce(v.left_at,s.ended_at,s.last_seen_at)-v.entered_at))))::bigint AS seconds
                  FROM place_visits v JOIN play_sessions s ON s.id=v.session_id
                 WHERE v.player_id IS NOT NULL AND v.entered_at >= ? AND NOT (v.player_id = ANY (?::uuid[]))
                 GROUP BY v.player_id, place
                """).params(Timestamp.from(since), agentIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.places.put(rs.getString("place"), new Count(rs.getLong("visits"), rs.getLong("seconds") / 60));
            return 0;
        }).list();
    }

    private void loadMinigames(Instant since, String agentIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT player_id, game_id, count(*) AS runs
                  FROM minigame_runs
                 WHERE started_at >= ? AND status IN ('ACCEPTED','LEGACY') AND NOT (player_id = ANY (?::uuid[]))
                 GROUP BY player_id, game_id
                """).params(Timestamp.from(since), agentIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.games.put(rs.getString("game_id"), new Count(rs.getLong("runs"), 0));
            return 0;
        }).list();
    }

    private void loadChatCounts(Instant since, String agentIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT player_id, count(*) AS chats FROM island_chat_history
                 WHERE player_id IS NOT NULL AND at >= ? AND NOT (player_id = ANY (?::uuid[])) GROUP BY player_id
                """).params(Timestamp.from(since), agentIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.chats = rs.getLong("chats");
            return 0;
        }).list();
    }

    private void loadLifeActions(Instant since, String excludedIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT player_id, count(*) AS actions, count(*) FILTER (WHERE reason_type='FISH_SALE') AS fish FROM coin_transactions
                 WHERE created_at >= ? AND NOT (player_id = ANY (?::uuid[]))
                   AND reason_type IN ('FISH_SALE','FARM_CROP_SELL','FARM_SEED_BUY','FARM_EXPAND','FARM_FERTILIZER_BUY')
                 GROUP BY player_id
                """).params(Timestamp.from(since), excludedIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) { p.lifeActions = rs.getLong("actions"); p.fishActions = rs.getLong("fish"); }
            return 0;
        }).list();
    }

    private void loadStoryActions(Instant since, String excludedIds, Map<UUID, Profile> profiles) {
        db.sql("""
                SELECT player_id, count(*) AS actions FROM main_story_step_completions
                 WHERE completed_at >= ? AND NOT (player_id = ANY (?::uuid[])) GROUP BY player_id
                """).params(Timestamp.from(since), excludedIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.storyActions = rs.getLong("actions");
            return 0;
        }).list();
    }

    private List<Map<String, Object>> transitions(Instant since, String eligibleIds) {
        if ("{}".equals(eligibleIds)) return List.of();
        return db.sql("""
                WITH ordered AS (
                  SELECT player_id, place_kind || coalesce(':' || place_ref,'') AS from_place,
                         lead(place_kind || coalesce(':' || place_ref,'')) OVER (PARTITION BY session_id ORDER BY entered_at,id) AS to_place
                    FROM place_visits WHERE entered_at >= ? AND player_id = ANY (?::uuid[])
                )
                SELECT from_place, to_place, count(*) AS moves, count(DISTINCT player_id) AS users
                  FROM ordered WHERE to_place IS NOT NULL AND from_place <> to_place
                 GROUP BY from_place,to_place ORDER BY moves DESC,from_place,to_place LIMIT 12
                """).params(Timestamp.from(since), eligibleIds).query((rs, i) -> Map.<String, Object>of(
                        "from", rs.getString("from_place"), "to", rs.getString("to_place"),
                        "moves", rs.getLong("moves"), "users", rs.getLong("users"))).list();
    }

    private static List<Map<String, Object>> rows(Map<String, Long> counts, int total) {
        return counts.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed().thenComparing(Map.Entry::getKey))
                .map(e -> Map.<String, Object>of("key", e.getKey(), "users", e.getValue(), "ratio", ratio(e.getValue(), total)))
                .toList();
    }

    private static long highPlayCutoff(List<Profile> profiles) {
        if (profiles.isEmpty()) return 0;
        long[] minutes = profiles.stream().mapToLong(p -> p.totalSeconds / 60).sorted().toArray();
        return minutes[Math.min(minutes.length - 1, (int) Math.floor(minutes.length * 0.8))];
    }

    private static List<Map<String, Object>> learnedStats(List<Profile> profiles, long highPlayCutoff) {
        Map<String, Double> scale = new LinkedHashMap<>();
        for (String key : STAT_KEYS) {
            double[] values = profiles.stream().mapToDouble(p -> p.rawStat(key)).sorted().toArray();
            scale.put(key, percentile(values, 0.9));
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (String key : STAT_KEYS) {
            double weighted = 0;
            long weights = 0;
            for (Profile p : profiles) {
                long weight = p.totalSeconds / 60 >= highPlayCutoff ? HIGH_PLAY_WEIGHT : 1;
                double max = scale.get(key);
                weighted += (max <= 0 ? 0 : Math.min(100, p.rawStat(key) * 100 / max)) * weight;
                weights += weight;
            }
            int average = weights == 0 ? 0 : (int) Math.round(weighted / weights);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", key);
            row.put("average", average);
            row.put("randomMin", Math.max(0, average - 25));
            row.put("randomMax", Math.min(100, average + 25));
            rows.add(row);
        }
        return rows;
    }

    private static double percentile(double[] values, double at) {
        if (values.length == 0) return 0;
        return values[Math.max(0, Math.min(values.length - 1, (int) Math.ceil(values.length * at) - 1))];
    }

    private static List<Map<String, Object>> top(Map<String, Aggregate> values, String keyName, int limit) {
        return values.entrySet().stream().sorted(Map.Entry.<String, Aggregate>comparingByValue(
                        Comparator.comparingLong((Aggregate a) -> a.count).thenComparingLong(a -> a.minutes)).reversed())
                .limit(limit).map(e -> Map.<String, Object>of(
                        keyName, e.getKey(), "users", e.getValue().users, "count", e.getValue().count, "minutes", e.getValue().minutes))
                .toList();
    }

    private static double ratio(long value, long total) {
        return total == 0 ? 0 : Math.round(value * 1000.0 / total) / 10.0;
    }

    private static double average(long value, long total) {
        return total == 0 ? 0 : Math.round(value * 10.0 / total) / 10.0;
    }

    private static double median(double[] values) {
        if (values.length == 0) return 0;
        int middle = values.length / 2;
        double value = values.length % 2 == 0 ? (values[middle - 1] + values[middle]) / 2 : values[middle];
        return Math.round(value * 10.0) / 10.0;
    }

    private static String uuidArray(List<UUID> ids) {
        return "{" + String.join(",", ids.stream().map(UUID::toString).toList()) + "}";
    }

    private static final class Profile {
        final UUID id;
        final long sessions;
        final long totalSeconds;
        final Map<String, Long> schedule = new LinkedHashMap<>();
        final Map<String, Count> places = new LinkedHashMap<>();
        final Map<String, Count> games = new LinkedHashMap<>();
        long chats;
        long lifeActions;
        long fishActions;
        final double[] hours = new double[24];
        long storyActions;

        Profile(UUID id, long sessions, long totalSeconds) {
            this.id = id;
            this.sessions = sessions;
            this.totalSeconds = totalSeconds;
        }

        boolean eligible() { return sessions >= MIN_SESSIONS && totalSeconds >= MIN_TOTAL_MINUTES * 60L; }
        double averageSessionMinutes() { return sessions == 0 ? 0 : totalSeconds / 60.0 / sessions; }
        String dominantSchedule() {
            return schedule.entrySet().stream().max(Map.Entry.<String, Long>comparingByValue().thenComparing(Map.Entry::getKey))
                    .map(Map.Entry::getKey).orElse("unknown");
        }
        List<String> signals() {
            List<String> out = new ArrayList<>();
            long runs = games.values().stream().mapToLong(c -> c.count).sum();
            if (runs >= 2) out.add("minigame");
            if (chats >= 5) out.add("social");
            if (places.size() >= 5) out.add("explorer");
            if (averageSessionMinutes() >= 30) out.add("long_session");
            if (out.isEmpty()) out.add("casual");
            return out;
        }
        /** 한 사람의 활동 비율 (합 1, ACTIVITIES 순서) — 많이 하는 사람도 몫은 같다 */
        double[] activityShares() {
            long runs = games.values().stream().mapToLong(c -> c.count).sum();
            long casino = places.entrySet().stream().filter(e -> e.getKey().toLowerCase(java.util.Locale.ROOT).startsWith("casino")).mapToLong(e -> e.getValue().count).sum();
            long shops = places.entrySet().stream().filter(e -> e.getKey().toLowerCase(java.util.Locale.ROOT).startsWith("shop")
                    && !e.getKey().toLowerCase(java.util.Locale.ROOT).contains("noryangjin")).mapToLong(e -> e.getValue().count).sum();
            double[] raw = { fishActions, lifeActions - fishActions, runs, chats / 5.0, places.size(), storyActions, casino, shops };
            double total = java.util.Arrays.stream(raw).sum();
            double[] out = new double[raw.length];
            for (int i = 0; i < raw.length; i++) out[i] = total == 0 ? 1.0 / raw.length : raw[i] / total;
            return out;
        }

        double rawStat(String key) {
            return switch (key) {
                case "life" -> lifeActions;
                case "story" -> storyActions;
                case "minigame" -> games.values().stream().mapToLong(c -> c.count).sum();
                case "social" -> chats;
                case "explore" -> places.size();
                default -> 0;
            };
        }
    }

    private record Count(long count, long minutes) {}

    private static final class Aggregate {
        long users;
        long count;
        long minutes;
        void add(Count value) { users++; count += value.count; minutes += value.minutes; }
    }
}
