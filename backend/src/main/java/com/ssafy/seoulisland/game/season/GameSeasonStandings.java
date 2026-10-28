package com.ssafy.seoulisland.game.season;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 게임별 시즌 순위 계산 (읽기 전용). 시즌 정산({@link GameSeasonService}) · 시즌 랭킹 · 프로필 시즌 순위가 같은 식을 쓴다.
 *
 * <ul>
 *   <li>서버가 확인한 기록만: 섬 미니게임 minigame_runs ACCEPTED (옛 LEGACY 기록 · 거절된 판 제외),
 *       서바이벌 survival_runs ranked 판의 eligible 참가자 (혼자 = survival, 협동 = survivalcoop · 인원 상관없이).</li>
 *   <li>주민마다 시즌 창 [starts_at, ends_at) 안 최고 점수 하나 → 점수 높은 순, 같으면 먼저 낸 순. 정지 · 탈퇴 계정 제외.</li>
 *   <li>오리배 방 레이스 · 카트(레이싱 리그)는 점수 대신 기록 · RP 라서 넣지 않는다 (카트는 레이싱 리그 시즌이 따로 있다).</li>
 * </ul>
 */
@Component
public class GameSeasonStandings {
    /** 시즌 한 줄 */
    public record Season(int id, Instant startsAt, Instant endsAt) {
    }

    /** 시즌 순위 한 줄. total = 그 게임 시즌 참가 주민 수. */
    public record Standing(String gameId, UUID playerId, String nickname, int score, int rank, int total) {
    }

    /** 게임 · 주민 · 점수 · 순위 (:start, :end 창). 뒤에 SELECT ... FROM ranked 를 붙여 쓴다. */
    static final String RANKED = """
            WITH runs AS (
                SELECT r.game_id, r.player_id, r.score, r.submitted_at AS at
                  FROM minigame_runs r
                 WHERE r.status = 'ACCEPTED' AND r.score > 0 AND r.submitted_at >= :start AND r.submitted_at < :end
                UNION ALL
                SELECT CASE WHEN s.mode = 'coop' THEN 'survivalcoop' ELSE 'survival' END, sp.player_id, s.score, s.finished_at
                  FROM survival_runs s JOIN survival_run_players sp ON sp.run_id = s.id
                 WHERE s.ranked AND sp.eligible AND s.score > 0 AND s.finished_at >= :start AND s.finished_at < :end
            ), best AS (
                SELECT DISTINCT ON (game_id, player_id) game_id, player_id, score, at
                  FROM runs ORDER BY game_id, player_id, score DESC, at
            ), ranked AS (
                SELECT b.game_id, b.player_id, p.nickname, b.score,
                       ROW_NUMBER() OVER (PARTITION BY b.game_id ORDER BY b.score DESC, b.at, b.player_id) AS rank,
                       COUNT(*) OVER (PARTITION BY b.game_id) AS total
                  FROM best b JOIN players p ON p.id = b.player_id JOIN accounts a ON a.id = p.account_id
                 WHERE a.status = 'ACTIVE'
            )
            """;

    private final JdbcClient db;

    public GameSeasonStandings(JdbcClient db) {
        this.db = db;
    }

    /** 지금 시즌 (ACTIVE). */
    public Season current() {
        return db.sql("SELECT id, starts_at, ends_at FROM game_seasons WHERE status='ACTIVE'")
                .query((rs, i) -> new Season(rs.getInt(1), rs.getObject(2, OffsetDateTime.class).toInstant(),
                        rs.getObject(3, OffsetDateTime.class).toInstant()))
                .single();
    }

    /** 한 게임 시즌 순위 위에서 limit 명. */
    public List<Standing> top(Season s, String gameId, int limit) {
        return db.sql(RANKED + "SELECT game_id, player_id, nickname, score, rank, total FROM ranked WHERE game_id = :game ORDER BY rank LIMIT :limit")
                .param("start", utc(s.startsAt())).param("end", utc(s.endsAt())).param("game", gameId).param("limit", limit)
                .query((rs, i) -> standing(rs)).list();
    }

    /** 내 시즌 순위: 게임 id → 순위 (그 시즌 기록이 있는 게임만). */
    public Map<String, Standing> mine(Season s, UUID playerId) {
        Map<String, Standing> out = new HashMap<>();
        db.sql(RANKED + "SELECT game_id, player_id, nickname, score, rank, total FROM ranked WHERE player_id = :me")
                .param("start", utc(s.startsAt())).param("end", utc(s.endsAt())).param("me", playerId)
                .query(rs -> {
                    Standing st = standing(rs);
                    out.put(st.gameId(), st);
                });
        return out;
    }

    private static Standing standing(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Standing(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getInt(6));
    }

    static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
