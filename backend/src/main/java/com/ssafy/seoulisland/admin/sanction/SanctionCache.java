package com.ssafy.seoulisland.admin.sanction;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.identity.LoginRestriction;
import com.ssafy.seoulisland.island.IslandChatGate;
import com.ssafy.seoulisland.island.IslandEntryGate;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 지금 유효한 채팅 금지 · 이용 정지 (메모리). 요청 필터 · 섬 채팅 · 섬 입장 · 로그인이 DB 없이 바로 본다.
 *
 * <p>DB 의 {@code sanctions} 가 유일한 진실이다. 발급 · 해제가 커밋되면 그 사람 것만 다시 계산하고
 * (겹친 제재가 있어도 맞게: 가장 늦은 끝, 하나라도 영구면 영구), 1분마다 전체를 다시 읽어 둔다 (안전망).
 * 끝나는 시각은 확인할 때마다 비교하므로 만료는 따로 처리할 필요가 없다.
 */
@Component
public class SanctionCache implements IslandChatGate, IslandEntryGate, LoginRestriction {

    private static final Logger log = LoggerFactory.getLogger(SanctionCache.class);
    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("M월 d일 HH:mm").withZone(ZoneId.of("Asia/Seoul"));

    /** endsAt: null 이면 영구 */
    public record Active(Instant endsAt, String publicReason) {

        boolean live(Instant now) {
            return endsAt == null || endsAt.isAfter(now);
        }
    }

    private final JdbcClient db;
    private final Map<UUID, Active> mutes = new ConcurrentHashMap<>();
    private final Map<UUID, Active> bans = new ConcurrentHashMap<>();
    private volatile boolean loaded;

    public SanctionCache(JdbcClient db) {
        this.db = db;
    }

    @Scheduled(fixedDelayString = "${app.sanctions.reload-ms:60000}")
    public void reloadAll() {
        try {
            Map<UUID, Active> m = new HashMap<>();
            Map<UUID, Active> b = new HashMap<>();
            db.sql(LIVE_SQL + " ORDER BY player_id").query(rs -> {
                UUID player = rs.getObject("player_id", UUID.class);
                Active a = new Active(rs.getTimestamp("ends_at") == null ? null : rs.getTimestamp("ends_at").toInstant(),
                        rs.getString("public_reason"));
                (rs.getString("type").equals("GAME_BAN") ? b : m).merge(player, a, SanctionCache::longer);
            });
            mutes.keySet().retainAll(m.keySet());
            bans.keySet().retainAll(b.keySet());
            mutes.putAll(m);
            bans.putAll(b);
            loaded = true;
        } catch (RuntimeException e) {
            log.warn("event=sanction_reload_failed error={}", e.getClass().getSimpleName());
        }
    }

    private static final String LIVE_SQL = """
            SELECT player_id, type, ends_at, public_reason FROM sanctions
             WHERE revoked_at IS NULL AND type IN ('CHAT_MUTE', 'GAME_BAN')
               AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
            """;

    /** 한 사람 것만 DB 에서 다시 계산 (발급 · 해제 커밋 뒤) */
    public void recompute(UUID playerId) {
        Map<String, Active> found = new HashMap<>();
        db.sql(LIVE_SQL + " AND player_id = ?").param(playerId).query(rs -> {
            Active a = new Active(rs.getTimestamp("ends_at") == null ? null : rs.getTimestamp("ends_at").toInstant(),
                    rs.getString("public_reason"));
            found.merge(rs.getString("type"), a, SanctionCache::longer);
        });
        put(mutes, playerId, found.get("CHAT_MUTE"));
        put(bans, playerId, found.get("GAME_BAN"));
    }

    private static void put(Map<UUID, Active> map, UUID player, Active a) {
        if (a == null) {
            map.remove(player);
        } else {
            map.put(player, a);
        }
    }

    /** 겹친 제재: 영구가 이기고, 아니면 더 늦게 끝나는 쪽 */
    private static Active longer(Active x, Active y) {
        if (x.endsAt() == null) {
            return x;
        }
        if (y.endsAt() == null) {
            return y;
        }
        return x.endsAt().isAfter(y.endsAt()) ? x : y;
    }

    private Active live(Map<UUID, Active> map, UUID player) {
        if (player == null) {
            return null;
        }
        if (!loaded) {
            reloadAll();
        }
        Active a = map.get(player);
        if (a != null && !a.live(Instant.now())) {
            map.remove(player, a);
            return null;
        }
        return a;
    }

    public Active ban(UUID player) {
        return live(bans, player);
    }

    public Active mute(UUID player) {
        return live(mutes, player);
    }

    static String until(Active a) {
        return a.endsAt() == null ? "영구" : WHEN.format(a.endsAt()) + "까지";
    }

    /** 정지 오류의 details (사유 · 끝나는 시각) */
    public static Map<String, Object> details(Active a) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("endsAt", a.endsAt() == null ? null : a.endsAt().toString());
        d.put("reason", a.publicReason());
        return d;
    }

    public static String banMessage(Active a) {
        return "운영 정책 위반으로 이용이 제한됐어요 (" + until(a) + ")"
                + (a.publicReason() == null || a.publicReason().isBlank() ? "" : ". 사유: " + a.publicReason());
    }

    // ---------- 집행 지점 ----------

    @Override
    public String reason() {
        return "banned";
    }

    @Override
    public String refusal(UUID playerId) {
        Active a = ban(playerId);
        return a == null ? null : banMessage(a);
    }

    @Override
    public String chatRefusal(UUID playerId) {
        Active a = mute(playerId);
        return a == null ? null : "채팅이 제한됐어요 (" + until(a) + ")";
    }

    @Override
    public void check(UUID playerId) {
        Active a = ban(playerId);
        if (a != null) {
            throw ApiV1Exception.detailed(ErrorCode.ACCOUNT_BANNED, banMessage(a),
                    "endsAt", a.endsAt() == null ? null : a.endsAt().toString(), "reason", a.publicReason());
        }
    }
}
