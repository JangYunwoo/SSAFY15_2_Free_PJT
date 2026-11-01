package com.ssafy.seoulisland.admin.progression;

import com.ssafy.seoulisland.admin.AdminReason;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.season.GameSeasonService;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 공통 성장 관리자 · 운영 (3번 작업 7단계). 읽기는 원장(game_xp_grants) · 시즌 표에서 바로 계산한다.
 *
 * <ul>
 *   <li>콘텐츠별 지급량 · 판 수 · 판당 p50 · p90 · 시간당 평균 · 0 경험치 이유 · 중도 이탈(left) 비율</li>
 *   <li>비정상적으로 빠른 성장 (창 안에서 하루 소프트캡 넘게 받은 주민-게임)</li>
 *   <li>최고 레벨(50) 도달 시간 p50 · p90 (첫 지급 → 6,860 누적)</li>
 *   <li>시즌 정산 상태 · 보상 줄 상태별 수 · 실패 줄 재시도 · 시즌 강제 종료</li>
 *   <li>주민별 경험치 원장 · 직접 조정 (변경 전 · 후, 사유, 작업자를 admin_actions 에)</li>
 * </ul>
 */
@Service
public class AdminProgressionService {
    private final JdbcClient db;
    private final GameXpService xp;
    private final GameSeasonService seasons;
    private final AdminAuditLog audit;

    public AdminProgressionService(JdbcClient db, GameXpService xp, GameSeasonService seasons, AdminAuditLog audit) {
        this.db = db;
        this.xp = xp;
        this.seasons = seasons;
        this.audit = audit;
    }

