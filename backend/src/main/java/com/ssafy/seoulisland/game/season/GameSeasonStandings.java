package com.ssafy.seoulisland.game.season;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.ssafy.seoulisland.minigame.MinigameScoreRules;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 게임별 시즌 순위 계산 (읽기 전용). 시즌 정산({@link GameSeasonService}) · 시즌 랭킹 · 프로필 시즌 순위가 같은 식을 쓴다.
 *
 * <p>서버가 확인한 기록만 센다 (3번 작업 4단계):
 * <ul>
 *   <li>기록형 (시즌 최고 점수 하나): 섬 미니게임 minigame_runs ACCEPTED (옛 LEGACY · 거절 제외),
 *       서바이벌 survival_runs ranked 판의 eligible 참가자 (혼자 = survival, 협동 = survivalcoop).</li>
 *   <li>누적형 (시즌 동안 인정 경험치 합): {@link #CUMULATIVE} — 카트(서버 판정 레이스 · 방), 오리배(완주 · 순위),
 *       배틀로얄(순위 · 처치 · 생존 · 참가자 수, 에이전트끼리 가상 경기 BATTLE_SIM 은 제외), 협동 건설(개인 기여), F1(서버 인정 완주 순위, 레이싱 리그 · 카트와 따로). 각 게임의 경험치 규칙이 이미 그 게임 특성을 담고,
 *       이탈 · 잠수 · 재전송은 0 이라 시즌 점수에도 안 들어간다. 레이싱 RP · 승급 · 강등(6주 리그)은 따로 그대로다.</li>
 *   <li>3:3 축구 방 경기({@link #SOCCER_MATCH}): soccer_match_results.season_score 합 — 서버가 끝낸 경기의 정상 참가(승 · 무 · 패)만,
 *       이탈(LEFT) · 잠수(INACTIVE) 는 0 이라 빠진다. 축구 미니게임(soccer, 기록형)과 다른 시즌 id.</li>
 *   <li>동점: 높은 점수 → 먼저 달성한 시각 → 서버 결과 ID (누적형은 마지막으로 더한 결과).</li>
 *   <li>plays = 그 시즌 그 게임 인정 판 수 (최소 참가 조건 {@code GameSeasonService.MIN_PLAYS}). 정지 · 탈퇴 계정 제외.</li>
 * </ul>
 */
@Component
public class GameSeasonStandings {
    /** 시즌 한 줄 */
    public record Season(int id, Instant startsAt, Instant endsAt) {
    }

    /** 시즌 순위 한 줄. total = 그 게임 시즌 참가 주민 수, plays = 이번 시즌 인정 판 수. */
    public record Standing(String gameId, UUID playerId, String nickname, int score, int rank, int total, int plays) {
    }

    /** 시즌 점수 = 시즌 동안 인정 경험치 합 (기록 점수가 없는 게임) */
    public static final List<String> CUMULATIVE = List.of("kart", "duckboat", "battleroyale", "coopbuild", "f1", "soccer_match");

    /** 3:3 축구 방 경기 시즌 id — 같은 {@code soccer} 미니게임(기록형)과 섞지 않으려고 따로 센다 (3번 작업 추가할일 3장) */
    public static final String SOCCER_MATCH = "soccer_match";

    /** GameCatalog 에 없는 시즌 전용 게임 id → 이름 (시즌 랭킹 API · 시즌 칭호 문구) */
    public static final Map<String, String> SEASON_ONLY = Map.of(SOCCER_MATCH, "3:3 축구 경기");

    /** 시즌 순위가 있는 게임 id 인지 (GameCatalog 또는 시즌 전용) */
    public static boolean known(String gameId) {
        return gameId != null && (com.ssafy.seoulisland.game.GameCatalog.all().containsKey(gameId) || SEASON_ONLY.containsKey(gameId));
    }

    /** 게임 · 주민 · 점수 · 순위 (:start, :end 창). 뒤에 SELECT ... FROM ranked 를 붙여 쓴다. */
    static final String RANKED = """
            WITH runs AS (
                SELECT r.game_id, r.player_id, r.score, r.submitted_at AS at, r.id::text AS ref
                  FROM minigame_runs r
                 WHERE r.status = 'ACCEPTED' AND r.score > 0 AND %s AND r.submitted_at >= :start AND r.submitted_at < :end
                UNION ALL
                SELECT CASE WHEN s.mode = 'coop' THEN 'survivalcoop' ELSE 'survival' END, sp.player_id, s.score, s.finished_at, s.id::text
                  FROM survival_runs s JOIN survival_run_players sp ON sp.run_id = s.id
                 WHERE s.ranked AND sp.eligible AND s.score > 0 AND s.finished_at >= :start AND s.finished_at < :end
            ), grants AS (
                SELECT g.game_id, g.player_id, g.xp AS score, g.created_at AS at, g.source_id AS ref
                  FROM game_xp_grants g
                 WHERE g.game_id IN ('kart', 'duckboat', 'battleroyale', 'coopbuild', 'f1') AND g.xp > 0 AND g.source_type NOT IN ('ADMIN', 'BATTLE_SIM')
                   AND g.created_at >= :start AND g.created_at < :end
                UNION ALL
                SELECT 'soccer_match', m.player_id, m.season_score, m.created_at, m.match_id::text
                  FROM soccer_match_results m
                 WHERE m.result IN ('WIN', 'DRAW', 'LOSS') AND m.season_score > 0
                   AND m.created_at >= :start AND m.created_at < :end
            ), best AS (
                SELECT DISTINCT ON (game_id, player_id) game_id, player_id, score, at, ref
                  FROM runs ORDER BY game_id, player_id, score DESC, at, ref
            ), scored AS (
                SELECT b.game_id, b.player_id, b.score, b.at, b.ref, c.plays
                  FROM best b JOIN (SELECT game_id, player_id, COUNT(*) AS plays FROM runs GROUP BY 1, 2) c USING (game_id, player_id)
                UNION ALL
                SELECT game_id, player_id, SUM(score)::int, MAX(at), (ARRAY_AGG(ref ORDER BY at DESC, ref DESC))[1], COUNT(*)
                  FROM grants GROUP BY game_id, player_id
            ), ranked AS (
                SELECT b.game_id, b.player_id, p.nickname, b.score, b.plays,
                       ROW_NUMBER() OVER (PARTITION BY b.game_id ORDER BY b.score DESC, b.at, b.ref) AS rank,
                       COUNT(*) OVER (PARTITION BY b.game_id) AS total
                  FROM scored b JOIN players p ON p.id = b.player_id JOIN accounts a ON a.id = p.account_id
                 WHERE a.status = 'ACTIVE'
            )
            """.formatted(MinigameScoreRules.VALID_RUN_SQL);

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
        return db.sql(RANKED + "SELECT game_id, player_id, nickname, score, rank, total, plays FROM ranked WHERE game_id = :game ORDER BY rank LIMIT :limit")
                .param("start", utc(s.startsAt())).param("end", utc(s.endsAt())).param("game", gameId).param("limit", limit)
                .query((rs, i) -> standing(rs)).list();
    }

    /** 내 시즌 순위: 게임 id → 순위 (그 시즌 기록이 있는 게임만). */
    public Map<String, Standing> mine(Season s, UUID playerId) {
        Map<String, Standing> out = new HashMap<>();
        db.sql(RANKED + "SELECT game_id, player_id, nickname, score, rank, total, plays FROM ranked WHERE player_id = :me")
                .param("start", utc(s.startsAt())).param("end", utc(s.endsAt())).param("me", playerId)
                .query(rs -> {
                    Standing st = standing(rs);
                    out.put(st.gameId(), st);
                });
        return out;
    }

    private static Standing standing(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Standing(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getInt(4), rs.getInt(5), rs.getInt(6), rs.getInt(7));
    }

    static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
