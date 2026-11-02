package com.ssafy.seoulisland.game.title;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.season.GameSeasonStandings;
import com.ssafy.seoulisland.game.xp.GameLevelUpEvent;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.learning.LearningRules;

/**
 * 게임 칭호 (player_titles) · 대표 칭호 (player_representative_title), 메인스토리.MD "게임별 경험치·랭킹·칭호 설계".
 *
 * <ul>
 *   <li>숙련 칭호: 숙련 레벨 10 · 25 · 50 에 닿으면 {@link GameLevelUpEvent} 를 받아 경험치와 같은 트랜잭션에서 준다.
 *       칭호 단계가 생기기 전에 이미 레벨을 넘긴 주민은 내 칭호를 읽을 때 ({@link #mine}) 한 번 채워 준다 (늦은 채움).</li>
 *   <li>시즌 칭호: {@link #grantSeason} (GameSeasonService 시즌 정산이 부른다). 칭호에 시즌 번호가 남는다.</li>
 *   <li>대표 칭호: 받은 칭호 하나를 골라 닉네임 앞에 보인다 ({@code RacingRewardService.titles}: 관리자 칭호 &gt; 대표 칭호 &gt; 레이싱 칭호).</li>
 * </ul>
 * 모두 (player_id, code) 유일 키로 한 번만 준다.
 */
@Service
public class PlayerTitleService {
    public static final String PERMANENT = "PERMANENT";
    public static final String SEASON = "SEASON";

    /** 받은 칭호 한 줄. */
    public record TitleItem(String code, String gameId, String gameTitle, String kind, Integer season, String label, String color,
            String grantedAt) {
    }

    /** 숙련 칭호 단계 하나 (프로필 · 입구 안내). */
    public record MasteryStep(int level, String label, boolean earned) {
    }

    /**
     * 프로필 게임 요약 한 줄 (한 판이라도 한 게임만, 경험치 많은 순).
     *
     * @param rank       이 게임 숙련 경험치 순위 (1 = 가장 높음)
     * @param seasonRank 이번 시즌 순위 (이번 시즌 서버 인정 기록이 없으면 null, GameSeasonStandings)
     */
    public record GameSummary(String gameId, String title, int level, String tier, String tierLabel, int xp, int plays, int wins,
            Integer best, int rank, Integer seasonRank, List<MasteryStep> steps) {
    }

    /**
     * {@code GET /api/v1/me/titles}
     *
     * @param season 이번 게임 시즌 번호
     */
    public record MyTitles(String representative, List<TitleItem> items, List<GameSummary> games, int season) {
    }

    private final JdbcClient db;
    private final GameXpService xp;
    private final GameSeasonStandings seasons;
    private final ObjectProvider<Island> island;

    public PlayerTitleService(JdbcClient db, GameXpService xp, GameSeasonStandings seasons, ObjectProvider<Island> island) {
        this.db = db;
        this.xp = xp;
        this.seasons = seasons;
        this.island = island;
    }

    // ------------------------------------------------------------------ 주기

    /** 숙련 레벨이 칭호 단계를 넘었다 → 그 단계 칭호 (경험치와 같은 트랜잭션). */
    @EventListener
    public void onLevelUp(GameLevelUpEvent e) {
        for (int level : e.milestones()) grantMastery(e.playerId(), e.gameId(), level);
    }

    /** 숙련 칭호 하나. 처음 받으면 true. */
    public boolean grantMastery(UUID playerId, String gameId, int level) {
        String label = GameTitles.label(gameId, level);
        if (label == null) return false;
        return insert(playerId, GameTitles.code(gameId, level), gameId, PERMANENT, null, label, null);
    }

    /**
     * 시즌 칭호 하나 (시즌 정산이 부른다). 처음 받으면 true.
     *
     * @param code  시즌 · 게임 · 등급이 드러나는 유일 코드 (예: season:fish:3:top10, season:fish:3:champion)
     * @param label 시즌 번호를 넣은 문구 (예: "S3 이번 시즌 월척왕")
     * @param color 이름표 칭호 색 (#RRGGBB, 기본색이면 null — 1위 금색 등)
     */
    public boolean grantSeason(UUID playerId, String gameId, int season, String code, String label, String color) {
        return insert(playerId, code, gameId, SEASON, season, label, color);
    }

    /** 도감 칭호 (물고기 도감 수집 단계 · 구역 완성, FishCollectionService). 처음 받으면 true. */
    public boolean grantCollection(UUID playerId, String code, String gameId, String label) {
        return insert(playerId, code, gameId, PERMANENT, null, label, null);
    }

    private boolean insert(UUID playerId, String code, String gameId, String kind, Integer season, String label, String color) {
        return db.sql("""
                INSERT INTO player_titles(player_id, code, game_id, kind, season, label, color, granted_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, now()) ON CONFLICT (player_id, code) DO NOTHING
                """).params(playerId, code, gameId, kind, season, label, color).update() == 1;
    }

