package com.ssafy.seoulisland.racing.league;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.FieldError;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.MapPage;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.MapRow;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.ProfileView;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankChange;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankingPage;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.RankingRow;
import com.ssafy.seoulisland.racing.league.RacingLeagueDtos.Series;
import com.ssafy.seoulisland.racing.league.RacingRank.Outcome;
import com.ssafy.seoulisland.racing.league.RacingRank.Profile;

/**
 * 레이싱 리그 4b: 랭크 상태(racing_profiles) 읽기 · 쓰기와 랭킹 (티어 RP 순위 · 맵 최고 랩, 전체 · 친구 · 나).
 * 시즌은 racing_seasons 의 ACTIVE 한 줄 — 전환 · 정산 · 승급 보상은 6a (RacingSeasonService · RacingRewardService).
 */
@Service
public class RacingRankService {
    static final Set<String> SCOPES = Set.of("all", "friends", "me");
    static final int MAX_SIZE = 50;
    private static final Pattern MAP_ID = Pattern.compile("^[a-z0-9-]{1,64}$");
    private static final String FRIENDS = """
            (SELECT CASE WHEN f.requester_id = :me THEN f.addressee_id ELSE f.requester_id END FROM friendships f
             WHERE f.status = 'ACCEPTED' AND (f.requester_id = :me OR f.addressee_id = :me))""";

    private final JdbcClient db;
    private final RacingSeasonService seasons;
    private final RacingRewardService rewards;

    /** 데모: 랭크전에서 모든 클래스 차 (app.racing.demo-unlock). */
    private boolean demoUnlock;

    @org.springframework.beans.factory.annotation.Value("${app.racing.demo-unlock:false}")
    void setDemoUnlock(boolean on) {
        this.demoUnlock = on;
    }

    public boolean demoUnlock() {
        return demoUnlock;
    }

    /** 레이싱 경험치 (프로필에 함께). */
    private RacingXpService xp;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void xpService(RacingXpService xp) {
        this.xp = xp;
    }

    public RacingRankService(JdbcClient db, RacingSeasonService seasons, RacingRewardService rewards) {
        this.db = db;
        this.seasons = seasons;
        this.rewards = rewards;
    }

    // --- 상태 ---------------------------------------------------------------

    private Optional<Profile> find(UUID playerId, boolean lock) {
        return db.sql("SELECT tier, rp, series, series_games, series_wins, peak_tier FROM racing_profiles WHERE player_id=?" + (lock ? " FOR UPDATE" : ""))
                .param(playerId).query((rs, i) -> new Profile(rs.getString(1), rs.getInt(2), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getString(6)))
                .optional();
    }

    /** 트랜잭션 안에서: 없으면 실버 RP 0 으로 만들고 잠가서 돌려준다. */
    Profile lock(UUID playerId) {
        db.sql("INSERT INTO racing_profiles(player_id, season, tier, rp, peak_tier, updated_at) VALUES (?, ?, 'silver', 0, 'silver', ?) ON CONFLICT DO NOTHING")
                .params(playerId, seasons.current().id(), now()).update();
        return find(playerId, true).orElseThrow();
    }

    /** 한 판 결과를 상태에 반영하고 응답용 변화를 돌려준다. */
    RankChange record(UUID playerId, Outcome o) {
        Profile a = o.after();
        db.sql("""
                UPDATE racing_profiles SET tier=?, rp=?, series=?, series_games=?, series_wins=?, peak_tier=?, ranked_games=ranked_games+1, updated_at=?
                WHERE player_id=?
                """).params(a.tier(), a.rp(), a.series(), a.games(), a.wins(), a.peakTier(), now(), playerId).update();
        // 처음 오른 티어면 승급 보상 (6a) — 같은 트랜잭션, 이미 받았으면 그대로
        List<String> got = a.peakTier().equals(o.before().peakTier()) ? new java.util.ArrayList<>() : rewards.promoted(playerId, o.before().peakTier(), a.peakTier());
        if ("diamond".equals(a.peakTier())) {
            String title = rewards.ensureDiamondTitle(playerId);
            if (title != null) got.add(title);
        }
        return new RankChange(o.before().tier(), o.before().rp(), a.tier(), a.rp(), o.delta(), o.event(), series(a), got.isEmpty() ? null : got);
    }

    static Series series(Profile p) {
        if (p.series() == null) return null;
        RacingRank.SeriesRule r = RacingRank.PROMOTION.equals(p.series()) ? RacingRank.PROMO : RacingRank.RELEG;
        return new Series(p.series(), p.games(), p.wins(), r.wins(), r.games(), r.topRank());
    }

