package com.ssafy.seoulisland.game.xp;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.game.xp.GameXpService.Outcome;

/**
 * F1 그랑프리 공통 숙련 경험치 (게임 id {@value #GAME}, 3번작업-추가할일 2장).
 *
 * <p>서버 인정 결과 {@code f1_race_results} (6번 작업 1장, {@code F1RaceResultService}) 만 쓴다 — 브라우저가 보낸 순위 · 시즌 JSON 은 믿지 않는다.
 * 결과는 판이 끝난 뒤 늦은 랩 보고 여유({@code F1LapCheckService.CLOCK_SLACK}) 동안 다시 계산될 수 있어, 끝난 지
 * {@link #SETTLE_DELAY} 가 지난(굳은) 판만 정기 작업이 지급한다.
 * <ul>
 *   <li>서버 인정 완주: 순위 경험치 {@link GameMastery#placementXp} (카트 방과 같음). 서버 인정 완주자가 둘 미만이면(혼자 · AI 상대) 절반.
 *       1위이고 완주자 둘 이상이면 WIN.</li>
 *   <li>미완주 · 이탈 (finished=false): 0 ({@code dnf}).</li>
 *   <li>중복 키: 판 id + 회원 (game_xp_grants UNIQUE) — 정기 작업이 몇 번 돌아도 한 번.</li>
 *   <li>자동 소급 없음: 끝난 지 {@link #LOOKBACK} 이 넘은 판은 건너뛴다 (배포 전 판 · 오래 꺼져 있던 동안의 판).</li>
 * </ul>
 * 시즌: 누적형 시즌 id {@code f1} (레이싱 리그 RP · 카트 시즌과 섞지 않음, {@code GameSeasonStandings}).
 */
@Component
public class F1RaceXp {
    private static final Logger log = LoggerFactory.getLogger(F1RaceXp.class);
    public static final String SOURCE = "F1_RACE";
    public static final String GAME = "f1";
    /** 끝난 뒤 결과가 굳을 때까지 (늦은 랩 여유 2초보다 넉넉히) */
    static final Duration SETTLE_DELAY = Duration.ofSeconds(10);
    /** 이보다 오래전에 끝난 판은 자동으로 주지 않는다 */
    static final Duration LOOKBACK = Duration.ofHours(6);

    private final JdbcClient db;
    private final GameXpService gameXp;
    private final TransactionTemplate tx;
    private final boolean jobEnabled;
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    public F1RaceXp(JdbcClient db, GameXpService gameXp, PlatformTransactionManager manager,
            @Value("${app.game.f1-xp-job.enabled:true}") boolean jobEnabled) {
        this.db = db;
        this.gameXp = gameXp;
        this.tx = new TransactionTemplate(manager);
        this.jobEnabled = jobEnabled;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) {
        this.mainJobGate = gate;
    }

    @Scheduled(fixedDelay = 30_000, initialDelay = 60_000)
    void tick() {
        if (!jobEnabled) return;
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "f1-race-xp", () -> {
            try {
                grantSettled(Instant.now());
            } catch (RuntimeException e) {
                log.warn("f1 race xp job failed", e);
            }
        });
    }

    private record Row(UUID raceId, UUID playerId, boolean finished, Integer position, int finishers, BigDecimal total, double raceSeconds) {
    }

    /** 굳은 판 결과 중 아직 경험치 줄이 없는 것을 지급한다. 지급(시도)한 줄 수. */
    public int grantSettled(Instant now) {
        List<Row> rows = db.sql("""
                SELECT r.race_id, r.player_id, r.finished, r.position, r.finishers, r.total_time,
                       EXTRACT(EPOCH FROM (f.ended_at - f.created_at))::float8
                  FROM f1_race_results r JOIN f1_races f ON f.id = r.race_id
                 WHERE f.ended_at <= :cutoff AND f.ended_at > :since AND f.created_at > :createdSince
                   AND NOT EXISTS (SELECT 1 FROM game_xp_grants g
                                    WHERE g.source_type = :source AND g.source_id = r.race_id::text AND g.player_id = r.player_id)
                 ORDER BY f.ended_at, r.race_id, r.player_id LIMIT 500
                """).param("cutoff", now.minus(SETTLE_DELAY).atOffset(ZoneOffset.UTC)).param("since", now.minus(LOOKBACK).atOffset(ZoneOffset.UTC))
                .param("createdSince", now.minus(LOOKBACK).minus(Duration.ofHours(6)).atOffset(ZoneOffset.UTC)).param("source", SOURCE)
                .query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getBoolean(3),
                        (Integer) rs.getObject(4, Integer.class), rs.getInt(5), rs.getBigDecimal(6), rs.getDouble(7)))
                .list();
        int done = 0;
        for (Row r : rows) {
            Double seconds = r.total() != null ? r.total().doubleValue() : r.raceSeconds();
            Award a = award(r.raceId(), r.playerId(), r.finished(), r.position(), r.finishers(), seconds);
            try {
                tx.execute(s -> gameXp.grant(a));
                done++;
            } catch (RuntimeException e) {
                log.warn("f1 race xp failed race={} player={}", r.raceId(), r.playerId(), e);
            }
        }
        return done;
    }

    /**
     * @param position  서버가 완주자끼리 매긴 순위 (미완주 null)
     * @param finishers 서버 인정 완주자 수 (사람만)
     */
    public static Award award(UUID raceId, UUID playerId, boolean finished, Integer position, int finishers, Double seconds) {
        String id = raceId.toString();
        if (!finished || position == null || position < 1) return new Award(SOURCE, id, playerId, GAME, Outcome.LOSS, 0, "dnf", null, seconds);
        int xp = GameMastery.placementXp(position);
        boolean alone = finishers < 2;
        if (alone) xp /= 2;
        return new Award(SOURCE, id, playerId, GAME, position == 1 && !alone ? Outcome.WIN : Outcome.COMPLETE, xp, null, null, seconds);
    }
}
