package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 기억 분리와 정확한 회상 (로드맵 5단계, docs/designs/agent-memory.md).
 *
 * <ul>
 *   <li>종류: fact(사실) · episode(사건) · relation(관계) · conversation(대화) · summary(AI 요약) · procedure(절차)</li>
 *   <li>출처: direct(직접 겪음) · claim(상대가 말함) · rumor(소문) · ai(AI 가 만든 요약 — 사실 아님)</li>
 *   <li>회상 점수 = 관련성 + 중요도 + 최근성 + 상대와의 관계 − 반복도</li>
 *   <li>정확한 사실은 원장에서 다시 읽고, 저장된 사실 기억은 원장과 다르면 stale 로 표시한다</li>
 *   <li>민감한 정보는 저장하지 않는다. 관리자는 기억 하나 · 특정 상대에 대한 기억 전부를 지울 수 있다</li>
 * </ul>
 */
@Service
public class AgentMemory {

    static final Set<String> KINDS = Set.of("fact", "episode", "relation", "conversation", "summary", "procedure");
    static final Set<String> ORIGINS = Set.of("direct", "claim", "rumor", "ai");
    static final Pattern SUBJECT = Pattern.compile("[a-z][a-z0-9_.:-]{0,79}");
    /** 전화 · 이메일 · 주민번호 · 카드 · 계좌 모양, 비밀번호 · 주소 같은 말 */
    static final List<Pattern> SENSITIVE = List.of(
            Pattern.compile("01[016789][-. ]?\\d{3,4}[-. ]?\\d{4}"),
            Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"),
            Pattern.compile("\\d{6}[- ]?[1-4]\\d{6}"),
            Pattern.compile("\\d{4}[- ]\\d{4}[- ]\\d{4}[- ]\\d{4}"),
            Pattern.compile("\\d{2,6}-\\d{2,6}-\\d{2,8}"),
            Pattern.compile("(비밀번호|비번|password|주민\\s*번호|계좌\\s*번호|카드\\s*번호|집\\s*주소|사는\\s*곳|전화\\s*번호|폰\\s*번호)", Pattern.CASE_INSENSITIVE));
    static final int MAX_CANDIDATES = 300;
    static final Duration RECALL_REPEAT_WINDOW = Duration.ofHours(24);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final AgentWorldState world;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentMemory(JdbcClient db, AgentAccounts accounts, AgentWorldState world, JsonMapper json) {
        this.db = db;
        this.accounts = accounts;
        this.world = world;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record MemoryRequest(String kind, String origin, String subject, String counterpartName, String content,
            Map<String, Object> facts, Integer importance, java.util.UUID sourceEventId) {
    }

    public record RecallRequest(String query, String counterpartName, List<String> kinds, Integer limit) {
    }

    // ---------- 저장 ----------

    public Map<String, Object> remember(UUID playerId, MemoryRequest req) {
        requireAgent(playerId);
        validate(req);
        if(req.subject().startsWith("conversation.profile."))
            throw new ApiProblem(400,"RESERVED_MEMORY","사용자가 직접 알려준 기억만 이 항목에 저장합니다.");
        if (sensitive(req.content()) || sensitive(req.subject())) {
            return Map.of("stored", false, "reason", "sensitive");
        }
        int importance = req.importance() == null ? 3 : req.importance();
        UUID counterpart = counterpart(req.counterpartName());
        Instant now = clock.instant();
        Instant expires = expiry(req.kind(), importance, now);
        String facts = json.writeValueAsString(req.facts() == null ? Map.of() : req.facts());
        if (facts.length() > 1000 || AgentWorldState.containsForbidden(req.facts() == null ? Map.of() : req.facts()))
            throw new ApiProblem(400, "INVALID_MEMORY", "facts 가 너무 크거나 추론 원문을 담고 있습니다.");
        Long id = db.sql("""
                INSERT INTO agent_memories(player_id,kind,origin,subject,counterpart_id,content,facts,importance,source_event_id,created_at,expires_at)
                VALUES (?,?,?,?,?,?,CAST(? AS jsonb),?,?,?,?)
                ON CONFLICT DO NOTHING RETURNING id
                """).params(playerId, req.kind(), req.origin(), req.subject(), counterpart, AgentMind.clip(req.content(), 300), facts,
                importance, req.sourceEventId(), Timestamp.from(now), expires == null ? null : Timestamp.from(expires))
                .query(Long.class).optional().orElse(null);
        db.sql("DELETE FROM agent_memories WHERE player_id=? AND expires_at IS NOT NULL AND expires_at < ?")
                .params(playerId, Timestamp.from(now)).update();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stored", id != null);
        out.put("id", id);
        out.put("expiresAt", expires);
        return out;
    }

    static void validate(MemoryRequest req) {
        if (req == null || req.kind() == null || !KINDS.contains(req.kind()) || req.origin() == null || !ORIGINS.contains(req.origin())
                || req.subject() == null || !SUBJECT.matcher(req.subject()).matches()
                || req.content() == null || req.content().isBlank() || req.content().length() > 300)
            throw new ApiProblem(400, "INVALID_MEMORY", "기억 형식이 올바르지 않습니다.");
        if ("summary".equals(req.kind()) != "ai".equals(req.origin()))
            throw new ApiProblem(400, "INVALID_MEMORY", "AI 요약은 summary 종류 · ai 출처로만 저장합니다.");
        if (req.importance() != null && (req.importance() < 1 || req.importance() > 10))
            throw new ApiProblem(400, "INVALID_MEMORY", "중요도는 1~10 입니다.");
    }

    static boolean sensitive(String text) {
        if (text == null) return false;
        return SENSITIVE.stream().anyMatch(p -> p.matcher(text).find());
    }

    /** Authenticated conversation only: identity comes from the session, never a nickname or model. */
    @org.springframework.transaction.annotation.Transactional
    public boolean profileClaim(UUID agent, UUID user, String slot, String value, UUID event) {
        return profileClaim(agent,user,slot,value,event,()->{});
    }

    @org.springframework.transaction.annotation.Transactional
    public boolean profileClaim(UUID agent, UUID user, String slot, String value, UUID event,Runnable authorize) {
        requireAgent(agent);
        if(!Set.of("name","address","preference").contains(slot) || value==null || value.isBlank() || value.length()>60 || sensitive(value)) return false;
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(agent).query(UUID.class).single();
        authorize.run();
        String subject="conversation.profile."+slot;
        db.sql("DELETE FROM agent_memories WHERE player_id=? AND counterpart_id=? AND subject=?")
                .params(agent,user,subject).update();
        db.sql("""
                INSERT INTO agent_memories(player_id,kind,origin,subject,counterpart_id,content,facts,importance,source_event_id,created_at,expires_at)
                VALUES (?,'relation','claim',?,?,?,CAST(? AS jsonb),5,?,?,NULL)
                """).params(agent,subject,user,value,json.writeValueAsString(Map.of("value",value,"source","user_statement")),event,Timestamp.from(clock.instant())).update();
        return true;
    }

    public String profileValue(UUID agent, UUID user, String slot) {
        if(!Set.of("name","address","preference").contains(slot))return null;
        return db.sql("""
                SELECT content FROM agent_memories WHERE player_id=? AND counterpart_id=? AND subject=?
                AND kind='relation' AND origin='claim' AND (expires_at IS NULL OR expires_at>?)
                ORDER BY created_at DESC,id DESC LIMIT 1
                """).params(agent,user,"conversation.profile."+slot,Timestamp.from(clock.instant())).query(String.class).optional().orElse(null);
    }

    @org.springframework.transaction.annotation.Transactional
    public void forgetProfile(UUID agent, UUID user, String slot) {
        forgetProfile(agent,user,slot,()->{});
    }

    @org.springframework.transaction.annotation.Transactional
    public void forgetProfile(UUID agent, UUID user, String slot,Runnable authorize) {
        requireAgent(agent);
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(agent).query(UUID.class).single();
        authorize.run();
        if("all".equals(slot)) { forgetCounterpart(agent,user); return; }
        if(!Set.of("name","address","preference").contains(slot))return;
        db.sql("DELETE FROM agent_memories WHERE player_id=? AND counterpart_id=? AND subject=?")
                .params(agent,user,"conversation.profile."+slot).update();
    }

    /** 사소한 대화는 빨리, 사건은 오래, 사실 · 관계 · 절차는 만료 없음 (사실은 회상 때 원장으로 다시 확인) */
    static Instant expiry(String kind, int importance, Instant now) {
        return switch (kind) {
            case "conversation" -> now.plus(importance <= 3 ? Duration.ofDays(3) : Duration.ofDays(14));
            case "summary" -> now.plus(Duration.ofDays(30));
            case "episode" -> now.plus(importance >= 7 ? Duration.ofDays(365) : Duration.ofDays(90));
            default -> null;
        };
    }

    private UUID counterpart(String nickname) {
        if (nickname == null || nickname.isBlank() || nickname.length() > 30) return null;
        return db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(nickname.strip()).query(UUID.class).optional().orElse(null);
    }

    // ---------- 회상 ----------

    record Memory(long id, String kind, String origin, String subject, UUID counterpart, String content, Map<String, Object> facts,
            int importance, Instant createdAt, Instant lastRecalledAt, int recallCount) {
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> recall(UUID playerId, RecallRequest req) {
        requireAgent(playerId);
        String query = req == null || req.query() == null ? "" : AgentMind.clip(req.query(), 200);
        int limit = req == null || req.limit() == null ? 5 : Math.max(1, Math.min(20, req.limit()));
        Set<String> kinds = req == null || req.kinds() == null || req.kinds().isEmpty() ? KINDS : new HashSet<>(req.kinds());
        UUID counterpart = counterpart(req == null ? null : req.counterpartName());
        Instant now = clock.instant();
        List<Memory> candidates = db.sql("""
                SELECT id,kind,origin,subject,counterpart_id,content,facts::text,importance,created_at,last_recalled_at,recall_count
                FROM agent_memories WHERE player_id=? AND subject NOT LIKE 'conversation.profile.%' AND (expires_at IS NULL OR expires_at > ?)
                ORDER BY (counterpart_id IS NOT DISTINCT FROM ?) DESC, created_at DESC LIMIT ?
                """).params(playerId, Timestamp.from(now), counterpart, MAX_CANDIDATES).query((rs, i) -> new Memory(rs.getLong(1),
                rs.getString(2), rs.getString(3), rs.getString(4), rs.getObject(5, UUID.class), rs.getString(6),
                json.readValue(rs.getString(7), Map.class), rs.getInt(8), rs.getTimestamp(9).toInstant(),
                rs.getTimestamp(10) == null ? null : rs.getTimestamp(10).toInstant(), rs.getInt(11))).list();
        long sharedWithCounterpart = counterpart == null ? 0 : candidates.stream().filter(m -> counterpart.equals(m.counterpart())).count();

        Map<String, Object> ledger = world.ledger(playerId);
        Map<String, Object> summary = AgentWorldState.summary(ledger);
        List<Map<String, Object>> scored = new ArrayList<>();
        for (Memory m : candidates) {
            if (!kinds.contains(m.kind())) continue;
            double score = score(query, m, counterpart, sharedWithCounterpart, now);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", m.id());
            row.put("kind", m.kind());
            row.put("origin", m.origin());
            row.put("subject", m.subject());
            row.put("content", m.content());
            row.put("importance", m.importance());
            row.put("at", m.createdAt());
            row.put("score", AgentEvaluation.round(score));
            row.put("trust", trust(m, summary));
            scored.add(row);
        }
        scored.sort(Comparator.comparingDouble((Map<String, Object> r) -> ((Number) r.get("score")).doubleValue()).reversed());
        List<Map<String, Object>> top = scored.stream().limit(limit).toList();
        if (!top.isEmpty()) {
            db.sql("UPDATE agent_memories SET recall_count=recall_count+1, last_recalled_at=? WHERE player_id=? AND id = ANY(?)")
                    .params(Timestamp.from(now), playerId, top.stream().map(r -> (Long) r.get("id")).toArray(Long[]::new)).update();
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("memories", top);
        out.put("facts", ledger); // 정확한 사실은 저장된 글이 아니라 원장에서 지금 다시 읽은 값
        if (kinds.contains("procedure")) out.put("procedures", procedures(playerId, now));
        if (kinds.contains("episode")) out.put("verifiedEvents", factEvents(playerId));
        return out;
    }

    /** 관련성 0.4 + 중요도 0.2 + 최근성 0.2 + 상대와의 관계 0.2 − 반복도 (최대 0.3) */
    static double score(String query, Memory m, UUID counterpart, long sharedWithCounterpart, Instant now) {
        double relevance = similarity(query, m.subject() + " " + m.content());
        double importance = m.importance() / 10.0;
        double ageHours = Math.max(0, Duration.between(m.createdAt(), now).toMinutes() / 60.0);
        double recency = Math.exp(-ageHours / 72.0);
        double relationship = 0;
        if (counterpart != null && counterpart.equals(m.counterpart())) {
            relationship = Math.min(1.0, 0.6 + 0.1 * sharedWithCounterpart);
        }
        double repetition = 0;
        if (m.lastRecalledAt() != null && Duration.between(m.lastRecalledAt(), now).compareTo(RECALL_REPEAT_WINDOW) < 0) {
            repetition = Math.min(0.3, 0.1 + 0.05 * m.recallCount());
        }
        return 0.4 * relevance + 0.2 * importance + 0.2 * recency + 0.2 * relationship - repetition;
    }

    /** 글자 두 개 묶음(bigram) 겹침 비율. 한국어 조사 · 띄어쓰기에 덜 민감하다 */
    static double similarity(String a, String b) {
        Set<String> x = bigrams(a), y = bigrams(b);
        if (x.isEmpty() || y.isEmpty()) return 0;
        long shared = x.stream().filter(y::contains).count();
        return (double) shared / Math.min(x.size(), y.size());
    }

    static Set<String> bigrams(String s) {
        Set<String> out = new HashSet<>();
        if (s == null) return out;
        String t = s.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
        for (String word : t.split(" ")) {
            if (word.length() == 1) out.add(word);
            for (int i = 0; i + 2 <= word.length(); i++) out.add(word.substring(i, i + 2));
        }
        return out;
    }

    /**
     * 믿어도 되는 정도: 사실 기억은 원장과 비교해 verified / stale, AI 요약은 interpretation, 상대 말은 claim, 소문은 rumor.
     */
    static String trust(Memory m, Map<String, Object> summary) {
        if ("ai".equals(m.origin())) return "interpretation";
        if ("rumor".equals(m.origin())) return "rumor";
        if ("claim".equals(m.origin())) return "claim";
        if ("fact".equals(m.kind()) && !m.facts().isEmpty()) {
            for (var e : m.facts().entrySet()) {
                Object current = summary.get(e.getKey());
                if (current == null || !(e.getValue() instanceof Number n) || ((Number) current).longValue() != n.longValue()) return "stale";
            }
            return "verified";
        }
        return "direct";
    }

    /** 절차 기억: 활동별 성공 · 실패 경험 (최근 14일 행동 기록에서 계산) */
    List<Map<String, Object>> procedures(UUID playerId, Instant now) {
        return db.sql("""
                SELECT activity, count(*) FILTER (WHERE status='DONE') AS done, count(*) FILTER (WHERE status='FAILED') AS failed,
                       mode() WITHIN GROUP (ORDER BY failure_code) FILTER (WHERE status='FAILED') AS common_failure,
                       coalesce(avg(coins) FILTER (WHERE status='DONE'),0) AS avg_coins
                FROM agent_action_runs WHERE player_id=? AND selected_at >= ? GROUP BY activity ORDER BY activity
                """).params(playerId, Timestamp.from(now.minus(Duration.ofDays(14)))).query((rs, i) -> {
            Map<String, Object> p = new LinkedHashMap<>();
            long done = rs.getLong("done"), failed = rs.getLong("failed");
            p.put("activity", rs.getString("activity"));
            p.put("done", done);
            p.put("failed", failed);
            p.put("successRate", done + failed == 0 ? null : AgentEvaluation.round((double) done / (done + failed)));
            p.put("commonFailure", rs.getString("common_failure"));
            p.put("avgCoins", Math.round(rs.getDouble("avg_coins")));
            return p;
        }).list();
    }

    /** 사건 기억 중 서버가 확인한 것 (2단계 server/fact 이벤트) */
    List<Map<String, Object>> factEvents(UUID playerId) {
        return world.recentEvents(playerId, 50).stream().filter(e -> "fact".equals(e.get("trust"))).limit(10).toList();
    }

    // ---------- 관리자 ----------

    public Map<String, Object> list(UUID playerId, int limit) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        int n = Math.max(1, Math.min(200, limit));
        return Map.of("memories", db.sql("""
                SELECT m.id,m.kind,m.origin,m.subject,p.nickname,m.content,m.importance,m.created_at,m.expires_at,m.recall_count
                FROM agent_memories m LEFT JOIN players p ON p.id=m.counterpart_id
                WHERE m.player_id=? ORDER BY m.created_at DESC LIMIT ?
                """).params(playerId, n).query((rs, i) -> {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("id", rs.getLong(1));
            r.put("kind", rs.getString(2));
            r.put("origin", rs.getString(3));
            r.put("subject", rs.getString(4));
            r.put("counterpart", rs.getString(5));
            r.put("content", rs.getString(6));
            r.put("importance", rs.getInt(7));
            r.put("at", rs.getTimestamp(8).toInstant());
            Timestamp exp = rs.getTimestamp(9);
            r.put("expiresAt", exp == null ? null : exp.toInstant());
            r.put("recalls", rs.getInt(10));
            return r;
        }).list());
    }

    public Map<String, Object> forget(UUID playerId, long memoryId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        int n = db.sql("DELETE FROM agent_memories WHERE player_id=? AND id=?").params(playerId, memoryId).update();
        if (n == 0) throw new ApiProblem(404, "NOT_FOUND", "기억이 없습니다.");
        return Map.of("deleted", n);
    }

    /** 특정 상대에 대한 기억을 전부 지운다 (개인정보 · 요청 대응) */
    @org.springframework.transaction.annotation.Transactional
    public Map<String, Object> forgetCounterpart(UUID playerId, UUID counterpartId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(404, "NOT_FOUND", "에이전트가 아닙니다.");
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(playerId).query(UUID.class).single();
        int n = db.sql("DELETE FROM agent_memories WHERE player_id=? AND counterpart_id=?").params(playerId, counterpartId).update();
        return Map.of("deleted", n);
    }

    /** 채팅 답장용: 상대 · 받은 말과 관련된 기억 몇 줄 (출처 표시 포함, 회상 횟수는 올린다) */
    @SuppressWarnings("unchecked")
    public List<String> linesFor(UUID playerId, String speaker, String message) {
        try {
            Map<String, Object> r = recall(playerId, new RecallRequest(message, speaker,
                    List.of("episode", "relation", "conversation", "summary", "fact"), 3));
            List<String> out = new ArrayList<>();
            for (Map<String, Object> m : (List<Map<String, Object>>) r.get("memories")) {
                String label = switch (String.valueOf(m.get("trust"))) {
                    case "interpretation" -> "AI 요약(사실 아님)";
                    case "claim" -> "상대가 한 말";
                    case "rumor" -> "소문";
                    case "stale" -> "예전 사실(지금은 다름)";
                    default -> "직접 겪음";
                };
                out.add(label + ": " + AgentMind.clip(String.valueOf(m.get("content")), 80));
            }
            return out;
        } catch (RuntimeException e) {
            return List.of();
        }
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
