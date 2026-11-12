package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.game.xp.GameXpService;

/**
 * 레이싱 센터 에이전트 결과 (혼자 하기 AI 자리 · 멀티 방 빈자리 · 에이전트끼리 가상 경주). 사람 기록표(racing_results)와 따로 두어
 * 맵 랭킹 · 오늘의 서킷 · 랭크 RP 에는 들어가지 않는다. 경험치는 사람과 같은 규칙(순위 점수 · 게임 숙련 kart):
 * <ul>
 *   <li>혼자 하기 · 가상 경주 = 사람 혼자 하기처럼 KST 하루 {@link RacingXpService#SOLO_DAILY_CAP} 점까지, 방 = 상한 없음</li>
 *   <li>가상 경주(simulated) = 절반</li>
 *   <li>같은 판 · 같은 에이전트는 한 번 (race_id + player_id 유일)</li>
 * </ul>
 */
@Service
public class RacingAgentResults {
    public static final String SOLO = "SOLO", RANKED = "RANKED", ROOM = "ROOM", VIRTUAL = "VIRTUAL";

    public record Entry(UUID agent, UUID raceId, String source, String tier, String mapId, int laps, Integer place, int field,
            boolean finished, BigDecimal time, boolean simulated) {
    }

    private final JdbcClient db;
    private final RacingXpService xp;
    private GameXpService gameXp;

    public RacingAgentResults(JdbcClient db, RacingXpService xp) {
        this.db = db;
        this.xp = xp;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    /** 결과 한 줄과 경험치. 이미 있는 판이면 0 (아무것도 안 함). 돌려주는 값 = 쌓은 레이싱 점수. 부르는 쪽 트랜잭션 안에서. */
    public int record(Entry e) {
        Instant now = Instant.now();
        boolean fresh = db.sql("""
                INSERT INTO racing_agent_results(id, player_id, race_id, source, tier, map_id, laps, place, field, finished, finish_time, simulated, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (race_id, player_id) DO NOTHING
                """).params(UUID.randomUUID(), e.agent(), e.raceId(), e.source(), e.tier(), e.mapId(), e.laps(), e.finished() ? e.place() : null,
                e.field(), e.finished(), e.finished() && e.time() != null ? e.time().setScale(3, RoundingMode.HALF_UP) : null, e.simulated(),
                now.atOffset(ZoneOffset.UTC)).update() == 1;
        if (!fresh) return 0;
        int pts = RacingXpService.points(e.place(), e.finished());
        if (!ROOM.equals(e.source()) && !RANKED.equals(e.source())) pts = Math.max(0, Math.min(pts, RacingXpService.SOLO_DAILY_CAP - pointsToday(e.agent(), now)));
        if (e.simulated()) pts /= 2;
        xp.addPoints(e.agent(), pts, e.finished() && e.place() != null && e.place() == 1);
        if (gameXp != null) {
            Double seconds = e.time() == null ? null : e.time().doubleValue();
            GameXpService.Award a = GameXpService.racing(e.raceId(), e.agent(), pts, e.place(), e.finished(), seconds);
            if (e.simulated()) a = new GameXpService.Award(a.sourceType(), a.sourceId(), a.playerId(), a.gameId(), a.outcome(), a.xp() / 2, a.reason(), a.score(), a.seconds());
            gameXp.grant(a);
        }
        db.sql("UPDATE racing_agent_results SET xp_points=? WHERE race_id=? AND player_id=?").params(pts, e.raceId(), e.agent()).update();
        return pts;
    }

    /** 오늘(KST) 혼자 하기 · 가상 경주로 받은 점수 */
    int pointsToday(UUID agent, Instant now) {
        OffsetDateTime dayStart = LocalDate.ofInstant(now, RacingLeagueService.KST).atStartOfDay(RacingLeagueService.KST).toInstant().atOffset(ZoneOffset.UTC);
        return db.sql("SELECT COALESCE(SUM(xp_points), 0) FROM racing_agent_results WHERE player_id=? AND created_at >= ? AND source IN ('SOLO', 'VIRTUAL')")
                .params(agent, dayStart).query(Integer.class).single();
    }
}
