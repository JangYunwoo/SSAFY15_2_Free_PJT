package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 에이전트 채팅 차례 · 관계 (2026-11-07, docs/designs/agent-chat-relations.md).
 *
 * <ul>
 *   <li>답변권: 사람 메시지 하나에는 에이전트 한 명만 답한다 ({@code agent_chat_claims} 의 메시지 키가 먼저 들어간 쪽)</li>
 *   <li>빈도: 먼저 말 걸기 에이전트당 60분 1회 · 같은 사람에게 6시간 1회 · 같은 호출자 30초 1회 · 섬 전체 짧은 구간 예산</li>
 *   <li>관계: 친구 원장(friendships) · 대화 상태 · 신고 기록으로만 판단 — 실행기 기억으로 친한 사이를 정하지 않는다</li>
 * </ul>
 * 숫자는 {@code app.agents.chat.*} 설정으로 운영에서 바꾼다.
 */
@Service
public class AgentChatTurns {

    public record Limits(Duration opener, Duration openerPerPerson, Duration callerCooldown, Duration globalWindow, int globalMax,
            Duration dedupe) {
    }

    /** 관계와 말투: tone = casual(반말 허용) · polite(존댓말) · none(답하지 않음) */
    public record Relation(String relation, String tone) {
    }

    /** speakerId · targetId: 섬 공개 번호 또는 플레이어 UUID (있으면 닉네임보다 먼저) */
    public record ClaimRequest(String kind, String messageId, String speaker, String text, String target, String speakerId, String targetId) {
        public ClaimRequest(String kind, String messageId, String speaker, String text, String target) {
            this(kind, messageId, speaker, text, target, null, null);
        }
    }

    private AgentCounterparts counterparts;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void counterparts(AgentCounterparts counterparts) {
        this.counterparts = counterparts;
    }

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final Limits limits;
    private Clock clock = Clock.systemUTC();

