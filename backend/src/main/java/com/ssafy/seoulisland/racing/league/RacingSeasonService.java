package com.ssafy.seoulisland.racing.league;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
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

import com.ssafy.seoulisland.racing.league.RacingRewardService.Grant;

import tools.jackson.databind.JsonNode;

/**
 * 레이싱 리그 6a 시즌 (docs/designs/racing-league.md 3-1 · 7-2).
 *
 * <ul>
 * <li>시즌 = racing_seasons 한 줄, 6주. ACTIVE 는 하나뿐이다.
 * <li>전환({@link #rollover}): 끝난 시즌 행을 잠그고 한 번만 — 티어별 최종 순위(racing_season_results) →
 *     시즌 보상(다이아 1~3위 헬멧 · 칭호 · 황금 리버리, 다이아 상위 10 트로피, 티어 상위 10% 시즌 배지) →
 *     RP 압축(rp × 0.5 + 250, 티어 유지, 승급전/강등전 초기화) → ENDED, 다음 시즌 ACTIVE.
 *     두 번 불러도 두 번째는 끝난 ACTIVE 시즌이 없어 아무것도 하지 않는다.
 * <li>오늘의 서킷({@link #settleDaily}): (날짜, 티어) 한 번만 — 그날 daily 맵 최고 랩 1위에게 다음날 칭호 + 코인(하루 한도 안).
 * <li>정기 작업은 5분마다 둘 다 부른다 (app.racing.season-job.enabled=false 면 끔 — 테스트).
 * </ul>
 */
@Service
public class RacingSeasonService {

    /** 예약 작업 관문: main 역할에서만 · advisory lock 으로 한 번만 (1번 작업 3단계). new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }
    private static final Logger log = LoggerFactory.getLogger(RacingSeasonService.class);
    static final Map<String, String> TIER_NAME = Map.of("silver", "Z카트", "gold", "투어링 클래스", "platinum", "GT3 클래스", "diamond", "F1");

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final RacingRewardService rewards;
    private final boolean jobEnabled;

    public RacingSeasonService(JdbcClient db, PlatformTransactionManager txManager, RacingRewardService rewards,
            @Value("${app.racing.season-job.enabled:true}") boolean jobEnabled) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.rewards = rewards;
        this.jobEnabled = jobEnabled;
    }

    public record Season(int id, Instant startsAt, Instant endsAt) {
    }

    /** 지금 시즌 (ACTIVE). */
    public Season current() {
        return db.sql("SELECT id, starts_at, ends_at FROM racing_seasons WHERE status='ACTIVE'")
                .query((rs, i) -> new Season(rs.getInt(1), rs.getObject(2, OffsetDateTime.class).toInstant(), rs.getObject(3, OffsetDateTime.class).toInstant()))
                .single();
    }

