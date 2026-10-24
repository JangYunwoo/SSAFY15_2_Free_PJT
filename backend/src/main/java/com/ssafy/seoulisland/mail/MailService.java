package com.ssafy.seoulisland.mail;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.IslandNotice;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.json.JsonMapper;

/**
 * 📱 폰 메일함 (V34 player_mail). 회원에게 오는 알림을 남기고 읽음을 관리한다.
 *
 * <p>{@link #send} 는 알림을 만든 일(판매 · 추첨 · 압류 …)과 <b>같은 트랜잭션</b>에서 부른다. 그 일이 롤백되면 메일도 없다.
 * dedupeKey 가 있으면 같은 회원에게 같은 키로는 한 번만 남는다 (스케줄러가 다시 돌아도 두 번 안 감).
 * 새 메일은 커밋된 뒤 섬 WebSocket 으로 { t:mail, mail } 을 보낸다 ({@link IslandNotice}).
 */
@Service
public class MailService {
    static final int PAGE = 30;

    /** 메일 종류 (V34 ck_mail_kind 와 같다) */
    public enum Kind { FRIEND_REQUEST, FRIEND_ACCEPTED, MARKET_SOLD, VEHICLE_SOLD, LOTTERY_RESULT, LOAN_FORECLOSED, PROPERTY_INCOME_FULL, DESIGN_REVIEWED, ADMIN_NOTICE, TICKET_REPLY }

    private final JdbcClient db;
    private final JsonMapper json;
    private final ApplicationEventPublisher events;

    public MailService(JdbcClient db, JsonMapper json, ApplicationEventPublisher events) {
        this.db = db; this.json = json; this.events = events;
    }

    /** 메일 한 통. 같은 dedupeKey 로 이미 보냈으면 아무것도 안 하고 false */
    public boolean send(UUID player, Kind kind, String title, String body, Map<String, Object> data, String dedupeKey) {
        var row = db.sql("""
            INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key) VALUES (?, ?, ?, ?, CAST(? AS jsonb), ?)
            ON CONFLICT (player_id, dedupe_key) DO NOTHING
            RETURNING id, created_at
            """).params(player, kind.name(), cut(title, 80), cut(body, 300), json.writeValueAsString(data == null ? Map.of() : data), dedupeKey)
                .query((rs, i) -> view(rs.getLong("id"), kind.name(), cut(title, 80), cut(body, 300), data, rs.getTimestamp("created_at").toInstant(), false))
                .optional();
        if (row.isEmpty()) return false;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "mail");
        msg.put("mail", row.get());
        events.publishEvent(new IslandNotice(player, msg));
        return true;
    }

    /** 최근 메일 30통씩 (before 를 주면 그보다 앞) + 안 읽은 수 */
    @Transactional(readOnly = true)
    public Map<String, Object> list(UUID me, Long before) {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT id, kind, title, body, data::text AS data, created_at, read_at IS NOT NULL AS read FROM player_mail
            WHERE player_id = :me AND (CAST(:before AS BIGINT) IS NULL OR id < :before)
            ORDER BY id DESC LIMIT :limit
            """).param("me", me).param("before", before).param("limit", PAGE + 1)
                .query((rs, i) -> view(rs.getLong("id"), rs.getString("kind"), rs.getString("title"), rs.getString("body"),
                        json.readValue(rs.getString("data"), Map.class), rs.getTimestamp("created_at").toInstant(), rs.getBoolean("read")))
                .list());
        boolean more = items.size() > PAGE;
        if (more) items = new ArrayList<>(items.subList(0, PAGE));
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("items", items);
        r.put("more", more);
        r.put("unread", unread(me));
        return r;
    }

    @Transactional(readOnly = true)
    public int unread(UUID me) {
        return db.sql("SELECT count(*) FROM player_mail WHERE player_id = ? AND read_at IS NULL").param(me).query(Integer.class).single();
    }

    /** 한 통 읽음 → { unread } (내 메일이 아니면 404) */
    @Transactional
    public Map<String, Object> read(UUID me, long id) {
        int n = db.sql("UPDATE player_mail SET read_at = COALESCE(read_at, now()) WHERE id = ? AND player_id = ?").params(id, me).update();
        if (n == 0) throw new ApiProblem(404, "MAIL_NOT_FOUND", "메일을 찾지 못했어요.");
        return Map.of("unread", unread(me));
    }

    /** 모두 읽음 → { unread: 0 } */
    @Transactional
    public Map<String, Object> readAll(UUID me) {
        db.sql("UPDATE player_mail SET read_at = now() WHERE player_id = ? AND read_at IS NULL").param(me).update();
        return Map.of("unread", 0);
    }

    private static Map<String, Object> view(long id, String kind, String title, String body, Map<?, ?> data, java.time.Instant at, boolean read) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("kind", kind);
        m.put("title", title);
        m.put("body", body);
        m.put("data", data == null ? Map.of() : data);
        m.put("at", at);
        m.put("read", read);
        return m;
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.codePointCount(0, s.length()) <= max ? s : s.substring(0, s.offsetByCodePoints(0, max - 1)) + "…";
    }
}
