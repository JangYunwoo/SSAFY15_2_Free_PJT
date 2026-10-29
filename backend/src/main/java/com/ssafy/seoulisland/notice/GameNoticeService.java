package com.ssafy.seoulisland.notice;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandBroadcast;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 📢 게임 공지 (로또 추첨 · 상점 새 물건). 플레이 화면에 띄우고 폰 '공지' 앱에 기록으로 남는다.
 *
 * <p>공지를 올리면 섬에 있는 모두에게 { t:notice, notice } 가 <b>커밋된 뒤</b> 간다. 섬에 없던 회원은 다음에 들어와서
 * {@link #pending} 으로 밀린 공지를 받는다. 회원이 플레이 화면에서 [확인] 하면 {@link #seen} 으로 커서를 옮긴다.
 * 폰 공지 앱의 읽음 · 안 읽음({@link #read} · {@link #readAll})은 메일처럼 공지마다 따로 남는다 (커서와 별개).
 */
@Service
public class GameNoticeService {

    public enum Kind { LOTTO, NEW_ITEM }

    static final int PAGE = 30;
    /** 오래 안 들어온 회원에게 한꺼번에 띄울 최대 공지 수 (더 오래된 것은 기록에서만) */
    static final int PENDING_MAX = 20;

    private final JdbcClient db;
    private final JsonMapper json;
    private final ApplicationEventPublisher events;

    public GameNoticeService(JdbcClient db, JsonMapper json, ApplicationEventPublisher events) {
        this.db = db; this.json = json; this.events = events;
    }

    /** 공지 하나 올리기. 같은 dedupeKey 로 이미 올렸으면 아무것도 안 하고 false (호출한 트랜잭션 안에서 같이 커밋된다) */
    public boolean post(Kind kind, String title, String body, Map<String, Object> data, String dedupeKey) {
        Map<String, Object> d = data == null ? Map.of() : data;
        var row = db.sql("""
            INSERT INTO game_notices (kind, title, body, data, dedupe_key) VALUES (?, ?, ?, CAST(? AS jsonb), ?)
            ON CONFLICT (dedupe_key) DO NOTHING
            RETURNING id, created_at
            """).params(kind.name(), cut(title, 60), cut(body, 500), json.writeValueAsString(d), dedupeKey)
                .query((rs, i) -> view(rs.getLong("id"), kind.name(), cut(title, 60), cut(body, 500), d, rs.getTimestamp("created_at").toInstant()))
                .optional();
        if (row.isEmpty()) return false;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "notice");
        msg.put("notice", row.get());
        events.publishEvent(new IslandBroadcast(msg));
        return true;
    }

    /**
     * 공지 기록: 최근 30개씩 (before 를 주면 그보다 앞) → { items, more }.
     * 회원(me)이면 공지마다 read 와 안 읽은 수 unread 도 (메일처럼, 가입 전 공지는 읽은 것으로)
     */
    @Transactional(readOnly = true)
    public Map<String, Object> list(Long before, UUID me) {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT n.id, n.kind, n.title, n.body, n.data::text AS data, n.created_at,
                   (r.notice_id IS NOT NULL OR n.created_at <= p.created_at) AS read
              FROM game_notices n
              LEFT JOIN players p ON p.id = CAST(:me AS UUID)
              LEFT JOIN player_notice_reads r ON r.player_id = p.id AND r.notice_id = n.id
             WHERE CAST(:before AS BIGINT) IS NULL OR n.id < :before
             ORDER BY n.id DESC LIMIT :limit
            """).param("me", me).param("before", before).param("limit", PAGE + 1).query((rs, i) -> {
                Map<String, Object> m = row(rs, i);
                if (me != null) m.put("read", rs.getBoolean("read"));
                return m;
            }).list());
        boolean more = items.size() > PAGE;
        if (more) items = new ArrayList<>(items.subList(0, PAGE));
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("items", items);
        r.put("more", more);
        if (me != null) r.put("unread", unread(me));
        return r;
    }

    /** 폰 공지 앱에서 아직 안 읽은 공지 수 (가입한 뒤에 온 것만) */
    @Transactional(readOnly = true)
    public int unread(UUID me) {
        return db.sql("""
            SELECT count(*) FROM game_notices n JOIN players p ON p.id = ?
             WHERE n.created_at > p.created_at
               AND NOT EXISTS (SELECT 1 FROM player_notice_reads r WHERE r.player_id = p.id AND r.notice_id = n.id)
            """).param(me).query(Integer.class).single();
    }

    /** 공지 하나 읽음 → { unread } (없는 공지면 404) */
    @Transactional
    public Map<String, Object> read(UUID me, long id) {
        int n = db.sql("""
            INSERT INTO player_notice_reads (player_id, notice_id) SELECT ?, id FROM game_notices WHERE id = ?
            ON CONFLICT DO NOTHING
            """).params(me, id).update();
        if (n == 0 && db.sql("SELECT count(*) FROM game_notices WHERE id = ?").param(id).query(Integer.class).single() == 0)
            throw new ApiProblem(404, "NOTICE_NOT_FOUND", "공지를 찾지 못했어요.");
        return Map.of("unread", unread(me));
    }

    /** 모두 읽음 → { unread: 0 } */
    @Transactional
    public Map<String, Object> readAll(UUID me) {
        db.sql("""
            INSERT INTO player_notice_reads (player_id, notice_id)
            SELECT p.id, n.id FROM game_notices n JOIN players p ON p.id = ? WHERE n.created_at > p.created_at
            ON CONFLICT DO NOTHING
            """).param(me).update();
        return Map.of("unread", 0);
    }

    /**
     * 아직 [확인] 안 한 공지 (오래된 것부터, 많으면 최근 20개) → { items }.
     * 커서가 없는 회원은 가입한 뒤에 온 공지만 친다 (새 회원에게 옛 공지를 쏟지 않게).
     */
    @Transactional(readOnly = true)
    public Map<String, Object> pending(UUID me) {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT n.id, n.kind, n.title, n.body, n.data::text AS data, n.created_at
              FROM game_notices n
              JOIN players p ON p.id = :me
              LEFT JOIN player_notice_cursors c ON c.player_id = p.id
             WHERE (c.seen_id IS NOT NULL AND n.id > c.seen_id) OR (c.seen_id IS NULL AND n.created_at > p.created_at)
             ORDER BY n.id DESC LIMIT :limit
            """).param("me", me).param("limit", PENDING_MAX).query(this::row).list());
        Collections.reverse(items);
        return Map.of("items", items);
    }

    /** 플레이 화면에서 upTo 까지 [확인] 함 → 커서를 앞으로만 옮긴다 (늦게 온 요청이 되돌리지 않게) → { seenId } */
    @Transactional
    public Map<String, Object> seen(UUID me, long upTo) {
        long last = db.sql("SELECT COALESCE(max(id), 0) FROM game_notices").query(Long.class).single();
        long to = Math.min(Math.max(upTo, 0), last);
        long seenId = db.sql("""
            INSERT INTO player_notice_cursors (player_id, seen_id) VALUES (?, ?)
            ON CONFLICT (player_id) DO UPDATE SET seen_id = GREATEST(player_notice_cursors.seen_id, EXCLUDED.seen_id), updated_at = now()
            RETURNING seen_id
            """).params(me, to).query(Long.class).single();
        return Map.of("seenId", seenId);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> row(ResultSet rs, int i) throws SQLException {
        return view(rs.getLong("id"), rs.getString("kind"), rs.getString("title"), rs.getString("body"),
                json.readValue(rs.getString("data"), Map.class), rs.getTimestamp("created_at").toInstant());
    }

    private static Map<String, Object> view(long id, String kind, String title, String body, Map<String, Object> data, Instant at) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("kind", kind);
        m.put("title", title);
        m.put("body", body);
        m.put("data", data);
        m.put("at", at.toString());
        return m;
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }
}