    /** 콘텐츠별 지표 (최근 days 일). */
    public Map<String, Object> overview(int days) {
        Instant since = Instant.now().minus(Duration.ofDays(Math.clamp(days, 1, 90)));
        List<Map<String, Object>> games = db.sql("""
                SELECT game_id,
                       COUNT(*) AS grants,
                       COUNT(DISTINCT player_id) AS players,
                       COALESCE(SUM(xp), 0) AS xp_total,
                       PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY xp) AS p50,
                       PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY xp) AS p90,
                       CASE WHEN SUM(seconds) FILTER (WHERE seconds > 0) > 0
                            THEN SUM(xp) FILTER (WHERE seconds > 0) * 3600.0 / SUM(seconds) FILTER (WHERE seconds > 0) END AS xp_per_hour,
                       COUNT(*) FILTER (WHERE xp = 0) AS zero,
                       COUNT(*) FILTER (WHERE reason = 'left') AS left_count,
                       COUNT(*) FILTER (WHERE reason = 'inactive') AS inactive,
                       COUNT(*) FILTER (WHERE reason = 'too_short') AS too_short,
                       COUNT(*) FILTER (WHERE reason = 'repeat_loss') AS repeat_loss,
                       COUNT(*) FILTER (WHERE reason = 'time_cap') AS time_cap,
                       COUNT(*) FILTER (WHERE reason = 'daily_soft_cap') AS soft_cap
                  FROM game_xp_grants WHERE created_at >= ?
                 GROUP BY game_id ORDER BY xp_total DESC
                """).param(since.atOffset(ZoneOffset.UTC)).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    String id = rs.getString("game_id");
                    GameCatalog.Game game = GameCatalog.all().get(id);
                    long grants = rs.getLong("grants");
                    m.put("gameId", id);
                    m.put("title", game == null ? id : game.title());
                    m.put("grants", grants);
                    m.put("players", rs.getLong("players"));
                    m.put("xpTotal", rs.getLong("xp_total"));
                    m.put("p50", rs.getDouble("p50"));
                    m.put("p90", rs.getDouble("p90"));
                    Object perHour = rs.getObject("xp_per_hour");
                    m.put("xpPerHour", perHour == null ? null : Math.round(((Number) perHour).doubleValue()));
                    m.put("zero", rs.getLong("zero"));
                    m.put("leftRate", grants == 0 ? 0 : rs.getLong("left_count") / (double) grants);
                    m.put("reasons", Map.of("left", rs.getLong("left_count"), "inactive", rs.getLong("inactive"), "too_short", rs.getLong("too_short"),
                            "repeat_loss", rs.getLong("repeat_loss"), "time_cap", rs.getLong("time_cap"), "daily_soft_cap", rs.getLong("soft_cap")));
                    return m;
                }).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("since", since.toString());
        out.put("games", games);
        out.put("duplicateBlocksSinceBoot", xp.duplicateBlocks());
        out.put("maxLevelHours", maxLevelHours());
        return out;
    }

    /** 최고 레벨에 닿은 주민-게임의 첫 지급 → 도달까지 걸린 시간(시간) p50 · p90. 없으면 null. */
    Map<String, Object> maxLevelHours() {
        return db.sql("""
                WITH run AS (
                    SELECT player_id, game_id, created_at,
                           SUM(xp) OVER (PARTITION BY player_id, game_id ORDER BY created_at, id) AS total,
                           MIN(created_at) OVER (PARTITION BY player_id, game_id) AS first_at
                      FROM game_xp_grants
                ), reached AS (
                    SELECT player_id, game_id, MIN(EXTRACT(EPOCH FROM created_at - first_at) / 3600.0) AS hours
                      FROM run WHERE total >= ? GROUP BY player_id, game_id
                )
                SELECT COUNT(*), PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY hours), PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY hours) FROM reached
                """).param(GameMastery.xpForLevel(GameMastery.MAX_LEVEL)).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("reached", rs.getLong(1));
                    m.put("p50", rs.getObject(2) == null ? null : rs.getDouble(2));
                    m.put("p90", rs.getObject(3) == null ? null : rs.getDouble(3));
                    return m;
                }).single();
    }

    /** 창(hours) 안에서 한 게임 경험치를 minXp 넘게 받은 주민 (비정상적으로 빠른 성장 후보). */
    public List<Map<String, Object>> fastLevelers(int hours, int minXp) {
        Instant since = Instant.now().minus(Duration.ofHours(Math.clamp(hours, 1, 24 * 14)));
        return db.sql("""
                SELECT g.player_id, p.nickname, g.game_id, SUM(g.xp) AS xp, COUNT(*) AS grants, SUM(g.seconds) AS seconds
                  FROM game_xp_grants g JOIN players p ON p.id = g.player_id
                 WHERE g.created_at >= ?
                 GROUP BY g.player_id, p.nickname, g.game_id HAVING SUM(g.xp) >= ?
                 ORDER BY xp DESC LIMIT 100
                """).params(since.atOffset(ZoneOffset.UTC), Math.max(1, minXp)).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("playerId", rs.getObject(1, UUID.class));
                    m.put("nickname", rs.getString(2));
                    m.put("gameId", rs.getString(3));
                    m.put("xp", rs.getLong(4));
                    m.put("grants", rs.getLong(5));
                    m.put("seconds", rs.getObject(6) == null ? null : rs.getDouble(6));
                    return m;
                }).list();
    }

    /** 시즌 정산 상태 · 보상 줄 상태별 수 · 이번 시즌 게임별 참가자 수. */
    public Map<String, Object> seasons() {
        List<Map<String, Object>> rows = db.sql("""
                SELECT g.id, g.status, g.starts_at, g.ends_at, g.settled_at, g.rewards_done_at,
                       COUNT(r.*) FILTER (WHERE r.status = 'PENDING') AS pending,
                       COUNT(r.*) FILTER (WHERE r.status = 'GRANTED') AS granted,
                       COUNT(r.*) FILTER (WHERE r.status = 'FAILED') AS failed,
                       COALESCE(SUM(r.coins) FILTER (WHERE r.status = 'GRANTED'), 0) AS coins
                  FROM game_seasons g LEFT JOIN game_season_rewards r ON r.season = g.id
                 GROUP BY g.id ORDER BY g.id DESC LIMIT 12
                """).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("season", rs.getInt("id"));
                    m.put("status", rs.getString("status"));
                    m.put("startsAt", rs.getObject("starts_at", java.time.OffsetDateTime.class).toString());
                    m.put("endsAt", rs.getObject("ends_at", java.time.OffsetDateTime.class).toString());
                    var settled = rs.getObject("settled_at", java.time.OffsetDateTime.class);
                    var done = rs.getObject("rewards_done_at", java.time.OffsetDateTime.class);
                    m.put("settledAt", settled == null ? null : settled.toString());
                    m.put("rewardsDoneAt", done == null ? null : done.toString());
                    m.put("settlement", "ACTIVE".equals(rs.getString("status")) ? "OPEN" : done != null ? "DONE"
                            : rs.getLong("failed") > 0 ? "FAILED" : "PAYING");
                    m.put("rewards", Map.of("pending", rs.getLong("pending"), "granted", rs.getLong("granted"), "failed", rs.getLong("failed"),
                            "coins", rs.getLong("coins")));
                    return m;
                }).list();
        List<Map<String, Object>> participants = db.sql("""
                SELECT game_id, COUNT(*) AS players, COUNT(*) FILTER (WHERE plays >= ?) AS eligible
                  FROM game_season_results WHERE season = (SELECT MAX(id) FROM game_seasons WHERE status = 'ENDED') GROUP BY game_id ORDER BY 2 DESC
                """).param(GameSeasonService.MIN_PLAYS).query((rs, i) -> Map.<String, Object>of("gameId", rs.getString(1), "players", rs.getLong(2),
                        "eligible", rs.getLong(3))).list();
        return Map.of("seasons", rows, "lastSeasonParticipants", participants);
    }

    public List<Map<String, Object>> failedRewards() {
        return db.sql("""
                SELECT r.id, r.season, r.game_id, r.player_id, p.nickname, r.kind, r.coins, r.attempts, r.last_error, r.created_at
                  FROM game_season_rewards r LEFT JOIN players p ON p.id = r.player_id
                 WHERE r.status = 'FAILED' ORDER BY r.season DESC, r.created_at LIMIT 200
                """).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject(1, UUID.class));
                    m.put("season", rs.getInt(2));
                    m.put("gameId", rs.getString(3));
                    m.put("playerId", rs.getObject(4, UUID.class));
                    m.put("nickname", rs.getString(5));
                    m.put("kind", rs.getString(6));
                    m.put("coins", rs.getInt(7));
                    m.put("attempts", rs.getInt(8));
                    m.put("lastError", rs.getString(9));
                    return m;
                }).list();
    }

    /** 실패한 보상 줄을 다시 PENDING 으로 돌리고 바로 지급을 돌린다. */
    public Map<String, Object> retryFailed(UUID admin, String reason) {
        String why = requireReason(reason);
        int reset = db.sql("UPDATE game_season_rewards SET status='PENDING', attempts=0 WHERE status='FAILED'").update();
        audit.record(admin, "SEASON_REWARD_RETRY", "GAME_SEASON", null, why, Map.of("reset", reset));
        int paid = seasons.payPending();
        return Map.of("reset", reset, "paid", paid);
    }

    /** 시즌 강제 종료: 지금 ACTIVE 시즌의 끝을 지금으로 당기고 바로 정산 (테스트 환경 · 사고 대응). */
    @Transactional
    public Map<String, Object> forceEnd(UUID admin, Integer expectedSeasonId, String reason) {
        if (expectedSeasonId == null) {
            throw ApiV1Exception.detailed(ErrorCode.INVALID_REQUEST, "끝낼 시즌 번호(expectedSeasonId)를 같이 보내 주세요.",
                    "field", "expectedSeasonId");
        }
        String why = requireReason(reason);
        var before = db.sql("SELECT id, ends_at FROM game_seasons WHERE status='ACTIVE' FOR UPDATE")
                .query((rs, i) -> Map.<String, Object>of("season", rs.getInt(1), "endsAt", rs.getObject(2, java.time.OffsetDateTime.class).toString()))
                .optional().orElseThrow(() -> new ApiProblem(409, "NO_ACTIVE_SEASON", "진행 중인 시즌이 없어요."));
        // 화면이 본 시즌이 아니면 (이미 끝나 새 시즌이 열림 · 다른 관리자가 먼저) 새 시즌을 끝내지 않는다 (9번 2-c)
        if (!expectedSeasonId.equals(before.get("season"))) {
            throw ApiV1Exception.detailed(ErrorCode.STALE_VERSION, "그 시즌은 이미 끝났어요. 새로고침해 주세요.",
                    "expectedSeasonId", expectedSeasonId, "activeSeasonId", before.get("season"));
        }
        Instant now = Instant.now();
        db.sql("UPDATE game_seasons SET ends_at=? WHERE status='ACTIVE'").param(now.atOffset(ZoneOffset.UTC)).update();
        audit.record(admin, "SEASON_FORCE_END", "GAME_SEASON", before.get("season"), why, Map.of("before", before, "after", Map.of("endsAt", now.toString())));
        return Map.of("season", before.get("season"), "endsAt", now.toString());
    }

    public int rolloverNow() {
        return seasons.rollover(Instant.now());
    }

    /** 주민 한 명 경험치 원장 (최근 limit 줄) + 게임별 현재 값. */
    public Map<String, Object> ledger(UUID playerId, int limit) {
        List<Map<String, Object>> rows = db.sql("""
                SELECT id, created_at, game_id, source_type, source_id, outcome, xp, reason, seconds
                  FROM game_xp_grants WHERE player_id = ? ORDER BY created_at DESC LIMIT ?
                """).params(playerId, Math.clamp(limit, 1, 500)).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject(1, UUID.class));
                    m.put("at", rs.getObject(2, java.time.OffsetDateTime.class).toString());
                    m.put("gameId", rs.getString(3));
                    m.put("sourceType", rs.getString(4));
                    m.put("sourceId", rs.getString(5));
                    m.put("outcome", rs.getString(6));
                    m.put("xp", rs.getInt(7));
                    m.put("reason", rs.getString(8));
                    m.put("seconds", rs.getObject(9) == null ? null : rs.getDouble(9));
                    return m;
                }).list();
        List<Map<String, Object>> games = xp.progress(playerId).stream().filter(g -> g.plays() > 0 || g.xp() > 0)
                .map(g -> Map.<String, Object>of("gameId", g.gameId(), "xp", g.xp(), "level", g.level(), "tier", g.tier(), "plays", g.plays(),
                        "wins", g.wins()))
                .toList();
        return Map.of("playerId", playerId, "games", games, "ledger", rows);
    }

    /**
     * 경험치 직접 조정 (원장에 ADMIN 줄 + player_game_xp). 0 아래로는 내려가지 않는다.
     * 칭호는 회수하지 않는다 (3번 작업 8단계 "받은 칭호는 회수하지 않는다"). 변경 전 · 후 · 사유 · 작업자를 감사 기록에.
     */
    @Transactional
    public Map<String, Object> adjust(UUID admin, UUID playerId, String gameId, int delta, String reason) {
        String why = requireReason(reason);
        if (GameCatalog.all().get(gameId) == null) throw new ApiProblem(400, "INVALID_GAME", "없는 게임이에요: " + gameId);
        if (delta == 0 || Math.abs(delta) > 100_000) throw new ApiProblem(400, "INVALID_DELTA", "조정 값을 확인해 주세요.");
        boolean exists = db.sql("SELECT EXISTS(SELECT 1 FROM players WHERE id=?)").param(playerId).query(Boolean.class).single();
        if (!exists) throw new ApiProblem(404, "PLAYER_NOT_FOUND", "주민을 찾을 수 없어요.");
        db.sql("""
                INSERT INTO player_game_xp(player_id, game_id, xp, plays, wins, updated_at) VALUES (?, ?, 0, 0, 0, now())
                ON CONFLICT (player_id, game_id) DO NOTHING
                """).params(playerId, gameId).update();
        int before = db.sql("SELECT xp FROM player_game_xp WHERE player_id=? AND game_id=? FOR UPDATE").params(playerId, gameId).query(Integer.class).single();
        int after = Math.max(0, before + delta);
        db.sql("UPDATE player_game_xp SET xp=?, updated_at=now() WHERE player_id=? AND game_id=?").params(after, playerId, gameId).update();
        // 올린 몫은 원장에도 ADMIN 줄로 (시즌 점수에는 넣지 않음). 내린 몫은 원장 xp 가 0 이상이라 감사 기록에만 남는다.
        if (after > before) {
            UUID row = UUID.randomUUID();
            db.sql("""
                    INSERT INTO game_xp_grants(id, source_type, source_id, player_id, game_id, xp, outcome, reason, created_at)
                    VALUES (?, 'ADMIN', ?, ?, ?, ?, 'COMPLETE', 'admin_adjust', now())
                    """).params(row, row.toString(), playerId, gameId, after - before).update();
        }
        Map<String, Object> change = new LinkedHashMap<>();
        change.put("gameId", gameId);
        change.put("before", Map.of("xp", before, "level", GameMastery.level(before)));
        change.put("after", Map.of("xp", after, "level", GameMastery.level(after)));
        audit.record(admin, "GAME_XP_ADJUST", "PLAYER", playerId, why, change);
        return change;
    }

    private static String requireReason(String reason) {
        return AdminReason.require(reason);
    }
}
