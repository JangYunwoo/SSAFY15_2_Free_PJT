package com.ssafy.seoulisland.soccer;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * 3:3 축구 방 결과 저장 + 공통 숙련 경험치 (게임 id {@code soccer}, 3번 작업 3단계).
 *
 * <ul>
 *   <li>서버가 끝낸 경기만 ({@code SoccerMatch.tick} 종료 시각). 모두 나가서 끝난 판은 기록하지 않는다.</li>
 *   <li>경기 중 나감 = 0 ({@code left}), 경기 내내 조작 {@value SoccerMatch#MIN_INPUTS}번 미만 = 0 ({@code inactive})</li>
 *   <li>승리 14 · 무승부 9 · 패배 5 + 골 2 씩 (최대 6) + 태클 1 씩 (최대 3). 사람이 2명뿐인 판은 승리 보너스 없이 무승부 값</li>
 *   <li>시즌 점수 = 승 30 · 무 10 · 패 5 (정상 참가) + 골 10 + 태클 2 — 시즌 id {@code soccer_match} 로 합산 ({@code GameSeasonStandings})</li>
 * </ul>
 * 한 경기 한 사람 한 줄 (PK) — 재정산은 0.
 */
@Component
public class SoccerResults {
    public static final String SOURCE = "SOCCER_ROOM";
    public static final String GAME = "soccer";

    /** 경기 한 사람 결과 (SoccerMatch 가 잠금 안에서 만든다) */
    public record Row(UUID playerId, String team, int goals, int tackles, boolean left, int inputs, int teamScore, int otherScore, int humans,
            Double seconds) {
        String result() {
            if (left) return "LEFT";
            if (inputs < SoccerMatch.MIN_INPUTS) return "INACTIVE";
            return teamScore > otherScore ? "WIN" : teamScore == otherScore ? "DRAW" : "LOSS";
        }
    }

    private final JdbcClient db;
    private GameXpService gameXp;

    public SoccerResults(JdbcClient db) {
        this.db = db;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    @Transactional
    public void record(UUID matchId, List<Row> rows) {
        for (Row r : rows) {
            int inserted = db.sql("""
                    INSERT INTO soccer_match_results(match_id, player_id, team, result, goals, tackles, team_score, other_score, humans, seconds, season_score)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                    """).params(matchId, r.playerId(), r.team(), r.result(), r.goals(), r.tackles(), r.teamScore(), r.otherScore(), r.humans(),
                    r.seconds() == null ? null : BigDecimal.valueOf(r.seconds()), seasonScore(r)).update();
            if (inserted == 1 && gameXp != null) gameXp.grant(award(matchId, r));
        }
    }

    static int seasonScore(Row r) {
        return switch (r.result()) {
            case "WIN" -> 30 + r.goals() * 10 + r.tackles() * 2;
            case "DRAW" -> 10 + r.goals() * 10 + r.tackles() * 2;
            case "LOSS" -> 5 + r.goals() * 10 + r.tackles() * 2;
            default -> 0;
        };
    }

    static Award award(UUID matchId, Row r) {
        String id = matchId.toString();
        String res = r.result();
        if (res.equals("LEFT")) return new Award(SOURCE, id, r.playerId(), GAME, Outcome.LOSS, 0, "left", null, r.seconds());
        if (res.equals("INACTIVE")) return new Award(SOURCE, id, r.playerId(), GAME, Outcome.LOSS, 0, "inactive", null, r.seconds());
        boolean duel = r.humans() < 3;
        int base = res.equals("WIN") ? (duel ? 9 : 14) : res.equals("DRAW") ? 9 : 5;
        Outcome outcome = res.equals("WIN") && !duel ? Outcome.WIN : res.equals("LOSS") ? Outcome.LOSS : Outcome.COMPLETE;
        return new Award(SOURCE, id, r.playerId(), GAME, outcome, base + Math.min(6, r.goals() * 2) + Math.min(3, r.tackles()), null, null,
                r.seconds());
    }
}
