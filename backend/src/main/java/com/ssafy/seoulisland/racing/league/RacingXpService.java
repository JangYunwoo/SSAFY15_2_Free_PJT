package com.ssafy.seoulisland.racing.league;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;

import com.ssafy.seoulisland.game.xp.GameXpService;
import org.springframework.stereotype.Service;

/**
 * 레이싱 경험치 (레이싱 경험 5단계): 1위 10점, 한 순위 내려갈 때마다 1점씩 (11위 이하 · 미완주 0). 레벨 = 1 + xp / 50.
 * RP 와 따로 쌓기만 한다. award 는 결과 저장과 같은 트랜잭션 안에서만 부른다 (재전송 = 저장된 응답이라 두 번 안 줌).
 */
@Service
public class RacingXpService {
    static final int PER_LEVEL = 50;
    private final JdbcClient db;
    /** 게임별 경험치 (게임 id kart) 도 같은 트랜잭션에서. 없으면(단위 테스트) 레이싱 경험치만. */
    private GameXpService gameXp;

    public RacingXpService(JdbcClient db) {
        this.db = db;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    /** 순위 → 점수. */
    public static int points(Integer place, boolean finished) {
        if (!finished || place == null || place < 1) return 0;
        return Math.max(0, 11 - place);
    }

    public static int level(int xp) {
        return 1 + xp / PER_LEVEL;
    }

    /** 이번 판 점수 · 쌓인 경험치 (결과 응답 · 홈). */
    public record XpChange(int points, int xpBefore, int xp, int levelBefore, int level, int nextLevelAt) {
    }

    public record XpView(int xp, int level, int races, int wins, int levelAt, int nextLevelAt) {
    }

    /**
     * 이번 판 점수를 쌓고 게임별 경험치(kart)도 같이 쌓는다. raceId 가 같은 판은 게임 경험치를 두 번 주지 않는다.
     *
     * @param seconds 경기 시간 (미완주 · 모르면 null)
     */
    public XpChange award(UUID playerId, Integer place, boolean finished, UUID raceId, Double seconds) {
        XpChange change = award(playerId, place, finished);
        // 완주 = 순위가 있거나 경기 시간이 있는 판 (AI 없는 혼자 판은 순위가 없어도 완주)
        if (gameXp != null && raceId != null)
            gameXp.grant(GameXpService.racing(raceId, playerId, change.points(), place, finished || seconds != null, seconds));
        return change;
    }

    /** 이번 판 점수를 쌓는다 (같은 트랜잭션에서 결과 행을 넣는 쪽이 부름). */
    public XpChange award(UUID playerId, Integer place, boolean finished) {
        int pts = points(place, finished);
        boolean win = finished && place != null && place == 1;
        Integer before = db.sql("SELECT xp FROM racing_xp WHERE player_id = ? FOR UPDATE").param(playerId).query(Integer.class).optional().orElse(0);
        db.sql("""
                INSERT INTO racing_xp(player_id, xp, races, wins, updated_at) VALUES (?, ?, 1, ?, now())
                ON CONFLICT (player_id) DO UPDATE SET xp = racing_xp.xp + EXCLUDED.xp, races = racing_xp.races + 1,
                  wins = racing_xp.wins + EXCLUDED.wins, updated_at = now()
                """).params(playerId, pts, win ? 1 : 0).update();
        int xp = before + pts;
        return new XpChange(pts, before, xp, level(before), level(xp), level(xp) * PER_LEVEL);
    }

    public XpView view(UUID playerId) {
        return db.sql("SELECT xp, races, wins FROM racing_xp WHERE player_id = ?").param(playerId)
                .query((rs, i) -> view(rs.getInt(1), rs.getInt(2), rs.getInt(3))).optional().orElse(view(0, 0, 0));
    }

    private static XpView view(int xp, int races, int wins) {
        int lv = level(xp);
        return new XpView(xp, lv, races, wins, (lv - 1) * PER_LEVEL, lv * PER_LEVEL);
    }
}