    /** 칭호 단계가 생기기 전에 넘긴 레벨의 숙련 칭호를 채운다 (이미 있으면 그대로). 새로 준 개수. */
    int backfillMastery(UUID playerId) {
        int added = 0;
        int min = GameMastery.xpForLevel(GameMastery.MILESTONES.getFirst());
        List<Map.Entry<String, Integer>> rows = db.sql("SELECT game_id, xp FROM player_game_xp WHERE player_id=? AND xp >= ?")
                .params(playerId, min).query((rs, i) -> Map.entry(rs.getString(1), rs.getInt(2))).list();
        for (var row : rows) {
            int level = GameMastery.level(row.getValue());
            for (int milestone : GameMastery.milestonesCrossed(0, level))
                if (grantMastery(playerId, row.getKey(), milestone)) added++;
        }
        return added;
    }

    private void backfillDevelopment(UUID playerId) {
        db.sql("SELECT total_xp FROM development_xp_accounts WHERE player_id=?").param(playerId).query(Integer.class).optional()
                .ifPresent(total -> LearningRules.TITLES.stream().filter(t -> total >= t.requiredXp()).forEach(t ->
                        grantCollection(playerId, "development:" + t.requiredXp(), null, t.label())));
    }

    // ------------------------------------------------------------------ 읽기 · 고르기

    @Transactional
    public MyTitles mine(UUID playerId) {
        backfillMastery(playerId);
        backfillDevelopment(playerId);
        List<TitleItem> items = items(playerId);
        String representative = db.sql("SELECT code FROM player_representative_title WHERE player_id=?").param(playerId)
                .query(String.class).optional().orElse(null);
        GameSeasonStandings.Season season = seasons.current();
        return new MyTitles(representative, items, games(playerId, items, seasons.mine(season, playerId)), season.id());
    }

    /** 대표 칭호 고르기 (null · 빈 값 = 내림 → 예전처럼 레이싱 칭호). 받지 않은 칭호는 400. */
    @Transactional
    public MyTitles choose(UUID playerId, String code) {
        if (code == null || code.isBlank()) {
            db.sql("DELETE FROM player_representative_title WHERE player_id=?").param(playerId).update();
            island.ifAvailable(i -> i.titlesChanged("racing"));
            return mine(playerId);
        }
        backfillMastery(playerId);
        backfillDevelopment(playerId);
        boolean owned = db.sql("SELECT EXISTS(SELECT 1 FROM player_titles WHERE player_id=? AND code=?)").params(playerId, code)
                .query(Boolean.class).single();
        if (!owned) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "받지 않은 칭호예요.");
        db.sql("""
                INSERT INTO player_representative_title(player_id, code, updated_at) VALUES (?, ?, now())
                ON CONFLICT (player_id) DO UPDATE SET code = EXCLUDED.code, updated_at = now()
                """).params(playerId, code).update();
        island.ifAvailable(i -> i.titlesChanged("racing")); // 대표 칭호는 /racing/public/titles 에 실려 나간다
        return mine(playerId);
    }

    private List<TitleItem> items(UUID playerId) {
        return db.sql("""
                SELECT code, game_id, kind, season, label, color, granted_at FROM player_titles WHERE player_id=?
                 ORDER BY kind DESC, granted_at DESC, code
                """).param(playerId).query((rs, i) -> {
                    String gameId = rs.getString(2);
                    GameCatalog.Game game = gameId == null ? null : GameCatalog.all().get(gameId);
                    OffsetDateTime at = rs.getObject(7, OffsetDateTime.class);
                    return new TitleItem(rs.getString(1), gameId, game == null ? null : game.title(), rs.getString(3),
                            (Integer) rs.getObject(4), rs.getString(5), rs.getString(6), at == null ? null : at.toInstant().toString());
                }).list();
    }

    private List<GameSummary> games(UUID playerId, List<TitleItem> items, Map<String, GameSeasonStandings.Standing> season) {
        Map<String, Integer> ranks = new HashMap<>();
        db.sql("""
                SELECT g.game_id, (SELECT count(*) FROM player_game_xp o WHERE o.game_id = g.game_id AND o.xp > g.xp) + 1
                  FROM player_game_xp g WHERE g.player_id=? AND g.plays > 0
                """).param(playerId).query(rs -> {
                    ranks.put(rs.getString(1), rs.getInt(2));
                });
        List<GameSummary> out = new ArrayList<>();
        for (GameXpService.GameProgress p : xp.progress(playerId)) {
            Integer rank = ranks.get(p.gameId());
            if (rank == null) continue;
            List<MasteryStep> steps = GameMastery.MILESTONES.stream().map(level -> new MasteryStep(level, GameTitles.label(p.gameId(), level),
                    items.stream().anyMatch(t -> t.code().equals(GameTitles.code(p.gameId(), level))))).toList();
            out.add(new GameSummary(p.gameId(), p.title(), p.level(), p.tier(), p.tierLabel(), p.xp(), p.plays(), p.wins(), p.best(), rank,
                    season.containsKey(p.gameId()) ? season.get(p.gameId()).rank() : null, steps));
        }
        out.sort((a, b) -> b.xp() - a.xp());
        return out;
    }
}
