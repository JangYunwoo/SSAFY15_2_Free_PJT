package com.ssafy.seoulisland.admin.report;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandChatLog;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * 게임 안 주민 신고 (server-scale-and-admin F-2 · admin-console §4).
 *
 * <ul>
 *   <li>회원만 (세션 필요), 자기 자신은 안 됨, 대상도 회원만 (손님은 섬 공개 번호가 g… 라 못 찾음)</li>
 *   <li>시간당 {@value #PER_HOUR}건 — DB 의 최근 1시간 새 신고 수 (재시작해도 유지, 플레이어 행 잠금으로 동시 요청도 정확)</li>
 *   <li>같은 사람을 {@value #MERGE_MINUTES}분 안에 다시 신고하면 새 줄 대신 앞 신고에 합친다 (증거는 새로 복사, 수에 안 셈)</li>
 *   <li>증거는 서버가 만든다: {@link IslandChatLog} 에서 대상의 최근 줄 + 신고자가 있던 곳의 최근 2분 대화.
 *       제3자는 주민A · 주민B 로 바꿔 저장. 클라이언트가 보낸 증거는 받지 않는다</li>
 * </ul>
 */
@Service
public class PlayerReportService {

    static final int PER_HOUR = 10;
    static final int MERGE_MINUTES = 10;
    static final int NOTE_MAX = 300;
    static final long CONTEXT_MS = 2 * 60_000;
    static final int CONTEXT_MAX = 40;
    /** 욕설 · 도배 · 사기 · 부적절한 그림/이름 · 기타 */
    public static final Set<String> REASONS = Set.of("ABUSE", "SPAM", "SCAM", "INAPPROPRIATE", "OTHER");

    private final JdbcClient db;
    private final JsonMapper json;
    private final Island island;
    private final IslandChatLog chatLog;

    public PlayerReportService(JdbcClient db, JsonMapper json, Island island, IslandChatLog chatLog) {
        this.db = db;
        this.json = json;
        this.island = island;
        this.chatLog = chatLog;
    }

    /**
     * targetPublicId(섬 공개 번호 m…) 또는 targetPlayerId 중 하나. messageAt 은 채팅 줄에서 신고할 때 그 줄의 서버 시각(선택) —
     * 글 내용은 받지 않고, 서버 버퍼에서 같은 사람 · 같은 시각 줄을 찾았을 때만 증거로 쓴다
     */
    public record Submit(String targetPublicId, UUID targetPlayerId, String reason, String note, Long messageAt) {}

    @Transactional
    public Map<String, Object> submit(UUID reporter, Submit in) {
        if (in == null) {
            throw new ApiProblem(400, "INVALID_REQUEST", "신고할 주민과 까닭을 골라 주세요.");
        }
        String reason = in.reason() == null ? "" : in.reason().strip().toUpperCase();
        String note = in.note() == null ? "" : in.note().strip();
        if (!REASONS.contains(reason)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "신고 까닭을 골라 주세요.");
        }
        if (note.length() > NOTE_MAX) {
            throw new ApiProblem(400, "INVALID_REQUEST", "설명은 " + NOTE_MAX + "자까지 쓸 수 있어요.");
        }
        UUID target = resolveTarget(in);
        if (target.equals(reporter)) {
            throw new ApiProblem(409, "SELF_REPORT", "자기 자신은 신고할 수 없어요.");
        }
        // 같은 사람의 동시 요청을 줄 세워 한도 · 합치기를 정확히
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(reporter).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "로그인이 필요해요."));
        Map<String, Object> evidence = evidence(reporter, target, in.messageAt());
        String evidenceJson = json.writeValueAsString(evidence);
        String place = (String) ((Map<?, ?>) evidence.get("target")).get("place");

        UUID merged = db.sql("""
                SELECT id FROM player_reports
                 WHERE reporter_player_id = ? AND target_player_id = ? AND status = 'OPEN'
                   AND created_at > now() - make_interval(mins => ?)
                 ORDER BY created_at DESC LIMIT 1
                """).params(reporter, target, MERGE_MINUTES).query(UUID.class).optional().orElse(null);
        Map<String, Object> r = new LinkedHashMap<>();
        if (merged != null) {
            db.sql("""
                    UPDATE player_reports
                       SET repeat_count = repeat_count + 1, evidence = ?::jsonb, updated_at = now(),
                           place = COALESCE(?, place),
                           description = CASE WHEN ? = '' THEN description
                                              WHEN description = '' THEN ?
                                              ELSE left(description || ' / ' || ?, 300) END
                     WHERE id = ?
                    """).params(evidenceJson, place, note, note, note, merged).update();
            r.put("id", merged);
            r.put("merged", true);
            return r;
        }
        long recent = db.sql("SELECT count(*) FROM player_reports WHERE reporter_player_id = ? AND created_at > now() - interval '1 hour'")
                .param(reporter).query(Long.class).single();
        if (recent >= PER_HOUR) {
            throw new ApiProblem(429, "REPORT_RATE_LIMITED", "한 시간에 " + PER_HOUR + "번까지 신고할 수 있어요. 잠시 뒤에 다시 해 주세요.");
        }
        UUID id = UUID.randomUUID();
        db.sql("""
                INSERT INTO player_reports (id, reporter_player_id, target_player_id, type, description, evidence, place)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?)
                """).params(id, reporter, target, reason, note, evidenceJson, place).update();
        r.put("id", id);
        r.put("merged", false);
        return r;
    }

    private UUID resolveTarget(Submit in) {
        UUID target = in.targetPlayerId();
        if (target == null && in.targetPublicId() != null && !in.targetPublicId().isBlank()) {
            String pub = in.targetPublicId().strip();
            target = island.playerIdByPublicId(pub);
            if (target == null) {
                target = chatLog.playerIdByPublicId(pub); // 이미 나갔어도 최근에 말했으면
            }
        }
        if (target == null || !db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE id = ?)").param(target).query(Boolean.class).single()) {
            throw new ApiProblem(404, "TARGET_NOT_FOUND", "신고할 주민을 찾을 수 없어요. 로그인한 주민만 신고할 수 있어요.");
        }
        return target;
    }

    /** 신고 순간의 증거 (채팅은 이 복사본 말고는 어디에도 안 남는다) */
    Map<String, Object> evidence(UUID reporter, UUID target, Long messageAt) {
        long now = System.currentTimeMillis();
        List<IslandChatLog.Line> targetLines = chatLog.of(target, now);
        Map<String, Object> live = island.liveOf(target);
        Map<String, Object> reporterLive = island.liveOf(reporter);
        String targetPlace = live != null ? (String) live.get("place")
                : targetLines.isEmpty() ? null : targetLines.get(targetLines.size() - 1).place();
        // 신고자 주변 대화: 신고자가 지금 있는 곳(섬에 없으면 대상이 말한 곳)의 최근 2분
        String around = reporterLive != null ? (String) reporterLive.get("place") : targetPlace;
        List<IslandChatLog.Line> context = chatLog.around(around, now - CONTEXT_MS, CONTEXT_MAX);

        Map<String, Object> t = new LinkedHashMap<>();
        t.put("playerId", target);
        t.put("nickname", db.sql("SELECT nickname FROM players WHERE id = ?").param(target).query(String.class).single());
        t.put("publicId", island.publicIdOf(target));
        t.put("place", targetPlace);
        t.put("online", live != null);

        Map<String, Object> e = new LinkedHashMap<>();
        e.put("capturedAt", Instant.ofEpochMilli(now).toString());
        e.put("target", t);
        e.put("reporterPlace", reporterLive == null ? null : reporterLive.get("place"));
        List<Map<String, Object>> chat = new ArrayList<>();
        for (IslandChatLog.Line l : targetLines) {
            chat.add(line(l, "TARGET", (String) t.get("nickname")));
        }
        e.put("chat", chat);
        // 신고자가 고른 줄: 서버 버퍼의 대상 줄과 시각이 맞을 때만 (없으면 버퍼에 없다고만 남김)
        if (messageAt != null) {
            IslandChatLog.Line picked = targetLines.stream().filter(l -> l.at() == messageAt).findFirst().orElse(null);
            if (picked != null) {
                e.put("selected", line(picked, "TARGET", (String) t.get("nickname")));
            } else {
                e.put("selectedNote", "SELECTED_NOT_IN_BUFFER");
            }
        }
        // 채널 · 경기 번호: 클라이언트 값이 아니라 서버가 기록한 장소에서 (고른 줄 > 대상의 마지막 장소)
        String channelPlace = e.get("selected") instanceof Map<?, ?> sel ? (String) sel.get("place") : targetPlace;
        e.put("channel", channel(channelPlace));
        e.put("matchId", channelPlace != null && channelPlace.startsWith("battle:") ? channelPlace.substring(7) : null);
        // 맥락은 남기고 제3자 신원은 안 남김: 대상 · 신고자 말고는 주민A, 주민B …
        Map<UUID, String> aliases = new HashMap<>();
        List<Map<String, Object>> ctx = new ArrayList<>();
        e.put("contextPlace", around);
        for (IslandChatLog.Line l : context) {
            String who;
            String name;
            if (l.playerId().equals(target)) {
                who = "TARGET";
                name = (String) t.get("nickname");
            } else if (l.playerId().equals(reporter)) {
                who = "REPORTER";
                name = "신고자";
            } else {
                who = "OTHER";
                name = aliases.computeIfAbsent(l.playerId(), k -> "주민" + alias(aliases.size()));
            }
            ctx.add(line(l, who, name));
        }
        e.put("context", ctx);
        if (chat.isEmpty() && ctx.isEmpty()) {
            e.put("note", "NO_CHAT_IN_BUFFER");
        }
        return e;
    }

    private static Map<String, Object> line(IslandChatLog.Line l, String who, String name) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("at", Instant.ofEpochMilli(l.at()).toString());
        m.put("who", who);
        m.put("name", name);
        m.put("place", l.place());
        m.put("text", l.text());
        return m;
    }

    /** 섬 공개 채팅(ISLAND) · 집 안(HOME) · 배틀(BATTLE) · 모름(UNKNOWN) */
    static String channel(String place) {
        if (place == null || place.isBlank()) return "UNKNOWN";
        if (place.startsWith("battle:")) return "BATTLE";
        if (place.startsWith("space:")) return "HOME";
        return "ISLAND";
    }

    /** 0 → A, 25 → Z, 26 → AA */
    static String alias(int n) {
        StringBuilder sb = new StringBuilder();
        int i = n;
        do {
            sb.insert(0, (char) ('A' + i % 26));
            i = i / 26 - 1;
        } while (i >= 0);
        return sb.toString();
    }
}
