package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트가 보는 통합 세계 상태와 이벤트 공통 형식 (로드맵 2단계, docs/designs/agent-world-state.md).
 *
 * <ul>
 *   <li>원장 요약 {@link #ledger}: 돈 · 부채 · 집 · 차 · 옷 · 가구 · 물고기 · 친구 · 퀘스트 · 메인스토리 · 미니게임 기록. 서버가 보장하는 사실이다.</li>
 *   <li>실행기 상태 {@code agent_runtime_state}: 위치 · 이동 수단 · 진행 중 행동 · 목표 · 계획 · 방해 이벤트. 실행기가 본 것이며 재시작 뒤 복원에 쓴다.</li>
 *   <li>이벤트 {@code agent_events}: eventId 로 한 번만 저장한다. 원장 요약이 바뀌면 서버가 server/fact 이벤트를 만든다.</li>
 * </ul>
 */
@Service
public class AgentWorldState {

    static final Pattern TYPE = Pattern.compile("[a-z][a-z0-9_.:-]{0,39}");
    static final Pattern RESULT = Pattern.compile("[a-z][a-z0-9_]{0,19}");
    static final int MAX_EVENTS = 50;
    static final int MAX_PAYLOAD = 4000;
    static final int MAX_STATE = 16_000;
    static final Duration FUTURE_SKEW = Duration.ofMinutes(5);
    static final Duration OLDEST = Duration.ofDays(7);
    static final Duration KEEP = Duration.ofDays(30);
    static final long BIG_COIN_CHANGE = 1000;
    /** LLM 추론 원문은 저장하지 않는다 */
    static final Set<String> FORBIDDEN_KEYS = Set.of("reasoning", "thought", "thoughts", "prompt", "raw", "rawtext",
            "chainofthought", "cot", "systemprompt");

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final JsonMapper json;
    private final AgentAiGate gate;
    private final AgentLeases leases;
    private Clock clock = Clock.systemUTC();

    public AgentWorldState(JdbcClient db, AgentAccounts accounts, JsonMapper json, AgentAiGate gate, AgentLeases leases) {
        this.db = db;
        this.accounts = accounts;
        this.json = json;
        this.gate = gate;
        this.leases = leases;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record Event(UUID eventId, String type, String occurredAt, String source, List<String> participants, String place,
            Map<String, Object> payload, String result, UUID correlationId) {
    }

    public record EventBatch(List<Event> events) {
    }

    /** fencingToken: lease token (선택). 인계된 뒤의 오래된 실행기 저장은 409 STALE_LEASE */
    public record RuntimeRequest(Long version, Map<String, Object> state, Long fencingToken) {
        public RuntimeRequest(Long version, Map<String, Object> state) {
            this(version, state, null);
        }
    }

    // ---------- 이벤트 ----------

    @Transactional
    public Map<String, Object> record(UUID playerId, EventBatch req) {
        requireAgent(playerId);
        if (req == null || req.events() == null || req.events().isEmpty() || req.events().size() > MAX_EVENTS)
            throw new ApiProblem(400, "INVALID_EVENTS", "이벤트는 1~50개입니다.");
        Instant now = clock.instant();
        int accepted = 0, duplicates = 0;
        for (Event e : req.events()) {
            Valid v = validate(e, now);
            int n = db.sql("""
                    INSERT INTO agent_events(event_id,player_id,type,occurred_at,received_at,source,trust,participants,place,payload,result,correlation_id)
                    VALUES (?,?,?,?,?,?,?,CAST(? AS jsonb),?,CAST(? AS jsonb),?,?)
                    ON CONFLICT (event_id) DO NOTHING
                    """).params(e.eventId(), playerId, e.type(), Timestamp.from(v.at()), Timestamp.from(now), e.source(),
                    trustOf(e.source()), json.writeValueAsString(v.participants()), AgentMind.clip(e.place(), 80), v.payload(),
                    e.result(), e.correlationId()).update();
            if (n == 1) accepted++;
            else duplicates++;
        }
        db.sql("DELETE FROM agent_events WHERE player_id=? AND occurred_at < ?").params(playerId, Timestamp.from(now.minus(KEEP))).update();
        return Map.of("accepted", accepted, "duplicates", duplicates);
    }

    record Valid(Instant at, List<String> participants, String payload) {
    }

    Valid validate(Event e, Instant now) {
        if (e == null || e.eventId() == null || e.type() == null || !TYPE.matcher(e.type()).matches())
            throw new ApiProblem(400, "INVALID_EVENT", "이벤트 id · type 형식이 올바르지 않습니다.");
        if (!"runner".equals(e.source()) && !"ai".equals(e.source()))
            throw new ApiProblem(400, "INVALID_EVENT_SOURCE", "실행기는 runner · ai 이벤트만 보낼 수 있습니다. 사실(server)은 서버가 원장에서 만듭니다.");
        if (e.result() != null && !RESULT.matcher(e.result()).matches())
            throw new ApiProblem(400, "INVALID_EVENT", "result 형식이 올바르지 않습니다.");
        Instant at = now;
        if (e.occurredAt() != null) {
            try {
                at = Instant.parse(e.occurredAt());
            } catch (DateTimeParseException ex) {
                throw new ApiProblem(400, "INVALID_EVENT", "occurredAt 은 ISO-8601 입니다.");
            }
            if (at.isAfter(now.plus(FUTURE_SKEW)) || at.isBefore(now.minus(OLDEST)))
                throw new ApiProblem(400, "INVALID_EVENT_TIME", "이벤트 시각이 너무 미래이거나 오래됐습니다.");
        }
        List<String> participants = e.participants() == null ? List.of() : e.participants();
        if (participants.size() > 10 || participants.stream().anyMatch(p -> p == null || p.isBlank() || p.length() > 40))
            throw new ApiProblem(400, "INVALID_EVENT", "참여자는 10명 이하, 각 40자 이하입니다.");
        Map<String, Object> payload = e.payload() == null ? Map.of() : e.payload();
        if (containsForbidden(payload))
            throw new ApiProblem(400, "REASONING_NOT_STORED", "AI 추론 원문은 저장하지 않습니다.");
        String raw = json.writeValueAsString(payload);
        if (raw.length() > MAX_PAYLOAD) throw new ApiProblem(400, "INVALID_EVENT", "payload 가 너무 큽니다.");
        return new Valid(at, participants.stream().map(String::strip).toList(), raw);
    }

    static boolean containsForbidden(Object value) {
        if (value instanceof Map<?, ?> m) {
            for (var entry : m.entrySet()) {
                String key = String.valueOf(entry.getKey()).toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
                if (FORBIDDEN_KEYS.contains(key) || containsForbidden(entry.getValue())) return true;
            }
        } else if (value instanceof List<?> l) {
            for (Object o : l) if (containsForbidden(o)) return true;
        }
        return false;
    }

    static String trustOf(String source) {
        return switch (source) {
            case "server" -> "fact";
            case "ai" -> "interpretation";
            default -> "observation";
        };
    }

    public List<Map<String, Object>> recentEvents(UUID playerId, int limit) {
        int n = Math.max(1, Math.min(200, limit));
        return db.sql("""
                SELECT event_id,type,occurred_at,source,trust,participants::text,place,payload::text,result,correlation_id
                FROM agent_events WHERE player_id=? ORDER BY occurred_at DESC, received_at DESC LIMIT ?
                """).params(playerId, n).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("eventId", rs.getObject(1, UUID.class));
            m.put("type", rs.getString(2));
            m.put("occurredAt", rs.getTimestamp(3).toInstant());
            m.put("source", rs.getString(4));
            m.put("trust", rs.getString(5));
            m.put("participants", json.readTree(rs.getString(6)));
            m.put("place", rs.getString(7));
            m.put("payload", json.readTree(rs.getString(8)));
            m.put("result", rs.getString(9));
            m.put("correlationId", rs.getObject(10, UUID.class));
            return m;
        }).list();
    }

    // ---------- 원장 요약 (서버가 보장하는 사실) ----------

    /** 섹션마다 따로 읽는다. 하나가 실패해도 나머지는 보인다 ({ error } 로 표시). */
    public Map<String, Object> ledger(UUID playerId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("money", section(() -> Map.of("coins",
                db.sql("SELECT coin_balance FROM players WHERE id=?").param(playerId).query(Long.class).optional().orElse(0L))));
        out.put("debt", section(() -> db.sql("""
                SELECT count(*) AS n, coalesce(sum(principal_left + interest_left),0) AS owed, min(due_at) AS next_due
                FROM loans WHERE player_id=? AND status IN ('ACTIVE','OVERDUE')
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("loans", rs.getLong("n"));
            m.put("owed", rs.getLong("owed"));
            Timestamp due = rs.getTimestamp("next_due");
            m.put("nextDueAt", due == null ? null : due.toInstant());
            return m;
        }).single()));
        out.put("assets", section(() -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("homes", db.sql("""
                    SELECT count(*) FROM owned_assets WHERE owner_player_id=? AND asset_type='PROPERTY' AND lifecycle_status='ACTIVE'
                    """).param(playerId).query(Long.class).single());
            // 사는 집(HOME · APARTMENT · OFFICETEL)만. 텃밭 · 차고 · 가게 · 토지는 homes 에만 (AI 시민 3B · 4단계: 목표 long.home 완료 판정)
            m.put("residentialHomes", db.sql("""
                    SELECT count(*) FROM owned_assets oa
                    JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                    JOIN property_parcels pp ON pp.id=pi.parcel_id
                    WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                      AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
                    """).param(playerId).query(Long.class).single());
            m.put("vehicles", db.sql("SELECT count(*) FROM player_vehicle_models WHERE player_id=?").param(playerId).query(Long.class).single());
            m.put("cosmetics", db.sql("SELECT coalesce(sum(quantity),0) FROM customization_stock WHERE player_id=?").param(playerId)
                    .query(Long.class).single());
            Map<String, Object> custom = db.sql("""
                    SELECT (SELECT count(*) FROM jsonb_object_keys(equipped)) AS slots,
                           CASE WHEN jsonb_typeof(house)='array' THEN jsonb_array_length(house) ELSE 0 END AS furniture
                    FROM player_customization WHERE player_id=?
                    """).param(playerId).query((rs, i) -> Map.<String, Object>of("equippedSlots", rs.getLong(1), "furniture", rs.getLong(2)))
                    .optional().orElse(Map.of("equippedSlots", 0L, "furniture", 0L));
            m.putAll(custom);
            return m;
        }));
        out.put("fish", section(() -> Map.of("owned", db.sql(
                "SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND status='OWNED'").param(playerId).query(Long.class).single())));
        out.put("friends", section(() -> {
            List<String> names = db.sql("""
                    SELECT p.nickname FROM friendships f
                    JOIN players p ON p.id = CASE WHEN f.requester_id=? THEN f.addressee_id ELSE f.requester_id END
                    WHERE f.status='ACCEPTED' AND (f.requester_id=? OR f.addressee_id=?)
                    ORDER BY f.accepted_at DESC LIMIT 20
                    """).params(playerId, playerId, playerId).query(String.class).list();
            long count = db.sql("""
                    SELECT count(*) FROM friendships WHERE status='ACCEPTED' AND (requester_id=? OR addressee_id=?)
                    """).params(playerId, playerId).query(Long.class).single();
            return Map.of("count", count, "names", names);
        }));
        out.put("quests", section(() -> db.sql("""
                SELECT count(*) FILTER (WHERE status IN ('ACCEPTED','IN_PROGRESS')) AS active,
                       count(*) FILTER (WHERE status='READY_TO_CLAIM') AS ready,
                       count(*) FILTER (WHERE status='CLAIMED') AS claimed
                FROM quest_runs WHERE player_id=?
                """).param(playerId).query((rs, i) -> Map.<String, Object>of("active", rs.getLong(1), "ready", rs.getLong(2),
                "claimed", rs.getLong(3))).single()));
        out.put("story", section(() -> {
            Map<String, Object> m = new LinkedHashMap<>();
            db.sql("SELECT current_chapter,current_step,status FROM main_story_progress WHERE player_id=?").param(playerId)
                    .query((rs, i) -> {
                        m.put("chapter", rs.getInt(1));
                        m.put("step", rs.getString(2));
                        m.put("status", rs.getString(3));
                        return 1;
                    }).optional();
            m.put("act", db.sql("SELECT act FROM main_story_campaign WHERE player_id=?").param(playerId).query(String.class)
                    .optional().orElse(null));
            return m;
        }));
        out.put("minigames", section(() -> Map.of("games", db.sql("""
                SELECT game_id, count(*) AS plays, max(score) AS best, max(submitted_at) AS last_at
                FROM minigame_runs WHERE player_id=? AND status='ACCEPTED' GROUP BY game_id ORDER BY plays DESC LIMIT 20
                """).param(playerId).query((rs, i) -> {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("game", rs.getString(1));
            g.put("plays", rs.getLong(2));
            g.put("best", rs.getObject(3) == null ? null : rs.getLong(3));
            Timestamp last = rs.getTimestamp(4);
            g.put("lastAt", last == null ? null : last.toInstant());
            return g;
        }).list())));
        return out;
    }

    private static Map<String, Object> section(Supplier<Map<String, Object>> read) {
        try {
            return read.get();
        } catch (RuntimeException e) {
            return Map.of("error", "unavailable");
        }
    }

    /** 원장 요약에서 사건으로 남길 만한 숫자만 뽑는다 (비교 · 이벤트 만들기용) */
    @SuppressWarnings("unchecked")
    static Map<String, Object> summary(Map<String, Object> ledger) {
        Map<String, Object> s = new LinkedHashMap<>();
        Map<String, Object> money = (Map<String, Object>) ledger.getOrDefault("money", Map.of());
        Map<String, Object> debt = (Map<String, Object>) ledger.getOrDefault("debt", Map.of());
        Map<String, Object> assets = (Map<String, Object>) ledger.getOrDefault("assets", Map.of());
        Map<String, Object> friends = (Map<String, Object>) ledger.getOrDefault("friends", Map.of());
        Map<String, Object> quests = (Map<String, Object>) ledger.getOrDefault("quests", Map.of());
        Map<String, Object> story = (Map<String, Object>) ledger.getOrDefault("story", Map.of());
        put(s, "coins", money.get("coins"));
        put(s, "loans", debt.get("loans"));
        put(s, "homes", assets.get("homes"));
        put(s, "residentialHomes", assets.get("residentialHomes"));
        put(s, "vehicles", assets.get("vehicles"));
        put(s, "furniture", assets.get("furniture"));
        put(s, "friends", friends.get("count"));
        put(s, "questsClaimed", quests.get("claimed"));
        if (story.get("step") != null || story.get("act") != null) {
            s.put("story", story.get("chapter") + ":" + story.get("step") + ":" + story.get("act"));
        }
        return s;
    }

    private static void put(Map<String, Object> s, String key, Object value) {
        if (value instanceof Number n) s.put(key, n.longValue());
    }

    /** 이전 요약과 비교해 서버 사실 이벤트를 만든다. 같은 변화는 같은 eventId 라 두 번 저장되지 않는다. */
    static List<Map<String, Object>> changes(Map<String, Object> before, Map<String, Object> after) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (before == null || before.isEmpty()) return out; // 처음 보는 상태는 기준선만 남긴다
        for (String key : List.of("homes", "vehicles", "furniture", "loans", "friends", "questsClaimed", "coins")) {
            Object b = before.get(key), a = after.get(key);
            if (!(b instanceof Number bn) || !(a instanceof Number an) || bn.longValue() == an.longValue()) continue;
            long delta = an.longValue() - bn.longValue();
            if ("coins".equals(key) && Math.abs(delta) < BIG_COIN_CHANGE) continue;
            String type = switch (key) {
                case "homes", "vehicles", "furniture" -> delta > 0 ? "asset.acquired" : "asset.lost";
                case "loans" -> "debt.changed";
                case "friends" -> delta > 0 ? "friend.added" : "friend.removed";
                case "questsClaimed" -> "quest.claimed";
                default -> "coins.changed";
            };
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("type", type);
            e.put("key", key);
            e.put("from", bn.longValue());
            e.put("to", an.longValue());
            out.add(e);
        }
        if (!Objects.equals(before.get("story"), after.get("story")) && after.get("story") != null) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("type", "story.advanced");
            e.put("key", "story");
            e.put("from", before.get("story"));
            e.put("to", after.get("story"));
            out.add(e);
        }
        return out;
    }

    // ---------- 통합 세계 상태 ----------

    /**
     * 실행기용: 원장 사실 + 실행기 마지막 상태 + 최근 이벤트. 원장이 바뀌었으면 server/fact 이벤트를 남긴다.
     * 트랜잭션으로 묶지 않는다: 원장 섹션 하나가 실패해도(PostgreSQL 은 실패한 트랜잭션의 다음 문장을 막는다) 나머지를 읽어야 한다.
     * 이벤트는 eventId 로 멱등이라 따로 저장돼도 안전하다.
     */
    public Map<String, Object> worldState(UUID playerId) {
        requireAgent(playerId);
        return assemble(playerId, true);
    }

    /** 관리자 열람용: 이벤트를 만들지 않는다 */
    public Map<String, Object> adminWorldState(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        return assemble(playerId, false);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> assemble(UUID playerId, boolean emit) {
        Instant now = clock.instant();
        Map<String, Object> ledger = ledger(playerId);
        Map<String, Object> summary = summary(ledger);
        Map<String, Object> runtime = runtime(playerId);
        if (emit) {
            Map<String, Object> before = (Map<String, Object>) runtime.getOrDefault("ledger", Map.of());
            for (Map<String, Object> change : changes(before, summary)) {
                UUID id = UUID.nameUUIDFromBytes((playerId + "|" + change.get("key") + "|" + change.get("from") + "|" + change.get("to"))
                        .getBytes(StandardCharsets.UTF_8));
                db.sql("""
                        INSERT INTO agent_events(event_id,player_id,type,occurred_at,source,trust,payload)
                        VALUES (?,?,?,?, 'server','fact', CAST(? AS jsonb)) ON CONFLICT (event_id) DO NOTHING
                        """).params(id, playerId, change.get("type"), Timestamp.from(now),
                        json.writeValueAsString(Map.of("key", change.get("key"), "from", String.valueOf(change.get("from")),
                                "to", String.valueOf(change.get("to"))))).update();
            }
            long beforeVersion = ((Number) runtime.getOrDefault("ledgerVersion", 0L)).longValue();
            long ledgerVersion = refreshLedger(playerId, summary, now);
            runtime.put("ledgerVersion", ledgerVersion);
            if (ledgerVersion != beforeVersion) {
                runtime.put("worldVersion", ((Number) runtime.getOrDefault("worldVersion", 0L)).longValue() + 1);
                if (gate != null) gate.invalidate(playerId); // 돈 · 소유권이 바뀌었으니 옛 판단 캐시를 버린다
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", now);
        out.put("facts", ledger);                       // 서버가 원장에서 확인한 사실
        out.put("runner", runtime.get("state"));        // 실행기가 마지막으로 확정한 상태 (본 것)
        out.put("runnerVersion", runtime.get("version"));
        out.put("runnerUpdatedAt", runtime.get("updatedAt"));
        out.put("version", runtime.get("worldVersion"));         // 원장 · 실행기 상태가 바뀔 때마다 1씩 는다
        out.put("ledgerVersion", runtime.get("ledgerVersion"));  // 원장 요약이 바뀔 때마다 1씩 는다
        out.put("recentEvents", recentEvents(playerId, 20));
        return out;
    }

    // ---------- 실행기 상태 (재시작 복원) ----------

    public Map<String, Object> runtime(UUID playerId) {
        return db.sql("SELECT version, state::text, ledger::text, updated_at, world_version, ledger_version FROM agent_runtime_state WHERE player_id=?")
                .param(playerId).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("version", rs.getLong(1));
                    m.put("state", json.readValue(rs.getString(2), Map.class));
                    m.put("ledger", json.readValue(rs.getString(3), Map.class));
                    m.put("updatedAt", rs.getTimestamp(4).toInstant());
                    m.put("worldVersion", rs.getLong(5));
                    m.put("ledgerVersion", rs.getLong(6));
                    return m;
                }).optional().orElseGet(() -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("version", 0L);
                    m.put("state", Map.of());
                    m.put("ledger", Map.of());
                    m.put("updatedAt", null);
                    m.put("worldVersion", 0L);
                    m.put("ledgerVersion", 0L);
                    return m;
                });
    }

    /**
     * 원장 요약을 저장하고, 바뀌었으면 ledger_version · world_version 을 1 올린다 (jsonb 비교라 숫자 형식 차이는 무시).
     * @return 저장 뒤 ledger_version
     */
    long refreshLedger(UUID playerId, Map<String, Object> summary, Instant now) {
        return db.sql("""
                INSERT INTO agent_runtime_state(player_id, ledger, updated_at, ledger_version, world_version) VALUES (?, CAST(? AS jsonb), ?, 1, 1)
                ON CONFLICT (player_id) DO UPDATE SET ledger=EXCLUDED.ledger,
                  ledger_version = agent_runtime_state.ledger_version + CASE WHEN agent_runtime_state.ledger = EXCLUDED.ledger THEN 0 ELSE 1 END,
                  world_version = agent_runtime_state.world_version + CASE WHEN agent_runtime_state.ledger = EXCLUDED.ledger THEN 0 ELSE 1 END
                RETURNING ledger_version
                """).params(playerId, json.writeValueAsString(summary), Timestamp.from(now)).query(Long.class).single();
    }

    /** 실행 직전 검사용: 원장을 지금 다시 읽는다. 바뀐 것은 세계 상태 읽기와 똑같이 사실 이벤트로 남기고 버전을 올린다 */
    public Map<String, Object> freshLedger(UUID playerId) {
        requireAgent(playerId);
        Map<String, Object> ws = assemble(playerId, true);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ledger", ws.get("facts"));
        out.put("ledgerVersion", ws.get("ledgerVersion"));
        out.put("version", ws.get("version"));
        return out;
    }

    public Map<String, Object> myRuntime(UUID playerId) {
        requireAgent(playerId);
        Map<String, Object> r = runtime(playerId);
        r.remove("ledger");
        return r;
    }

    /** 더 새 version 만 저장한다 (재시작 직전에 늦게 도착한 옛 상태가 새 상태를 덮지 않게) */
    @Transactional
    public Map<String, Object> saveRuntime(UUID playerId, RuntimeRequest req) {
        requireAgent(playerId);
        if (req == null || req.version() == null || req.version() < 1 || req.state() == null)
            throw new ApiProblem(400, "INVALID_RUNTIME", "version(1 이상)과 state 가 필요합니다.");
        if (containsForbidden(req.state())) throw new ApiProblem(400, "REASONING_NOT_STORED", "AI 추론 원문은 저장하지 않습니다.");
        if (leases != null) leases.check(playerId, req.fencingToken());
        String raw = json.writeValueAsString(req.state());
        if (raw.length() > MAX_STATE) throw new ApiProblem(400, "INVALID_RUNTIME", "상태가 너무 큽니다.");
        Timestamp now = Timestamp.from(clock.instant());
        int n = db.sql("""
                INSERT INTO agent_runtime_state(player_id,version,state,updated_at,world_version) VALUES (?,?,CAST(? AS jsonb),?,1)
                ON CONFLICT (player_id) DO UPDATE SET version=EXCLUDED.version, state=EXCLUDED.state, updated_at=EXCLUDED.updated_at,
                  world_version=agent_runtime_state.world_version + 1
                WHERE agent_runtime_state.version < EXCLUDED.version
                """).params(playerId, req.version(), raw, now).update();
        long current = db.sql("SELECT version FROM agent_runtime_state WHERE player_id=?").param(playerId).query(Long.class).single();
        return Map.of("saved", n == 1, "version", current);
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
