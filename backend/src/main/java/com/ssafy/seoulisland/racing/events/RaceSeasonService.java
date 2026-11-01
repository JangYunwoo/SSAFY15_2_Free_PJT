package com.ssafy.seoulisland.racing.events;

import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartTracks;

import tools.jackson.databind.json.JsonMapper;

/**
 * 레이스 시즌 (19단계). 운영자가 만들고(SCHEDULED) · 켜고(ACTIVE, 하나만) · 끝낸다(ENDED).
 *
 * <ul>
 * <li>시즌 규칙 = 시즌 트랙 목록. 시즌 순위는 켠 뒤 그 트랙들의 <b>타임어택</b> 기록(아이템 없음 · 같은 성능)에서 플레이어마다 최고 1줄</li>
 * <li>끝낼 때 최종 순위를 race_season_results 에 찍어 둔다(기록 kart_races 는 지우지 않음 → 끝난 뒤에도 그대로 조회)</li>
 * <li>꾸미기 보상 = 상위 N명에게 시즌 배지(player_race_badges, 성능 무관). 한 사람 한 배지 코드 한 번</li>
 * </ul>
 */
@Service
public class RaceSeasonService {
    private static final Pattern CODE = Pattern.compile("^[a-z0-9-]{3,32}$");
    private final JdbcClient db;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final AdminAuditLog audit;

    public RaceSeasonService(JdbcClient db, JsonMapper json, PlatformTransactionManager txManager, AdminAuditLog audit) {
        this.db = db;
        this.json = json;
        this.tx = new TransactionTemplate(txManager);
        this.audit = audit;
    }

    public record CreateSeason(String code, String name, List<String> tracks, String badgeCode, String badgeLabel, String badgeEmoji, Integer rewardTop,
                               String reason) {
    }

    /** 켜기 · 끝내기 사유 (2~500자, 9번 2-b) */
    public record Reason(String reason) {
    }

