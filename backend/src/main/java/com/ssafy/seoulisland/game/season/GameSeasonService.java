package com.ssafy.seoulisland.game.season;

import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.SeasonRewards;
import com.ssafy.seoulisland.game.season.GameSeasonStandings.Season;
import com.ssafy.seoulisland.game.title.GameTitles;
import com.ssafy.seoulisland.game.title.PlayerTitleService;

/**
 * 게임별 시즌 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계"), {@code RacingSeasonService} 와 같은 모양.
 *
 * <ul>
 *   <li>시즌 = game_seasons 한 줄, 4주. ACTIVE 는 하나뿐이다. 레이싱 리그 시즌(6주 · RP)과 번호를 따로 센다 —
 *       레이싱 시즌은 RP 압축 · 티어와 묶여 있어 섬 미니게임 창으로 쓰기 어렵다.</li>
 *   <li>전환({@link #rollover}): 끝난 시즌 행을 잠그고 한 트랜잭션에서 한 번만 — 게임별 최종 순위(game_season_results, plays) →
 *       받을 보상 줄(game_season_rewards PENDING) → ENDED, 다음 시즌 ACTIVE.</li>
 *   <li>보상 ({@link #payPending}, 줄마다 따로): 그 게임 시즌 {@link #MIN_PLAYS}판 이상 = 참가 보상 {@link #PARTICIPATION_COINS}냥,
 *       그중 (참가 조건을 채운 주민이 {@link #MIN_PARTICIPANTS} 명 이상인 게임만) 1위 금색 챔피언 칭호 · 상위 10% 시즌 한정 칭호.
 *       서버가 지급 도중 꺼져도 다음 번에 남은 줄만 준다.</li>
 *   <li>서버가 오래 꺼져 있었으면 다음 시즌은 지금이 들어 있는 4주 칸에서 시작한다 (빈 시즌을 줄줄이 만들지 않음, 번호는 이어짐).</li>
 *   <li>시즌 랭킹만 새로 시작한다. 영구 경험치 · 영구 칭호 · 받은 시즌 칭호는 그대로다.</li>
 *   <li>정기 작업은 5분마다 (app.game.season-job.enabled=false 면 끔 — 테스트).</li>
 * </ul>
 */