    @Scheduled(fixedDelay = 300_000, initialDelay = 60_000)
    void tick() {
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "racing-season", this::tickNow);
    }

    void tickNow() {
        if (!jobEnabled) return;
        Instant now = Instant.now();
        try {
            rollover(now);
            settleDaily(LocalDate.now(RacingLeagueService.KST).minusDays(1), now);
        } catch (RuntimeException e) {
            log.warn("racing season job failed", e);
        }
    }

    /** 끝난 시즌을 모두 정산하고 다음 시즌을 연다. 정산한 시즌 수. */
    public int rollover(Instant now) {
        int settled = 0;
        while (Boolean.TRUE.equals(tx.execute(status -> settleOne(now)))) settled++;
        return settled;
    }

    private boolean settleOne(Instant now) {
        Season s = db.sql("SELECT id, starts_at, ends_at FROM racing_seasons WHERE status='ACTIVE' FOR UPDATE")
                .query((rs, i) -> new Season(rs.getInt(1), rs.getObject(2, OffsetDateTime.class).toInstant(), rs.getObject(3, OffsetDateTime.class).toInstant()))
                .optional().orElse(null);
        if (s == null || s.endsAt().isAfter(now)) return false;
        JsonNode rules = RacingRewardService.RULES;
        Instant nextEnd = s.endsAt().plus(Duration.ofDays(7L * rules.path("seasonWeeks").asInt(6)));
        OffsetDateTime at = utc(now);

        // 1. 티어별 최종 순위
        db.sql("""
                INSERT INTO racing_season_results(season, player_id, tier, rank, rp, nickname)
                SELECT p.season, p.player_id, p.tier,
                  ROW_NUMBER() OVER (PARTITION BY p.tier ORDER BY p.rp DESC, p.updated_at, p.player_id), p.rp, pl.nickname
                FROM racing_profiles p JOIN players pl ON pl.id = p.player_id
                WHERE p.season = ? AND p.ranked_games > 0
                ON CONFLICT DO NOTHING
                """).param(s.id()).update();

        // 2. 시즌 보상
        JsonNode season = rules.path("season");
        for (JsonNode pod : season.path("podium")) {
            UUID winner = finisher(s.id(), "diamond", pod.path("rank").asInt());
            if (winner == null) continue;
            String helmet = pod.path("helmet").asString();
            rewards.grant(winner, new Grant("season:" + s.id() + ":helmet", "item", helmet, "시즌 " + s.id() + " " + itemName(helmet), s.id(), 0, null));
            rewards.grant(winner, new Grant("season:" + s.id() + ":title", "title", null, pod.path("title").asString(), s.id(), 0, nextEnd));
            if (pod.hasNonNull("livery")) {
                String livery = pod.path("livery").asString();
                rewards.grant(winner, new Grant("livery:" + livery, "livery", livery, rules.path("liveries").path(livery).path("label").asString(), s.id(), 0, null));
            }
        }
        String trophy = season.path("diamondTopItem").asString();
        for (UUID p : top(s.id(), "diamond", season.path("diamondTop").asInt()))
            rewards.grant(p, new Grant("season:" + s.id() + ":trophy", "item", trophy, "시즌 " + s.id() + " " + itemName(trophy), s.id(), 0, null));
        UUID badgeSeason = badgeSeason(s, at);
        Map<String, String> emoji = RacingRewardService.badgeEmoji();
        for (String tier : RacingLeagueData.TIERS) {
            int n = db.sql("SELECT COUNT(*) FROM racing_season_results WHERE season=? AND tier=?").params(s.id(), tier).query(Integer.class).single();
            if (n == 0) continue;
            int k = Math.max(1, (int) Math.ceil(n * season.path("tierTopShare").asDouble()));
            String label = "S" + s.id() + " " + TIER_NAME.get(tier) + " 상위10%";
            for (UUID p : top(s.id(), tier, k)) {
                db.sql("INSERT INTO player_race_badges(player_id, badge_code, season_id, label, emoji) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
                        .params(p, "league-s" + s.id() + "-" + tier, badgeSeason, label, emoji.get(tier)).update();
                rewards.grant(p, new Grant("season:" + s.id() + ":badge", "badge", tier, label, s.id(), 0, null));
            }
        }

        // 3. RP 압축 (티어 유지) · 다음 시즌으로
        JsonNode c = rules.path("compress");
        db.sql("""
                UPDATE racing_profiles SET season = ?, rp = LEAST(1000, GREATEST(0, FLOOR(rp * ? + ?)))::smallint,
                  series = NULL, series_games = 0, series_wins = 0, ranked_games = 0, updated_at = ?
                WHERE season = ?
                """).params(s.id() + 1, c.path("keep").asDouble(), c.path("add").asDouble(), at, s.id()).update();
        db.sql("UPDATE racing_seasons SET status='ENDED', settled_at=?, badge_season_id=? WHERE id=?").params(at, badgeSeason, s.id()).update();
        db.sql("INSERT INTO racing_seasons(id, starts_at, ends_at, status) VALUES (?, ?, ?, 'ACTIVE')")
                .params(s.id() + 1, utc(s.endsAt()), utc(nextEnd)).update();
        log.info("racing season {} settled", s.id());
        return true;
    }

    /** 시즌 배지(player_race_badges)가 가리킬 race_seasons 행 (끝난 시즌으로 하나). */
    private UUID badgeSeason(Season s, OffsetDateTime at) {
        String code = "league-s" + s.id();
        db.sql("""
                INSERT INTO race_seasons(code, name, status, tracks, badge_code, badge_label, badge_emoji, reward_top, started_at, ended_at)
                VALUES (?, ?, 'ENDED', '[]'::jsonb, ?, ?, '🏁', 10, ?, ?) ON CONFLICT (code) DO NOTHING
                """).params(code, "레이싱 리그 시즌 " + s.id(), code, "레이싱 리그 S" + s.id(), utc(s.startsAt()), at).update();
        return db.sql("SELECT id FROM race_seasons WHERE code=?").param(code).query(UUID.class).single();
    }

    private UUID finisher(int season, String tier, int rank) {
        return db.sql("SELECT player_id FROM racing_season_results WHERE season=? AND tier=? AND rank=?").params(season, tier, rank)
                .query(UUID.class).optional().orElse(null);
    }

    private List<UUID> top(int season, String tier, int n) {
        return db.sql("SELECT player_id FROM racing_season_results WHERE season=? AND tier=? AND rank<=? ORDER BY rank").params(season, tier, n)
                .query(UUID.class).list();
    }

    private static String itemName(String id) {
        return switch (id) {
            case "racing_helmet_gold" -> "황금 헬멧";
            case "racing_helmet_silver" -> "은 헬멧";
            case "racing_helmet_bronze" -> "동 헬멧";
            case "racing_trophy_season" -> "F1 트로피";
            default -> id;
        };
    }

    /**
     * 오늘의 서킷 1위 정산 (그날이 끝난 뒤). 티어마다 (날짜, 티어) 한 번만.
     * 1위 = 그날 daily 맵에서 완주한 판의 최고 랩이 가장 빠른 사람 → 다음날 하루 칭호 + 코인(게임 보상 하루 한도 안).
     */
    public int settleDaily(LocalDate day, Instant now) {
        if (!day.isBefore(now.atZone(RacingLeagueService.KST).toLocalDate())) return 0; // 끝난 날만
        int paid = 0;
        JsonNode daily = RacingRewardService.RULES.path("daily");
        Instant expires = day.plusDays(2).atStartOfDay(RacingLeagueService.KST).toInstant();
        for (String tier : RacingLeagueData.TIERS) {
            Boolean got = tx.execute(status -> {
                String map = "daily-" + tier + "-" + day;
                UUID winner = db.sql("""
                        SELECT player_id FROM racing_results WHERE map_id=? AND tier=? AND NOT dnf AND best_lap_time IS NOT NULL
                        ORDER BY best_lap_time, created_at, id LIMIT 1
                        """).params(map, tier).query(UUID.class).optional().orElse(null);
                int fresh = db.sql("INSERT INTO racing_daily_settlements(day, tier, winner_id, settled_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
                        .params(day, tier, winner, utc(now)).update();
                if (fresh == 0 || winner == null) return false;
                String code = "daily:" + tier + ":" + day;
                rewards.grant(winner, new Grant(code, "title", map, daily.path("title").asString(), null, daily.path("coins").asLong(), expires));
                return true;
            });
            if (Boolean.TRUE.equals(got)) paid++;
        }
        return paid;
    }

    /** RP 압축 식 (프런트 표시 · 테스트용). */
    static int compress(int rp) {
        JsonNode c = RacingRewardService.RULES.path("compress");
        return BigDecimal.valueOf(rp * c.path("keep").asDouble() + c.path("add").asDouble()).setScale(0, RoundingMode.FLOOR).intValue();
    }

    private static OffsetDateTime utc(Instant t) {
        return t.truncatedTo(ChronoUnit.MICROS).atOffset(ZoneOffset.UTC);
    }
}
