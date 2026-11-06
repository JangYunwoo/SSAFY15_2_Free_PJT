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
                SELECT player_id, count(*) AS actions FROM coin_transactions
                 WHERE created_at >= ? AND NOT (player_id = ANY (?::uuid[]))
                   AND reason_type IN ('FISH_SALE','FARM_CROP_SELL','FARM_SEED_BUY','FARM_EXPAND','FARM_FERTILIZER_BUY')
                 GROUP BY player_id
                """).params(Timestamp.from(since), excludedIds).query((rs, i) -> {
            Profile p = profiles.get(rs.getObject("player_id", UUID.class));
            if (p != null) p.lifeActions = rs.getLong("actions");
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