    public ProfileView view(UUID playerId) {
        Profile p = find(playerId, false).orElse(RacingRank.fresh());
        int games = db.sql("SELECT COALESCE((SELECT ranked_games FROM racing_profiles WHERE player_id=?), 0)").param(playerId).query(Integer.class).single();
        Integer rank = games == 0 ? null : db.sql("""
                SELECT 1 + COUNT(*) FROM racing_profiles o, racing_profiles me
                WHERE me.player_id=? AND o.season=me.season AND o.tier=me.tier AND o.rp > me.rp
                """).param(playerId).query(Integer.class).single();
        var season = seasons.current();
        return new ProfileView(season.id(), p.tier(), p.rp(), RacingRank.RP_MAX, series(p), p.peakTier(), games, rank, season.endsAt().toString(), demoUnlock,
                xp == null ? null : xp.view(playerId));
    }

    // --- 랭킹 ---------------------------------------------------------------

    /** 티어 RP 순위 (이번 시즌). friends = 나와 친구끼리, me = 내 줄만(전체 순위). */
    public RankingPage rankings(UUID me, String tier, String scope, int size) {
        String sc = scope(scope);
        String t = tier(tier);
        String filter = "friends".equals(sc) ? "AND (p.player_id = :me OR p.player_id IN " + FRIENDS + ")" : "";
        int season = seasons.current().id();
        String board = """
                WITH board AS (
                  SELECT p.player_id, pl.nickname, p.tier, p.rp, p.series,
                    RANK() OVER (ORDER BY p.rp DESC) AS rnk, ROW_NUMBER() OVER (ORDER BY p.rp DESC, p.updated_at, p.player_id) AS pos
                  FROM racing_profiles p JOIN players pl ON pl.id = p.player_id
                  WHERE p.season = :season AND p.tier = :tier AND p.ranked_games > 0 %s)
                SELECT rnk, nickname, tier, rp, series, player_id = :me FROM board
                """.formatted(filter);
        var rows = db.sql(board + ("me".equals(sc) ? "WHERE player_id = :me " : "") + "ORDER BY pos LIMIT :size")
                .param("season", season).param("tier", t).param("me", me).param("size", clamp(size))
                .query((rs, i) -> new RankingRow(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5), rs.getBoolean(6))).list();
        RankingRow mine = db.sql(board + "WHERE player_id = :me").param("season", season).param("tier", t).param("me", me)
                .query((rs, i) -> new RankingRow(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5), true)).optional().orElse(null);
        return new RankingPage(season, t, sc, rows, mine);
    }

    /** 맵 최고 랩 순위 (티어 × 맵, 완주한 판의 가장 빠른 랩 · 그 맵 최고 완주 기록). */
    public MapPage maps(UUID me, String tier, String mapId, String scope, int size) {
        String sc = scope(scope);
        String t = tier(tier);
        if (mapId == null || !MAP_ID.matcher(mapId).matches())
            throw RacingLeagueException.invalid(List.of(new FieldError("mapId", "올바르지 않습니다.")));
        String filter = "friends".equals(sc) ? "AND (r.player_id = :me OR r.player_id IN " + FRIENDS + ")" : "";
        String board = """
                WITH best AS (
                  SELECT r.player_id, MIN(r.best_lap_time) AS lap, MIN(r.finish_time) AS fin FROM racing_results r
                  WHERE r.tier = :tier AND r.map_id = :map AND NOT r.dnf AND r.best_lap_time IS NOT NULL %s GROUP BY r.player_id),
                ranked AS (SELECT b.*, RANK() OVER (ORDER BY b.lap) AS rnk, ROW_NUMBER() OVER (ORDER BY b.lap, b.player_id) AS pos FROM best b)
                SELECT k.rnk, pl.nickname, k.lap, k.fin, k.player_id = :me FROM ranked k JOIN players pl ON pl.id = k.player_id
                """.formatted(filter);
        var rows = db.sql(board + ("me".equals(sc) ? "WHERE k.player_id = :me " : "") + "ORDER BY k.pos LIMIT :size")
                .param("tier", t).param("map", mapId).param("me", me).param("size", clamp(size))
                .query((rs, i) -> new MapRow(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBigDecimal(4), rs.getBoolean(5))).list();
        MapRow mine = db.sql(board + "WHERE k.player_id = :me").param("tier", t).param("map", mapId).param("me", me)
                .query((rs, i) -> new MapRow(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBigDecimal(4), true)).optional().orElse(null);
        return new MapPage(t, mapId, sc, rows, mine);
    }

    private static String scope(String scope) {
        String s = scope == null ? "all" : scope;
        if (!SCOPES.contains(s)) throw RacingLeagueException.invalid(List.of(new FieldError("scope", "all · friends · me 입니다.")));
        return s;
    }

    private static String tier(String tier) {
        if (RacingLeagueData.tier(tier) == null) throw RacingLeagueException.invalid(List.of(new FieldError("tier", "없는 티어입니다.")));
        return tier;
    }

    private static int clamp(int size) {
        return Math.max(1, Math.min(MAX_SIZE, size));
    }

    private static OffsetDateTime now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