    public Map<String, Object> create(UUID accountId, CreateSeason c) {
        boolean ok = c != null && c.code() != null && CODE.matcher(c.code()).matches() && c.name() != null && !c.name().isBlank() && c.name().length() <= 40
                && c.tracks() != null && !c.tracks().isEmpty() && c.tracks().stream().allMatch(t -> KartTracks.get(t) != null)
                && c.badgeCode() != null && CODE.matcher(c.badgeCode()).matches() && c.badgeLabel() != null && !c.badgeLabel().isBlank() && c.badgeLabel().length() <= 20
                && c.badgeEmoji() != null && !c.badgeEmoji().isBlank() && c.badgeEmoji().length() <= 8 && (c.rewardTop() == null || (c.rewardTop() >= 1 && c.rewardTop() <= 100));
        if (!ok) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        String reason = AdminReason.require(c.reason());
        UUID id = UUID.randomUUID();
        try {
            tx.executeWithoutResult(status -> {
                db.sql("INSERT INTO race_seasons(id, code, name, tracks, badge_code, badge_label, badge_emoji, reward_top) VALUES (?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?)")
                        .params(id, c.code(), c.name().strip(), json.writeValueAsString(c.tracks()), c.badgeCode(), c.badgeLabel(), c.badgeEmoji(), c.rewardTop() == null ? 10 : c.rewardTop()).update();
                audit.recordForAccount(accountId, "RACE_SEASON_CREATE", "RACE_SEASON", id, reason,
                        Map.of("code", c.code(), "after", Map.of("status", "SCHEDULED")));
            });
        } catch (DuplicateKeyException e) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "같은 코드의 시즌이 있어요.");
        }
        return season(id);
    }

    public Map<String, Object> activate(UUID accountId, UUID id, Reason in) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        try {
            tx.executeWithoutResult(status -> {
                int n = db.sql("UPDATE race_seasons SET status='ACTIVE', started_at=COALESCE(started_at, now()) WHERE id=? AND status='SCHEDULED'").param(id).update();
                if (n == 0) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "예정된 시즌만 켤 수 있어요.");
                audit.recordForAccount(accountId, "RACE_SEASON_ACTIVATE", "RACE_SEASON", id, reason,
                        Map.of("before", Map.of("status", "SCHEDULED"), "after", Map.of("status", "ACTIVE")));
            });
        } catch (DuplicateKeyException e) {
            throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "이미 켜진 시즌이 있어요. 먼저 끝내 주세요.");
        }
        return season(id);
    }

    /** 끝내기: 최종 순위 찍기 + 상위 N 배지 + ENDED. 이미 끝났으면 409. */
    public Map<String, Object> end(UUID accountId, UUID id, Reason in) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        tx.execute(status -> {
            var s = db.sql("SELECT status, started_at, tracks::text, badge_code, badge_label, badge_emoji, reward_top FROM race_seasons WHERE id=? FOR UPDATE").param(id)
                    .query((rs, i) -> new Object[] {rs.getString(1), rs.getObject(2, java.time.OffsetDateTime.class), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getInt(7)})
                    .optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.RESOURCE_NOT_FOUND));
            if (!"ACTIVE".equals(s[0])) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "켜진 시즌만 끝낼 수 있어요.");
            var now = Instant.now().atOffset(ZoneOffset.UTC);
            List<Object[]> rows = standings((java.time.OffsetDateTime) s[1], now, (String) s[2]);
            for (Object[] r : rows) {
                db.sql("INSERT INTO race_season_results(season_id, player_id, rank, nickname, best_time, track_id) VALUES (?, ?, ?, ?, ?, ?)")
                        .params(id, r[0], r[1], r[2], r[3], r[4]).update();
                if ((int) r[1] <= (int) s[6])
                    db.sql("INSERT INTO player_race_badges(player_id, badge_code, season_id, label, emoji) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
                            .params(r[0], s[3], id, s[4], s[5]).update();
            }
            db.sql("UPDATE race_seasons SET status='ENDED', ended_at=? WHERE id=?").params(now, id).update();
            audit.recordForAccount(accountId, "RACE_SEASON_END", "RACE_SEASON", id, reason, Map.of("ranked", rows.size(),
                    "before", Map.of("status", "ACTIVE"), "after", Map.of("status", "ENDED")));
            return null;
        });
        return season(id);
    }

    /** [from, to) · 시즌 트랙들 · 타임어택 → 플레이어마다 최고 1줄(트랙 무관 가장 빠른 시간 — 같은 트랙 1개 시즌이 기본) */
    List<Object[]> standings(java.time.OffsetDateTime from, java.time.OffsetDateTime to, String tracksJson) {
        return db.sql("""
                WITH best AS (
                  SELECT DISTINCT ON (r.player_id) r.player_id, r.finish_time, r.created_at, r.race_id, r.track_id FROM kart_races r
                  WHERE r.mode = 'TIME_ATTACK' AND NOT r.dnf AND r.created_at >= ? AND r.created_at < ?
                    AND r.track_id IN (SELECT jsonb_array_elements_text(CAST(? AS jsonb)))
                  ORDER BY r.player_id, r.finish_time, r.created_at, r.race_id)
                SELECT b.player_id, RANK() OVER (ORDER BY b.finish_time)::int, p.nickname, b.finish_time, b.track_id
                FROM best b JOIN players p ON p.id = b.player_id ORDER BY b.finish_time, b.created_at, b.race_id
                """).params(from, to, tracksJson)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getBigDecimal(4), rs.getString(5)}).list();
    }

    Map<String, Object> season(UUID id) {
        return db.sql("SELECT id, code, name, status, tracks::text, badge_code, badge_label, badge_emoji, reward_top, started_at, ended_at FROM race_seasons WHERE id=?").param(id)
                .query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject(1, UUID.class)); m.put("code", rs.getString(2)); m.put("name", rs.getString(3)); m.put("status", rs.getString(4));
                    m.put("tracks", json.readValue(rs.getString(5), List.class));
                    m.put("badge", Map.of("code", rs.getString(6), "label", rs.getString(7), "emoji", rs.getString(8)));
                    m.put("rewardTop", rs.getInt(9));
                    var st = rs.getObject(10, java.time.OffsetDateTime.class); var en = rs.getObject(11, java.time.OffsetDateTime.class);
                    m.put("startedAt", st == null ? null : st.toInstant().toString()); m.put("endedAt", en == null ? null : en.toInstant().toString());
                    return m;
                }).optional().orElseThrow(() -> ApiV1Exception.of(ErrorCode.RESOURCE_NOT_FOUND));
    }

    /** 지금 시즌 + 실시간 상위 10 + 내 순위 (없으면 null 시즌). */
    public Map<String, Object> current(UUID me) {
        var id = db.sql("SELECT id FROM race_seasons WHERE status='ACTIVE'").query(UUID.class).optional().orElse(null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("season", null);
        if (id == null) return out;
        Map<String, Object> s = season(id);
        var started = db.sql("SELECT started_at FROM race_seasons WHERE id=?").param(id).query(java.time.OffsetDateTime.class).single();
        List<Object[]> rows = standings(started, Instant.now().plusSeconds(1).atOffset(ZoneOffset.UTC), json.writeValueAsString(s.get("tracks")));
        out.put("season", s); out.put("top", top(rows, me)); out.put("mine", rows.stream().filter(r -> r[0].equals(me)).findFirst().map(r -> row(r, me)).orElse(null));
        return out;
    }

    /** 끝난 시즌 최종 순위 (보존된 표). */
    public Map<String, Object> results(UUID me, UUID id) {
        Map<String, Object> s = season(id);
        List<Object[]> rows = db.sql("SELECT player_id, rank, nickname, best_time, track_id FROM race_season_results WHERE season_id=? ORDER BY rank, best_time, nickname").param(id)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getBigDecimal(4), rs.getString(5)}).list();
        return Map.of("season", s, "results", top(rows, me), "entries", rows.size());
    }

    private static List<Map<String, Object>> top(List<Object[]> rows, UUID me) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object[] r : rows.subList(0, Math.min(10, rows.size()))) out.add(row(r, me));
        return out;
    }

    private static Map<String, Object> row(Object[] r, UUID me) {
        return Map.of("rank", r[1], "nickname", r[2], "time", ((java.math.BigDecimal) r[3]).doubleValue(), "trackId", r[4], "me", r[0].equals(me));
    }

    /** 내 시즌 배지 (꾸미기). */
    public List<Map<String, Object>> badges(UUID me) {
        return db.sql("SELECT badge_code, label, emoji, granted_at FROM player_race_badges WHERE player_id=? ORDER BY granted_at DESC").param(me)
                .query((rs, i) -> Map.<String, Object>of("code", rs.getString(1), "label", rs.getString(2), "emoji", rs.getString(3))).list();
    }
}