    public AgentChatTurns(JdbcClient db, AgentAccounts accounts,
            @Value("${app.agents.chat.opener-minutes:60}") long openerMinutes,
            @Value("${app.agents.chat.opener-per-person-hours:6}") long openerPerPersonHours,
            @Value("${app.agents.chat.caller-cooldown-seconds:30}") long callerCooldownSeconds,
            @Value("${app.agents.chat.global-window-seconds:60}") long globalWindowSeconds,
            @Value("${app.agents.chat.global-max:4}") int globalMax,
            @Value("${app.agents.chat.dedupe-hours:2}") long dedupeHours) {
        this.db = db;
        this.accounts = accounts;
        this.limits = new Limits(Duration.ofMinutes(openerMinutes), Duration.ofHours(openerPerPersonHours), Duration.ofSeconds(callerCooldownSeconds),
                Duration.ofSeconds(globalWindowSeconds), globalMax, Duration.ofHours(dedupeHours));
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public Limits limits() {
        return limits;
    }

    /** 친구 원장 · 대화 상태 · 신고로 관계와 말투를 정한다. counterpart 가 없으면(모르는 이름) 낯선 사람 */
    public Relation relation(UUID agentId, UUID counterpart, boolean theyUseCasual) {
        if (counterpart == null) return new Relation("stranger", "polite");
        boolean reported = db.sql("""
                SELECT EXISTS(SELECT 1 FROM player_reports WHERE reporter_player_id=? AND target_player_id=? AND created_at > ?)
                """).params(counterpart, agentId, Timestamp.from(clock.instant().minus(Duration.ofDays(30)))).query(Boolean.class).single();
        if (reported) return new Relation("blocked", "none");
        boolean friend = db.sql("""
                SELECT EXISTS(SELECT 1 FROM friendships WHERE status='ACCEPTED' AND ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)))
                """).params(agentId, counterpart, counterpart, agentId).query(Boolean.class).single();
        if (friend) return new Relation("friend", "casual");
        long turns = db.sql("SELECT COALESCE(max(turn_count),0) FROM agent_conversation_state WHERE agent_player_id=? AND counterpart_player_id=?")
                .params(agentId, counterpart).query(Long.class).single();
        if (turns >= 3) return new Relation("acquaintance", theyUseCasual ? "casual" : "polite"); // 반말로 이어 온 사이면 반말 가능
        return new Relation("stranger", "polite");
    }

    public UUID playerByName(String nickname) {
        if (nickname == null || nickname.isBlank() || nickname.length() > 30) return null;
        return db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(nickname.strip()).query(UUID.class).optional().orElse(null);
    }

    /**
     * 말할 차례 얻기. reply: 사람 메시지 하나에 한 명 · 같은 호출자 30초 · 섬 전체 예산 · 차단 관계면 거절.
     * opener: 에이전트당 60분 · 같은 상대 6시간 · 섬 전체 예산. 돌려주는 값: granted · reason · relation · tone
     */
    public Map<String, Object> claim(UUID agentId, ClaimRequest req) {
        if (!accounts.isAgent(agentId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
        String kind = req == null || req.kind() == null ? "reply" : req.kind();
        if (!List.of("reply", "opener").contains(kind)) throw new ApiProblem(400, "INVALID_KIND", "kind 는 reply 또는 opener 입니다.");
        Instant now = clock.instant();
        boolean reply = "reply".equals(kind);
        UUID counterpart = counterparts != null ? counterparts.idOf(reply ? req.speakerId() : req.targetId(), reply ? req.speaker() : req.target())
                : playerByName(reply ? req.speaker() : req.target());
        Relation rel = relation(agentId, counterpart, false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("relation", rel.relation());
        out.put("tone", rel.tone());
        String reason = null;
        if ("none".equals(rel.tone())) reason = "BLOCKED";
        else if ("reply".equals(kind)) {
            if (req.text() == null && req.messageId() == null) throw new ApiProblem(400, "INVALID_MESSAGE", "messageId 나 text 가 필요합니다.");
            if (counterpart != null && recent(agentId, "reply", counterpart, limits.callerCooldown(), now)) reason = "CALLER_COOLDOWN";
        } else {
            if (recent(agentId, "opener", null, limits.opener(), now)) reason = "OPENER_COOLDOWN";
            else if (counterpart != null && recent(agentId, "opener", counterpart, limits.openerPerPerson(), now)) reason = "TARGET_COOLDOWN";
        }
        if (reason == null && globalCount(now) >= limits.globalMax()) reason = "GLOBAL_BUDGET";
        if (reason == null) {
            String key = "reply".equals(kind) ? replyKey(req) : "o:" + agentId + ":" + now.toEpochMilli();
            int inserted = db.sql("""
                    INSERT INTO agent_chat_claims(message_key,agent_player_id,kind,counterpart_player_id,claimed_at) VALUES (?,?,?,?,?)
                    ON CONFLICT (message_key) DO NOTHING
                    """).params(key, agentId, kind, counterpart, Timestamp.from(now)).update();
            if (inserted == 0) reason = "TAKEN"; // 다른 에이전트가 먼저 답변권을 가져감 (또는 같은 메시지 재전달)
        }
        db.sql("DELETE FROM agent_chat_claims WHERE claimed_at < ?").param(Timestamp.from(now.minus(Duration.ofDays(1)))).update();
        out.put("granted", reason == null);
        out.put("reason", reason);
        return out;
    }

    private boolean recent(UUID agentId, String kind, UUID counterpart, Duration window, Instant now) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM agent_chat_claims WHERE agent_player_id=? AND kind=? AND claimed_at > ?
                  AND (CAST(? AS uuid) IS NULL OR counterpart_player_id=CAST(? AS uuid)))
                """).params(agentId, kind, Timestamp.from(now.minus(window)), counterpart, counterpart).query(Boolean.class).single();
    }

    private long globalCount(Instant now) {
        return db.sql("SELECT count(*) FROM agent_chat_claims WHERE claimed_at > ?").param(Timestamp.from(now.minus(limits.globalWindow())))
                .query(Long.class).single();
    }

    /** 섬 메시지 id 가 있으면 그것, 없으면 보낸 사람 + 정규화 문장 + 분 단위 시각 */
    static String replyKey(ClaimRequest req) {
        if (req.messageId() != null && !req.messageId().isBlank()) return "r:" + AgentMind.clip(req.messageId().strip(), 100);
        String basis = (req.speaker() == null ? "" : req.speaker().strip()) + "|" + normalize(req.text());
        return "r:" + sha(basis).substring(0, 40);
    }

    /** 반복 판정용 정규화: 공백 · 문장부호 · ㅋㅎ 반복을 지운다 */
    static String normalize(String text) {
        if (text == null) return "";
        return text.toLowerCase(Locale.ROOT).replaceAll("[ㅋㅎ]{2,}", "ㅋ").replaceAll("[\\s.,!?~^…·]", "");
    }

    /** 최근 2시간 모든 에이전트가 보낸 말 (정규화 전 원문 · 에이전트 자신의 말만) */
    public List<String> recentAgentLines(Instant now) {
        return db.sql("""
                SELECT rendered_text FROM agent_utterance_usage WHERE rendered_text IS NOT NULL AND used_at > ? ORDER BY used_at DESC LIMIT 400
                """).param(Timestamp.from(now.minus(limits.dedupe()))).query(String.class).list();
    }

    /** 같은 문장이거나 정규화 뒤 아주 비슷하면 true */
    static boolean repeats(String reply, List<String> recent) {
        String n = normalize(reply);
        for (String r : recent) {
            String m = normalize(r);
            if (n.equals(m)) return true;
            if (n.length() >= 4 && m.length() >= 4 && AgentMemory.similarity(n, m) >= 0.8) return true;
        }
        return false;
    }

    private static String sha(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