@Service
public class GameSeasonService {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }
    private static final Logger log = LoggerFactory.getLogger(GameSeasonService.class);
    /** 시즌 길이 */
    public static final Duration LENGTH = Duration.ofDays(28);
    /** 시즌 칭호를 주는 게임 참가 주민 수 하한 (몇 명뿐인 게임에서 칭호가 거저 나가지 않게) */
    public static final int MIN_PARTICIPANTS = 5;
    /** 시즌 한정 칭호를 받는 상위 비율 (올림, 1위 포함) */
    public static final double TOP_SHARE = 0.10;
    /** 시즌 보상(참가 · 상위 10% · 1위)을 받는 그 게임 시즌 최소 인정 판 수 */
    public static final int MIN_PLAYS = 3;
    /** 참가 조건을 채운 게임마다 주는 냥 (소량) */
    public static final int PARTICIPATION_COINS = 30;
    /** 참가 냥 멱등 행 종류 (business_operations, 키 = game-season:{보상 줄 id}) */
    static final String OPERATION_TYPE = "GAME_SEASON_REWARD";
    /** 보상 한 줄 지급 재시도 한도 (넘으면 FAILED) */
    static final int MAX_ATTEMPTS = 5;
    /** 시즌 1위 챔피언 칭호 색 */
    public static final String CHAMPION_COLOR = "#d4a017";

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final GameSeasonStandings standings;
    private final PlayerTitleService titles;
    private final boolean jobEnabled;
    private final SeasonRewards rewards;

    public GameSeasonService(JdbcClient db, PlatformTransactionManager txManager, GameSeasonStandings standings, PlayerTitleService titles,
            SeasonRewards rewards, @Value("${app.game.season-job.enabled:true}") boolean jobEnabled) {
        this.rewards = rewards;
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.standings = standings;
        this.titles = titles;
        this.jobEnabled = jobEnabled;
    }

    /** 상위 10% 인원 (올림). 참가 주민이 하한보다 적으면 0. */
    public static int topCount(int total) {
        if (total < MIN_PARTICIPANTS) return 0;
        return Math.max(1, (int) Math.ceil(total * TOP_SHARE));
    }

    @Scheduled(fixedDelay = 300_000, initialDelay = 90_000)
    void tick() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "game-season", this::tickNow);
    }

    void tickNow() {
        if (!jobEnabled) return;
        try {
            rollover(Instant.now());
        } catch (RuntimeException e) {
            log.warn("game season job failed", e);
        }
    }

    /** 끝난 시즌을 모두 정산하고 다음 시즌을 연 뒤, 남은 보상 줄을 지급한다. 정산한 시즌 수. */
    public int rollover(Instant now) {
        int settled = 0;
        while (Boolean.TRUE.equals(tx.execute(status -> settleOne(now)))) settled++;
        payPending();
        return settled;
    }

    /**
     * 끝난 시즌 하나를 고정한다 (한 트랜잭션): 최종 순위 · 받을 보상 줄(PENDING) → ENDED → 다음 시즌 ACTIVE.
     * 보상 지급은 {@link #payPending} 이 한 줄씩 따로 한다.
     */
    private boolean settleOne(Instant now) {
        Season s = db.sql("SELECT id, starts_at, ends_at FROM game_seasons WHERE status='ACTIVE' FOR UPDATE")
                .query((rs, i) -> new Season(rs.getInt(1), rs.getObject(2, OffsetDateTime.class).toInstant(),
                        rs.getObject(3, OffsetDateTime.class).toInstant()))
                .optional().orElse(null);
        if (s == null || s.endsAt().isAfter(now)) return false;

        // 1. 게임별 최종 순위 (판 수 포함)
        db.sql(GameSeasonStandings.RANKED + """
                INSERT INTO game_season_results(season, game_id, player_id, rank, total, score, nickname, plays)
                SELECT :season, game_id, player_id, rank, total, score, nickname, plays FROM ranked
                ON CONFLICT DO NOTHING
                """).param("start", GameSeasonStandings.utc(s.startsAt())).param("end", GameSeasonStandings.utc(s.endsAt()))
                .param("season", s.id()).update();

        // 2. 받을 보상 줄: 최소 참가(판 수)를 채운 주민만, 그 안에서 다시 줄 세워 상위 10% · 1위
        int rewards = db.sql("""
                WITH eligible AS (
                    SELECT game_id, player_id,
                           ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY rank) AS erank,
                           COUNT(*) OVER (PARTITION BY game_id) AS ecount
                      FROM game_season_results WHERE season = :season AND plays >= :minPlays
                ), picked AS (
                    SELECT game_id, player_id, 'PARTICIPATION' AS kind, :coins AS coins FROM eligible
                    UNION ALL
                    SELECT game_id, player_id, CASE WHEN erank = 1 THEN 'CHAMPION' ELSE 'TOP10' END, 0 FROM eligible
                     WHERE ecount >= :minParticipants AND erank <= GREATEST(1, CEIL(ecount * :share))
                )
                INSERT INTO game_season_rewards(season, game_id, player_id, kind, coins)
                SELECT :season, game_id, player_id, kind, coins FROM picked
                ON CONFLICT DO NOTHING
                """).param("season", s.id()).param("minPlays", MIN_PLAYS).param("coins", PARTICIPATION_COINS)
                .param("minParticipants", MIN_PARTICIPANTS).param("share", TOP_SHARE).update();

        // 3. 이전 시즌 종료와 다음 시즌 (지금이 들어 있는 4주 칸) 은 같은 트랜잭션
        Instant nextStart = s.endsAt();
        while (!nextStart.plus(LENGTH).isAfter(now)) nextStart = nextStart.plus(LENGTH);
        OffsetDateTime at = GameSeasonStandings.utc(now);
        db.sql("UPDATE game_seasons SET status='ENDED', settled_at=? WHERE id=?").params(at, s.id()).update();
        db.sql("INSERT INTO game_seasons(id, starts_at, ends_at, status) VALUES (?, ?, ?, 'ACTIVE')")
                .params(s.id() + 1, GameSeasonStandings.utc(nextStart), GameSeasonStandings.utc(nextStart.plus(LENGTH))).update();
        log.info("game season {} frozen: {} reward rows", s.id(), rewards);
        return true;
    }

    private record Pending(UUID id, int season, String gameId, UUID playerId, String kind, int coins) {
    }

    /**
     * PENDING 보상 줄을 한 줄씩 (각자 트랜잭션) 지급한다. 도중에 꺼져도 다음 번에 남은 줄만 — 칭호는 (주민, 코드) 유일,
     * 냥은 줄이 GRANTED 로 바뀌는 트랜잭션 안에서만 넣으므로 두 번 나가지 않는다.
     * {@value #MAX_ATTEMPTS}번 실패한 줄은 FAILED (관리자 화면에서 확인 · 재시도). 지급한 줄 수.
     */
    public int payPending() {
        int paid = 0;
        while (true) {
            List<UUID> batch = db.sql("SELECT id FROM game_season_rewards WHERE status='PENDING' ORDER BY season, game_id, kind LIMIT 200")
                    .query(UUID.class).list();
            if (batch.isEmpty()) break;
            int before = paid;
            for (UUID id : batch) {
                try {
                    if (Boolean.TRUE.equals(tx.execute(status -> payOne(id)))) paid++;
                } catch (RuntimeException e) {
                    tx.executeWithoutResult(status -> db.sql("""
                            UPDATE game_season_rewards SET attempts = attempts + 1, last_error = ?,
                              status = CASE WHEN attempts + 1 >= ? THEN 'FAILED' ELSE status END WHERE id = ?
                            """).params(String.valueOf(e.getMessage()), MAX_ATTEMPTS, id).update());
                    log.warn("game season reward failed id={}", id, e);
                }
            }
            if (paid == before) break; // 이번 묶음이 모두 실패 → 다음 정기 작업에서 다시
        }
        db.sql("""
                UPDATE game_seasons g SET rewards_done_at = now()
                 WHERE g.status = 'ENDED' AND g.rewards_done_at IS NULL
                   AND NOT EXISTS (SELECT 1 FROM game_season_rewards r WHERE r.season = g.id AND r.status = 'PENDING')
                """).update();
        return paid;
    }

    private boolean payOne(UUID id) {
        Pending p = db.sql("""
                SELECT id, season, game_id, player_id, kind, coins FROM game_season_rewards WHERE id=? AND status='PENDING' FOR UPDATE SKIP LOCKED
                """).param(id).query((rs, i) -> new Pending(rs.getObject(1, UUID.class), rs.getInt(2), rs.getString(3), rs.getObject(4, UUID.class),
                        rs.getString(5), rs.getInt(6)))
                .optional().orElse(null);
        if (p == null) return false;
        String code = null;
        if (!"PARTICIPATION".equals(p.kind())) {
            boolean champion = "CHAMPION".equals(p.kind());
            code = GameTitles.seasonCode(p.gameId(), p.season(), champion);
            titles.grantSeason(p.playerId(), p.gameId(), p.season(), code, GameTitles.seasonLabel(p.gameId(), p.season(), champion),
                    champion ? CHAMPION_COLOR : null);
        }
        if (p.coins() > 0 && db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(p.playerId()).query(UUID.class).optional().isPresent()) {
            // 시즌 보상 (13번 7장): 멱등 행 (줄마다 한 번) + SEASON_REWARD · 하루 한도 밖 · 시즌 상한 · 수입 원장 (예약 작업이라 활동일은 안 남김)
            Instant now = Instant.now();
            UUID op = UUID.randomUUID();
            int opened = db.sql("""
                    INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                    VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?) ON CONFLICT DO NOTHING
                    """).params(op, p.playerId(), OPERATION_TYPE, "game-season:" + p.id(), "0".repeat(64), GameSeasonStandings.utc(now)).update();
            if (opened == 1)
                rewards.pay(p.playerId(), SeasonRewards.sourceOf(p.gameId()), p.coins(), p.id(), op, now, false, false);
        }
        db.sql("UPDATE game_season_rewards SET status='GRANTED', granted_at=now(), title_code=?, attempts=attempts+1 WHERE id=?")
                .params(code, p.id()).update();
        return true;
    }
}
