package com.ssafy.seoulisland.mail;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
 *
 * <p>{@link #sendCoins} 는 냥을 첨부한다. 보낼 때는 지갑에 넣지 않고, 회원이 {@link #claim} 으로 받을 때 한 번만 넣는다.
 * {@link #CITY_HALL_KEYS} 메일(서울 정착 지원금 · 생활 정착 지원금)은 메일함에서 못 받고 서울시청 민원실에서 {@link #claimAtCityHall} 로 받는다.
 * 여러 통이 쌓였으면 {@link #cityHallPending} 으로 종류별 슬롯을 보여 주고 하나씩 골라 받는다.
 */
@Service
public class MailService {
    static final int PAGE = 30;
    /** 1장을 마친 신규 주민의 서울 정착 지원금 1,000냥 메일의 dedupe_key (옛 메인 스토리가 보냈다 · 2026-11-06 부터 새로 안 보냄, 받은 메일은 민원실에서 그대로 받음) */
    public static final String ARRIVAL_BONUS_KEY = "story:SEOUL_ARRIVAL_BONUS";
    /** 생활 정착 지원금 메일의 dedupe_key (옛 메인 스토리가 보냈다 · 새로 안 보냄, 받은 메일은 민원실에서 그대로 받음) */
    public static final String STARTER_FUND_KEY = "story:FARM_STARTER_FUND";
    /** 첨부 냥을 메일함이 아니라 서울시청 민원실에 가서 받는 메일 (dedupe_key) — 이미 보낸 메일에도 그대로 적용된다 */
    static final Set<String> CITY_HALL_KEYS = Set.of(ARRIVAL_BONUS_KEY, STARTER_FUND_KEY);

    /** 민원실에서 받는 메일인가. dedupe_key 가 없는(null) 메일도 많다 — Set.of 의 contains(null) 은 NPE 라 먼저 거른다 (2026-11-03: 비번 초기화 알림 등 500) */
    static boolean cityHall(String dedupeKey) {
        return dedupeKey != null && CITY_HALL_KEYS.contains(dedupeKey);
    }

    /** 메일 종류 (V34 ck_mail_kind 와 같다) */
    public enum Kind { FRIEND_REQUEST, FRIEND_ACCEPTED, MARKET_SOLD, VEHICLE_SOLD, LOTTERY_RESULT, LOAN_FORECLOSED, PROPERTY_INCOME_FULL, DESIGN_REVIEWED, ADMIN_NOTICE, TICKET_REPLY, STORY_REWARD, FLOWER_GIFT, BEST_FRIEND, GUESTBOOK, LOAN_REMINDER, NPC_LETTER }

    private final JdbcClient db;
    private final JsonMapper json;
    private final ApplicationEventPublisher events;

    public MailService(JdbcClient db, JsonMapper json, ApplicationEventPublisher events) {
        this.db = db; this.json = json; this.events = events;
    }

    /** 메일 한 통. 같은 dedupeKey 로 이미 보냈으면 아무것도 안 하고 false */
    public boolean send(UUID player, Kind kind, String title, String body, Map<String, Object> data, String dedupeKey) {
        return insert(player, kind, title, body, data, dedupeKey, null, null, null);
    }

    /**
     * 냥을 첨부한 메일 한 통 (받기 전까지 지갑에 안 들어간다). reasonType 은 받을 때 남길 coin_transactions.reason_type,
     * operation 은 보낸 일의 business_operations.id (받은 냥 내역이 그 작업으로 묶인다). dedupeKey 가 같으면 한 번만.
     */
    public boolean sendCoins(UUID player, Kind kind, String title, String body, Map<String, Object> data, String dedupeKey,
                             long coins, String reasonType, UUID operation) {
        if (coins <= 0) throw new IllegalArgumentException("coins must be positive");
        return insert(player, kind, title, body, data, dedupeKey, coins, reasonType, operation);
    }

    private boolean insert(UUID player, Kind kind, String title, String body, Map<String, Object> data, String dedupeKey,
                           Long coins, String reasonType, UUID operation) {
        var row = db.sql("""
            INSERT INTO player_mail (player_id, kind, title, body, data, dedupe_key, attachment_coins, attachment_reason, attachment_operation_id)
            VALUES (?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?)
            ON CONFLICT (player_id, dedupe_key) DO NOTHING
            RETURNING id, created_at
            """).params(player, kind.name(), cut(title, 80), cut(body, 300), json.writeValueAsString(data == null ? Map.of() : data), dedupeKey,
                        coins, reasonType, operation)
                .query((rs, i) -> view(rs.getLong("id"), kind.name(), cut(title, 80), cut(body, 300), data, rs.getTimestamp("created_at").toInstant(), false,
                        coins, false, cityHall(dedupeKey)))
                .optional();
        if (row.isEmpty()) return false;
        Map<String, Object> msg = new LinkedHashMap<>();
        msg.put("t", "mail");
        msg.put("mail", row.get());
        events.publishEvent(new IslandNotice(player, msg));
        return true;
    }

    /**
     * 첨부 냥 받기 → { id, coins, coinBalance, unread }. 읽음도 같이 남긴다.
     * 내 메일이 아니면 404, 첨부가 없으면 409 MAIL_NO_ATTACHMENT, 이미 받았으면 409 MAIL_ALREADY_CLAIMED,
     * 시청에서 받는 메일이면 409 CLAIM_AT_CITY_HALL.
     */
    @Transactional
    public Map<String, Object> claim(UUID me, long id) {
        lockPlayer(me);
        Attachment a = db.sql("""
            SELECT id, attachment_coins, attachment_reason, attachment_operation_id, claimed_at IS NOT NULL, dedupe_key
            FROM player_mail WHERE id = ? AND player_id = ? FOR UPDATE
            """).params(id, me).query(ATTACHMENT).optional().orElseThrow(() -> new ApiProblem(404, "MAIL_NOT_FOUND", "메일을 찾지 못했어요."));
        if (a.coins() == null) throw new ApiProblem(409, "MAIL_NO_ATTACHMENT", "받을 냥이 없는 메일이에요.");
        if (a.claimed()) throw new ApiProblem(409, "MAIL_ALREADY_CLAIMED", "이미 받은 냥이에요.");
        if (cityHall(a.dedupeKey()))
            throw new ApiProblem(409, "CLAIM_AT_CITY_HALL", "서울시청 민원실에 가서 받을 수 있어요.");
        return credit(me, a);
    }

    /**
     * 🏛️ 서울시청 민원실에서 받을 지원금 (안 받은 것만 · 온 순서) → { items: [{ id, code, title, coins, at }] }.
     * code 는 dedupe_key 의 "story:" 뒤 (SEOUL_ARRIVAL_BONUS · FARM_STARTER_FUND) — 민원실 창구가 종류별 슬롯으로 보여 준다.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> cityHallPending(UUID me) {
        List<Map<String, Object>> items = db.sql("""
            SELECT id, dedupe_key, title, attachment_coins, created_at FROM player_mail
            WHERE player_id = ? AND dedupe_key = ANY(?) AND attachment_coins IS NOT NULL AND claimed_at IS NULL
            ORDER BY id
            """).params(me, CITY_HALL_KEYS.toArray(String[]::new)).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", rs.getLong("id"));
                m.put("code", rs.getString("dedupe_key").replaceFirst("^story:", ""));
                m.put("title", rs.getString("title"));
                m.put("coins", rs.getLong("attachment_coins"));
                m.put("at", rs.getTimestamp("created_at").toInstant());
                return m;
            }).list();
        return Map.of("items", items);
    }

    /** 이전 클라이언트 호환: 가장 먼저 온 지원금 하나를 받는다. */
    @Transactional
    public Map<String, Object> claimAtCityHall(UUID me) { return claimAtCityHall(me, null); }

    /**
     * 🏛️ 서울시청 민원실: 시청에서 받는 첨부 냥(지원금)을 받기 → { id, code, coins, coinBalance, unread }.
     * mailId 를 주면 그 지원금만 (민원실 슬롯의 [받기]), 없으면 가장 먼저 온 것 하나.
     * 받을 것이 없으면 (안 왔거나 이미 받음 · 남의 메일 · 시청 지원금이 아닌 메일) 404 CITY_HALL_NOTHING.
     */
    @Transactional
    public Map<String, Object> claimAtCityHall(UUID me, Long mailId) {
        lockPlayer(me);
        Attachment a = db.sql("""
            SELECT id, attachment_coins, attachment_reason, attachment_operation_id, claimed_at IS NOT NULL, dedupe_key
            FROM player_mail WHERE player_id = :me AND dedupe_key = ANY(:keys) AND attachment_coins IS NOT NULL AND claimed_at IS NULL
              AND (CAST(:id AS BIGINT) IS NULL OR id = :id)
            ORDER BY id LIMIT 1 FOR UPDATE
            """).param("me", me).param("keys", CITY_HALL_KEYS.toArray(String[]::new)).param("id", mailId).query(ATTACHMENT).optional()
                .orElseThrow(() -> new ApiProblem(404, "CITY_HALL_NOTHING", "시청에서 받을 지원금이 없어요."));
        return credit(me, a);
    }

    private record Attachment(long id, Long coins, String reason, UUID operation, boolean claimed, String dedupeKey) {}
    private static final org.springframework.jdbc.core.RowMapper<Attachment> ATTACHMENT = (rs, i) -> new Attachment(rs.getLong(1),
            (Long) rs.getObject(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getBoolean(5), rs.getString(6));

    private void lockPlayer(UUID me) {
        db.sql("SELECT id FROM players WHERE id = ? FOR UPDATE").param(me).query(UUID.class).single();
    }

    private Map<String, Object> credit(UUID me, Attachment a) {
        long granted = com.ssafy.seoulisland.economy.DevelopmentIncomeBonus.apply(db, me,
                com.ssafy.seoulisland.economy.CoinReasonType.valueOf(a.reason()), a.coins());
        db.sql("UPDATE player_mail SET claimed_at = now(), read_at = COALESCE(read_at, now()) WHERE id = ?").param(a.id()).update();
        long balance = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                .params(granted, me).query(Long.class).single();
        db.sql("""
            INSERT INTO coin_transactions (id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """).params(UUID.randomUUID(), me, granted, balance, a.reason(), a.operation(), a.operation()).update();
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("id", a.id());
        if (cityHall(a.dedupeKey())) r.put("code", a.dedupeKey().replaceFirst("^story:", "")); // 민원실 토스트 · 슬롯 이름
        r.put("coins", granted);
        r.put("coinBalance", balance);
        r.put("unread", unread(me));
        return r;
    }

    /** 최근 메일 30통씩 (before 를 주면 그보다 앞) + 안 읽은 수 */
    @Transactional(readOnly = true)
    public Map<String, Object> list(UUID me, Long before) {
        List<Map<String, Object>> items = new ArrayList<>(db.sql("""
            SELECT id, kind, title, body, data::text AS data, created_at, read_at IS NOT NULL AS read,
                   attachment_coins, claimed_at IS NOT NULL AS claimed, dedupe_key FROM player_mail
            WHERE player_id = :me AND (CAST(:before AS BIGINT) IS NULL OR id < :before)
            ORDER BY id DESC LIMIT :limit
            """).param("me", me).param("before", before).param("limit", PAGE + 1)
                .query((rs, i) -> view(rs.getLong("id"), rs.getString("kind"), rs.getString("title"), rs.getString("body"),
                        json.readValue(rs.getString("data"), Map.class), rs.getTimestamp("created_at").toInstant(), rs.getBoolean("read"),
                        (Long) rs.getObject("attachment_coins"), rs.getBoolean("claimed"), cityHall(rs.getString("dedupe_key"))))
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

    private static Map<String, Object> view(long id, String kind, String title, String body, Map<?, ?> data, java.time.Instant at, boolean read,
                                            Long coins, boolean claimed, boolean cityHall) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("kind", kind);
        m.put("title", title);
        m.put("body", body);
        m.put("data", data == null ? Map.of() : data);
        m.put("at", at);
        m.put("read", read);
        // 첨부 냥 (없으면 키 없음) · claimAt=cityhall 이면 메일함 [받기] 대신 서울시청 민원실에서 받음
        if (coins != null) m.put("attachment", cityHall ? Map.of("coins", coins, "claimed", claimed, "claimAt", "cityhall") : Map.of("coins", coins, "claimed", claimed));
        return m;
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        return s.codePointCount(0, s.length()) <= max ? s : s.substring(0, s.offsetByCodePoints(0, max - 1)) + "…";
    }
}
