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

import com.ssafy.seoulisland.game.season.GameSeasonStandings.Season;
import com.ssafy.seoulisland.game.title.GameTitles;
import com.ssafy.seoulisland.game.title.PlayerTitleService;

/**
 * 게임별 시즌 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계"), {@code RacingSeasonService} 와 같은 모양.
 *
 * <ul>
 *   <li>시즌 = game_seasons 한 줄, 4주. ACTIVE 는 하나뿐이다. 레이싱 리그 시즌(6주 · RP)과 번호를 따로 센다 —
 *       레이싱 시즌은 RP 압축 · 티어와 묶여 있어 섬 미니게임 창으로 쓰기 어렵다.</li>
 *   <li>전환({@link #rollover}): 끝난 시즌 행을 잠그고 한 번만 — 게임별 최종 순위(game_season_results) →
 *       시즌 칭호 (게임 참가 주민이 {@link #MIN_PARTICIPANTS} 명 이상일 때만: 1위 금색 챔피언 칭호, 2위 ~ 상위 10% 시즌 한정 칭호) →
 *       ENDED, 다음 시즌 ACTIVE. 두 번 불러도 두 번째는 끝난 ACTIVE 시즌이 없어 아무것도 하지 않는다.</li>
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
    /** 시즌 1위 챔피언 칭호 색 */
    public static final String CHAMPION_COLOR = "#d4a017";

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final GameSeasonStandings standings;
    private final PlayerTitleService titles;
    private final boolean jobEnabled;

    public GameSeasonService(JdbcClient db, PlatformTransactionManager txManager, GameSeasonStandings standings, PlayerTitleService titles,
            @Value("${app.game.season-job.enabled:true}") boolean jobEnabled) {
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

    /** 끝난 시즌을 모두 정산하고 다음 시즌을 연다. 정산한 시즌 수. */
    public int rollover(Instant now) {
        int settled = 0;
        while (Boolean.TRUE.equals(tx.execute(status -> settleOne(now)))) settled++;
        return settled;
    }

    private boolean settleOne(Instant now) {
        Season s = db.sql("SELECT id, starts_at, ends_at FROM game_seasons WHERE status='ACTIVE' FOR UPDATE")
                .query((rs, i) -> new Season(rs.getInt(1), rs.getObject(2, OffsetDateTime.class).toInstant(),
                        rs.getObject(3, OffsetDateTime.class).toInstant()))
                .optional().orElse(null);
        if (s == null || s.endsAt().isAfter(now)) return false;

        // 1. 게임별 최종 순위
        db.sql(GameSeasonStandings.RANKED + """
                INSERT INTO game_season_results(season, game_id, player_id, rank, total, score, nickname)
                SELECT :season, game_id, player_id, rank, total, score, nickname FROM ranked
                ON CONFLICT DO NOTHING
                """).param("start", GameSeasonStandings.utc(s.startsAt())).param("end", GameSeasonStandings.utc(s.endsAt()))
                .param("season", s.id()).update();

        // 2. 시즌 칭호 (참가 하한 이상인 게임만)
        List<Map.Entry<String, Integer>> games = db.sql("SELECT game_id, MAX(total) FROM game_season_results WHERE season=? GROUP BY game_id")
                .param(s.id()).query((rs, i) -> Map.entry(rs.getString(1), rs.getInt(2))).list();
        int granted = 0;
        for (var game : games) {
            int k = topCount(game.getValue());
            if (k == 0) continue;
            List<Map.Entry<UUID, Integer>> winners = db.sql(
                    "SELECT player_id, rank FROM game_season_results WHERE season=? AND game_id=? AND rank<=? ORDER BY rank")
                    .params(s.id(), game.getKey(), k).query((rs, i) -> Map.entry(rs.getObject(1, UUID.class), rs.getInt(2))).list();
            for (var w : winners) {
                boolean champion = w.getValue() == 1;
                if (titles.grantSeason(w.getKey(), game.getKey(), s.id(), GameTitles.seasonCode(game.getKey(), s.id(), champion),
                        GameTitles.seasonLabel(game.getKey(), s.id(), champion), champion ? CHAMPION_COLOR : null)) granted++;
            }
        }

        // 3. 다음 시즌 (지금이 들어 있는 4주 칸)
        Instant nextStart = s.endsAt();
        while (!nextStart.plus(LENGTH).isAfter(now)) nextStart = nextStart.plus(LENGTH);
        OffsetDateTime at = GameSeasonStandings.utc(now);
        db.sql("UPDATE game_seasons SET status='ENDED', settled_at=? WHERE id=?").params(at, s.id()).update();
        db.sql("INSERT INTO game_seasons(id, starts_at, ends_at, status) VALUES (?, ?, ?, 'ACTIVE')")
                .params(s.id() + 1, GameSeasonStandings.utc(nextStart), GameSeasonStandings.utc(nextStart.plus(LENGTH))).update();
        log.info("game season {} settled: {} games, {} titles", s.id(), games.size(), granted);
        return true;
    }
}
