package com.ssafy.seoulisland.racing;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartTracks;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Board;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Page;
import com.ssafy.seoulisland.racing.RaceBoardDtos.Row;
import com.ssafy.seoulisland.roadrace.RoadRaceCourses;

/**
 * 레이스 랭킹 (17단계). 기록 표에서 플레이어마다 최고 기록 1줄(작은 시간 → 이른 서버 시각 → 작은 raceId)을 골라 순위를 매긴다.
 *
 * <ul>
 * <li>보드 = 카트 (트랙 × 모드 × 규칙 STANDARD) · 도로 레이스 (코스 × 규칙). 도로 레이스 규칙 STANDARD 는 일반(COMMON) 등급 차 기록만
 * — 비싼 등급 차가 일반 랭킹을 차지하지 못하게(pay-to-win 금지). OPEN 은 모든 등급.</li>
 * <li>scope: all 전체 · friends 나와 친구(친구끼리 순위) · me 내 최고 기록(전체 순위)</li>
 * <li>동점은 같은 순위(RANK), 줄 순서는 먼저 세운 기록이 위. 새 기록을 세우면 그 플레이어 줄이 바뀐다(줄은 늘 1개)</li>
 * </ul>
 */
@Service
public class RaceBoardService {
    static final int MAX_SIZE = 50;
    static final Set<String> KART_MODES = Set.of("GRAND_PRIX", "TIME_ATTACK");
    static final Set<String> ROAD_RULES = Set.of("STANDARD", "OPEN");
    static final Set<String> SCOPES = Set.of("all", "friends", "me");

    private final JdbcClient db;

    public RaceBoardService(JdbcClient db) {
        this.db = db;
    }

    private static final String FRIENDS = """
            (SELECT CASE WHEN f.requester_id = :me THEN f.addressee_id ELSE f.requester_id END FROM friendships f
             WHERE f.status = 'ACCEPTED' AND (f.requester_id = :me OR f.addressee_id = :me))""";

    public Page kart(UUID me, String track, String mode, String scope, int page, int size) {
        if (KartTracks.get(track) == null || !KART_MODES.contains(mode)) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        String best = """
                SELECT DISTINCT ON (r.player_id) r.player_id, r.race_id, r.finish_time AS t, r.best_lap_time AS lap, r.created_at,
                  CASE WHEN r.vehicle_id IS NULL THEN '기본 카트' ELSE '내 차 외형 카트' END AS vehicle
                FROM kart_races r WHERE r.track_id = :key AND r.mode = :mode AND NOT r.dnf %s
                ORDER BY r.player_id, r.finish_time, r.created_at, r.race_id""";
        String ghost = "EXISTS (SELECT 1 FROM kart_ghosts g WHERE g.player_id = k.player_id AND g.race_id = k.race_id)";
        return query(new Board("kart", track, mode, "STANDARD", norm(scope)), me, best, ghost, page, size);
    }

    public Page road(UUID me, String course, String rule, String scope, int page, int size) {
        if (RoadRaceCourses.get(course) == null || !ROAD_RULES.contains(rule)) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        String best = """
                SELECT DISTINCT ON (r.player_id) r.player_id, r.race_id, r.finish_time AS t, NULL::numeric AS lap, r.created_at,
                  vm.display_name AS vehicle
                FROM road_races r JOIN vehicle_models vm ON vm.model_code = COALESCE(r.vehicle_model_code, 'open-common')
                WHERE r.course_id = :key AND r.finished %s
                ORDER BY r.player_id, r.finish_time, r.created_at, r.race_id""";
        if ("STANDARD".equals(rule)) best = best.replace("WHERE r.course_id", "WHERE vm.grade_code = 'COMMON' AND r.course_id");
        return query(new Board("road", course, null, rule, norm(scope)), me, best, "false", page, size);
    }

    private static String norm(String scope) {
        String s = scope == null ? "all" : scope;
        if (!SCOPES.contains(s)) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        return s;
    }

    private Page query(Board b, UUID me, String bestSql, String ghostSql, int page, int size) {
        if (page < 0 || size < 1 || size > MAX_SIZE) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
        String friendFilter = "friends".equals(b.scope()) ? "AND (r.player_id = :me OR r.player_id IN " + FRIENDS + ")" : "";
        String ranked = "WITH best AS (" + bestSql.formatted(friendFilter) + "), ranked AS ("
                + " SELECT b.*, RANK() OVER (ORDER BY b.t) AS rnk, ROW_NUMBER() OVER (ORDER BY b.t, b.created_at, b.race_id) AS pos FROM best b) ";
        String select = ranked + "SELECT k.rnk, p.nickname, k.t, k.lap, k.vehicle, k.player_id = :me AS me, " + ghostSql
                + " AS ghost, k.race_id, (SELECT bd.emoji FROM player_race_badges bd WHERE bd.player_id = k.player_id ORDER BY bd.granted_at DESC LIMIT 1) AS badge"
                + " FROM ranked k JOIN players p ON p.id = k.player_id ";
        String where = "me".equals(b.scope()) ? "WHERE k.player_id = :me " : "";
        var rowMapper = (org.springframework.jdbc.core.RowMapper<Row>) (rs, i) -> new Row(rs.getInt(1), rs.getString(2),
                rs.getBigDecimal(3).doubleValue(), dbl(rs.getBigDecimal(4)), rs.getString(5), rs.getBoolean(6), rs.getBoolean(7),
                rs.getObject(8, UUID.class), rs.getString(9));
        List<Row> rows = db.sql(select + where + "ORDER BY k.pos LIMIT :size OFFSET :offset")
                .param("key", b.key()).param("mode", b.mode() == null ? "" : b.mode()).param("me", me)
                .param("size", size).param("offset", (long) page * size).query(rowMapper).list();
        long total = db.sql(ranked + "SELECT count(*) FROM ranked k " + where)
                .param("key", b.key()).param("mode", b.mode() == null ? "" : b.mode()).param("me", me).query(Long.class).single();
        Row mine = db.sql(select + "WHERE k.player_id = :me")
                .param("key", b.key()).param("mode", b.mode() == null ? "" : b.mode()).param("me", me)
                .query(rowMapper).optional().orElse(null);
        return new Page(b, page, size, total, rows, mine);
    }

    private static Double dbl(BigDecimal d) {
        return d == null ? null : d.doubleValue();
    }
}
