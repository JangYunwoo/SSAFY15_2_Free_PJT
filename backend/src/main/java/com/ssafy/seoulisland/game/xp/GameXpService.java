package com.ssafy.seoulisland.game.xp;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.title.GameTitles;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

/**
 * 게임별 영구 경험치 · 숙련 레벨 (player_game_xp · game_xp_grants, 메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
 *
 * <p>서버가 검증한 판만 쌓는다: 미니게임 티켓 ACCEPTED ({@code MinigameService}), 서바이벌 정산 ({@code SurvivalResults}),
 * 오리배 방 정산 ({@code DuckboatResults}), 레이싱 결과 ({@code RacingXpService.award} 가 함께 부름 → 게임 id {@code kart}).
 * {@link #grant} 는 결과를 저장하는 쪽 트랜잭션 안에서만 부른다.
 *
 * <p>어뷰징 막기:
 * <ul>
 *   <li>같은 판(source_type · source_id · 주민) 두 번 = UNIQUE 로 0 (재전송 · 재정산)</li>
 *   <li>{@value #MIN_SECONDS}초보다 짧은 판 = 0 ({@code too_short})</li>
 *   <li>같은 게임 {@value #LOSS_WINDOW_MINUTES}분 안 패배 {@value #LOSS_STREAK}번 뒤 패배 = 0 ({@code repeat_loss})</li>
 *   <li>잠수 · 대신 몰아 준(봇) 참가자 = 부르는 쪽이 0 ({@code inactive})</li>
 *   <li>실제 플레이 시간 분당 {@value #XP_PER_MINUTE_CAP} 넘게는 못 받음 ({@code time_cap}) — 짧은 판이 긴 판보다 시간당 더 받지 않게</li>
 *   <li>한 게임 하루(한국 시간) {@value #DAILY_SOFT_CAP} 넘으면 절반 ({@code daily_soft_cap})</li>
 * </ul>
 * 거절된 판(점수 상한 · 너무 빠름 · 만료)은 부르지 않으므로 경험치가 없다.
 *
 * <p>레벨이 오르면 {@link GameLevelUpEvent} 를 같은 트랜잭션에서 발행한다 (칭호 10 · 25 · 50 은 여기서 받는다).
 */
@Service
public class GameXpService {
    public static final String MINIGAME = "MINIGAME";
    public static final String SURVIVAL = "SURVIVAL";
    public static final String DUCKBOAT_ROOM = "DUCKBOAT_ROOM";
    public static final String RACING = "RACING";
    /** 레이싱 리그 · 방 결과가 쌓이는 게임 id (GameCatalog "kart") */
    public static final String RACING_GAME = "kart";

    /** 판이 아닌 보너스 경험치 (물고기 도감 최초 등록 등) — 판 수(plays)를 늘리지 않는다 */
    static final java.util.Set<String> BONUS_SOURCES = java.util.Set.of("FISH_DEX");
    static final int MIN_SECONDS = 8;
    static final int LOSS_WINDOW_MINUTES = 10;
    static final int LOSS_STREAK = 3;
    static final int DAILY_SOFT_CAP = 600;
    /** 실제 플레이 1분당 최대 경험치 (시간당 540 → Lv 50 까지 12~18시간). 건설은 완공 판수에 맞춘 고정 성장이라 뺀다. */
    static final int XP_PER_MINUTE_CAP = 9;
    /** 순위 없는 혼자 레이스 완주 = 8명 경기 꼴찌와 같은 3점. */
    static final int UNRANKED_FINISH_POINTS = 3;
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    public enum Outcome { WIN, COMPLETE, LOSS }

    /** 한 판 몫. xp 는 깎기 전 기본 값, reason 은 부르는 쪽이 이미 0 으로 정한 이유 (inactive 등). seconds · score 는 모르면 null. */
    public record Award(String sourceType, String sourceId, UUID playerId, String gameId, Outcome outcome, int xp, String reason,
            Integer score, Double seconds) {
        public Award withSource(String type, String id) {
            return new Award(type, id, playerId, gameId, outcome, xp, reason, score, seconds);
        }
    }

    /** 실제로 쌓인 결과. duplicate = 이미 받은 판이라 아무것도 안 바뀜. */
    public record XpChange(String gameId, int gained, int xp, int levelBefore, int level, String tier, String reason, boolean duplicate) {
        public boolean leveledUp() {
            return level > levelBefore;
        }
    }

    /** 다음 칭호 레벨까지 (다 닿았으면 null). title = 그 레벨에서 받는 숙련 칭호 문구. */
    public record Milestone(int level, int xpRequired, int xpRemaining, String title) {
    }

    /**
     * {@code GET /api/v1/me/games/progress} 한 줄.
     *
     * @param best      가장 높은 인정 점수 (점수가 없는 게임 · 기록 전이면 null)
     * @param lastGrant 이 게임 마지막 경험치 지급 근거 (한 게임 조회에서만, 전체 목록 · 기록 전이면 null) — 결과 화면 "왜 이만큼"
     */
    public record GameProgress(String gameId, String title, int xp, int level, String tier, String tierLabel, int levelXp, Integer nextLevelXp,
            int plays, int wins, Integer best, Milestone nextMilestone, LastGrant lastGrant) {
        GameProgress with(LastGrant last) {
            return new GameProgress(gameId, title, xp, level, tier, tierLabel, levelXp, nextLevelXp, plays, wins, best, nextMilestone, last);
        }
    }

    /** 마지막 지급 한 줄: 받은 경험치 · 결과(WIN/COMPLETE/LOSS) · 줄어든 이유(time_cap · left 등, 없으면 null) · 시각 */
    public record LastGrant(String id, int xp, String outcome, String reason, String at) {
    }

    private final JdbcClient db;
    private final ApplicationEventPublisher events;
    /** 이 서버가 뜬 뒤 같은 판 재전송 · 재정산으로 막은 횟수 (관리자 지표) */
    private final java.util.concurrent.atomic.AtomicLong duplicateBlocks = new java.util.concurrent.atomic.AtomicLong();

    public long duplicateBlocks() {
        return duplicateBlocks.get();
    }

    public GameXpService(JdbcClient db, ApplicationEventPublisher events) {
        this.db = db;
        this.events = events;
    }

    /** 기능 플래그 (배포 · 롤백): 전체 끄기 · 게임별 끄기. 끄면 새 지급만 멈추고 쌓인 경험치 · 칭호 · 기록은 그대로다. */
    private volatile boolean enabled = true;
    private volatile java.util.Set<String> disabledGames = java.util.Set.of();

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void flags(@org.springframework.beans.factory.annotation.Value("${app.game.xp.enabled:true}") boolean enabled,
            @org.springframework.beans.factory.annotation.Value("${app.game.xp.disabled-games:}") String disabledGames) {
        flags(enabled, java.util.Arrays.stream(disabledGames.split(",")).map(String::trim).filter(s -> !s.isEmpty())
                .collect(java.util.stream.Collectors.toUnmodifiableSet()));
    }

    /** 운영 중 바꾸기 (관리자 · 테스트) */
    public void flags(boolean enabled, java.util.Set<String> disabledGames) {
        this.enabled = enabled;
        this.disabledGames = java.util.Set.copyOf(disabledGames);
    }

    /** 이 게임에 지금 새 경험치를 주는가 */
    public boolean granting(String gameId) {
        return enabled && !disabledGames.contains(gameId);
    }

    public boolean enabled() {
        return enabled;
    }

    public java.util.Set<String> disabledGames() {
        return disabledGames;
    }

    // ------------------------------------------------------------------ 게임별 기본 경험치

    /** 미니게임 ACCEPTED 판: 0점 = 패배 2, 아니면 8 + 점수 크기(최대 7) + 개인 최고 5. */
    public static Award minigame(UUID ticketId, UUID playerId, String gameId, int score, boolean newBest, double seconds) {
        if (score <= 0) return new Award(MINIGAME, ticketId.toString(), playerId, gameId, Outcome.LOSS, 2, null, score, seconds);
        int size = (int) Math.min(7, Math.floor(Math.log(1 + score) / Math.log(2) / 2));
        return new Award(MINIGAME, ticketId.toString(), playerId, gameId, Outcome.COMPLETE, 8 + size + (newBest ? 5 : 0), null, score, seconds);
    }

    /** 서바이벌 정산: 기여 조건(30초 · 피해 또는 부활)을 못 채운 참가자 0, 아니면 10 + 30초마다 2(최대 20) + 보스 5(최대 10). */
    public static Award survival(UUID runId, UUID playerId, boolean coop, boolean eligible, int activeSeconds, int bosses, int score) {
        String game = coop ? "survivalcoop" : "survival";
        if (!eligible) return new Award(SURVIVAL, runId.toString(), playerId, game, Outcome.LOSS, 0, "inactive", null, (double) activeSeconds);
        int xp = 10 + Math.min(20, activeSeconds / 30 * 2) + Math.min(10, bosses * 5);
        return new Award(SURVIVAL, runId.toString(), playerId, game, Outcome.COMPLETE, xp, null, score, (double) activeSeconds);
    }

    /** 오리배 방: 대신 몰아 준(봇) 참가자 0, 미완주 0 ({@code dnf}), 완주는 순위 경험치 ({@link GameMastery#placementXp}). */
    public static Award duckboatRoom(UUID roomId, UUID playerId, Integer rank, boolean finished, boolean bot, Double seconds) {
        if (bot) return new Award(DUCKBOAT_ROOM, roomId.toString(), playerId, "duckboat", Outcome.LOSS, 0, "inactive", null, seconds);
        if (!finished || rank == null || rank < 1) return new Award(DUCKBOAT_ROOM, roomId.toString(), playerId, "duckboat", Outcome.LOSS, 0, "dnf", null, seconds);
        return new Award(DUCKBOAT_ROOM, roomId.toString(), playerId, "duckboat", rank == 1 ? Outcome.WIN : Outcome.COMPLETE,
                GameMastery.placementXp(rank), null, null, seconds);
    }

    /**
     * 레이싱: 미완주 = 0 ({@code dnf}, 정상 완주만 숙련), 완주는 순위 경험치 (1위 10 · 한 순위마다 -1 · 최소 1, × 배율 4).
     * 순위가 없는 혼자 완주(AI 0 · 아케이드)는 {@value #UNRANKED_FINISH_POINTS}점짜리. points(레이싱 리그 점수)는 쓰지 않는다.
     * 3분 판이면 분당 상한 9 로 판당 27 이라 4위까지는 상한에 닿는다 — 시간당 15판이면 Lv 50 까지 상위권 약 17시간 · 8위만 하면 약 38시간.
     */
    public static Award racing(UUID raceId, UUID playerId, int points, Integer place, boolean finished, Double seconds) {
        if (!finished) return new Award(RACING, raceId.toString(), playerId, RACING_GAME, Outcome.LOSS, 0, "dnf", null, seconds);
        boolean win = place != null && place == 1;
        int xp = place != null && place >= 1 ? GameMastery.placementXp(place) : UNRANKED_FINISH_POINTS * GameMastery.placementMultiplier();
        return new Award(RACING, raceId.toString(), playerId, RACING_GAME, win ? Outcome.WIN : Outcome.COMPLETE, xp, null, null, seconds);
    }

    // ------------------------------------------------------------------ 쌓기

    /** 한 판 몫을 쌓는다. 결과 저장과 같은 트랜잭션에서만 부른다. */
    public XpChange grant(Award a) {
        Instant now = Instant.now();
        String gameId = a.gameId();
        boolean seen = db.sql("SELECT EXISTS(SELECT 1 FROM game_xp_grants WHERE source_type=? AND source_id=? AND player_id=?)")
                .params(a.sourceType(), a.sourceId(), a.playerId()).query(Boolean.class).single();
        if (seen) {
            duplicateBlocks.incrementAndGet();
            return unchanged(a.playerId(), gameId);
        }
        if (!granting(gameId)) {
            XpChange now0 = unchanged(a.playerId(), gameId);
            return new XpChange(gameId, 0, now0.xp(), now0.level(), now0.level(), now0.tier(), "disabled", false);
        }

        int xp = Math.max(0, a.xp());
        String reason = a.reason();
        if (xp > 0 && a.seconds() != null && a.seconds() < MIN_SECONDS) {
            xp = 0;
            reason = "too_short";
        }
        if (xp > 0 && a.seconds() != null && !"construction".equals(gameId)) {
            int cap = timeCap(a.seconds());
            if (xp > cap) {
                xp = cap;
                reason = "time_cap";
            }
        }
        if (xp > 0 && a.outcome() == Outcome.LOSS) {
            int losses = db.sql("""
                    SELECT count(*) FROM game_xp_grants WHERE player_id=? AND game_id=? AND outcome='LOSS' AND created_at >= ?
                    """).params(a.playerId(), gameId, now.minusSeconds(LOSS_WINDOW_MINUTES * 60L).atOffset(ZoneOffset.UTC)).query(Integer.class).single();
            if (losses >= LOSS_STREAK) {
                xp = 0;
                reason = "repeat_loss";
            }
        }
        if (xp > 0) {
            OffsetDateTime dayStart = LocalDate.ofInstant(now, KST).atStartOfDay(KST).toOffsetDateTime();
            int today = db.sql("SELECT COALESCE(SUM(xp), 0) FROM game_xp_grants WHERE player_id=? AND game_id=? AND created_at >= ?")
                    .params(a.playerId(), gameId, dayStart).query(Integer.class).single();
            // 건설은 완공 5~7판 성장에 맞춰 조정했으므로 같은 날 플레이해도 감산하지 않는다.
            if (today >= DAILY_SOFT_CAP && !"construction".equals(gameId)) {
                xp = Math.max(1, xp / 2);
                reason = "daily_soft_cap";
            }
        }
        int inserted = db.sql("""
                INSERT INTO game_xp_grants(id, source_type, source_id, player_id, game_id, xp, outcome, reason, created_at, seconds)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_type, source_id, player_id) DO NOTHING
                """).params(UUID.randomUUID(), a.sourceType(), a.sourceId(), a.playerId(), gameId, xp, a.outcome().name(), reason,
                now.atOffset(ZoneOffset.UTC), a.seconds() == null ? null : java.math.BigDecimal.valueOf(Math.min(9_999_999.0, a.seconds()))
                        .setScale(2, java.math.RoundingMode.HALF_UP)).update();
        if (inserted == 0) {
            duplicateBlocks.incrementAndGet();
            return unchanged(a.playerId(), gameId);
        }

        int total = db.sql("""
                INSERT INTO player_game_xp(player_id, game_id, xp, plays, wins, best_score, updated_at) VALUES (?, ?, ?, ?, ?, ?, now())
                ON CONFLICT (player_id, game_id) DO UPDATE SET xp = player_game_xp.xp + EXCLUDED.xp, plays = player_game_xp.plays + EXCLUDED.plays,
                  wins = player_game_xp.wins + EXCLUDED.wins,
                  best_score = CASE WHEN EXCLUDED.best_score IS NULL THEN player_game_xp.best_score
                                    ELSE GREATEST(COALESCE(player_game_xp.best_score, EXCLUDED.best_score), EXCLUDED.best_score) END,
                  updated_at = now()
                RETURNING xp
                """).params(a.playerId(), gameId, xp, BONUS_SOURCES.contains(a.sourceType()) ? 0 : 1, a.outcome() == Outcome.WIN ? 1 : 0, a.score())
                .query(Integer.class).single();
        int before = total - xp;
        int levelBefore = GameMastery.level(before), level = GameMastery.level(total);
        if (level > levelBefore)
            events.publishEvent(new GameLevelUpEvent(a.playerId(), gameId, levelBefore, level, GameMastery.milestonesCrossed(levelBefore, level),
                    a.sourceType(), a.sourceId()));
        return new XpChange(gameId, xp, total, levelBefore, level, GameMastery.tier(level).name(), reason, false);
    }

    /** 실제 플레이 시간으로 받을 수 있는 최대 경험치 (최소 1). */
    static int timeCap(double seconds) {
        return Math.max(1, (int) Math.ceil(seconds * XP_PER_MINUTE_CAP / 60.0));
    }

    private XpChange unchanged(UUID playerId, String gameId) {
        int xp = db.sql("SELECT xp FROM player_game_xp WHERE player_id=? AND game_id=?").params(playerId, gameId).query(Integer.class).optional().orElse(0);
        int level = GameMastery.level(xp);
        return new XpChange(gameId, 0, xp, level, level, GameMastery.tier(level).name(), "duplicate", true);
    }

    // ------------------------------------------------------------------ 읽기

    private record Row(int xp, int plays, int wins, Integer best) {
    }

    /** 모든 게임 (GameCatalog 순서). 한 번도 안 한 게임은 Lv 1 · 0. */
    public List<GameProgress> progress(UUID playerId) {
        Map<String, Row> rows = new HashMap<>();
        db.sql("SELECT game_id, xp, plays, wins, best_score FROM player_game_xp WHERE player_id=?").param(playerId)
                .query(rs -> {
                    rows.put(rs.getString(1), new Row(rs.getInt(2), rs.getInt(3), rs.getInt(4), (Integer) rs.getObject(5)));
                });
        Map<String, Integer> bests = historicBests(playerId);
        List<GameProgress> out = new ArrayList<>();
        for (GameCatalog.Game game : GameCatalog.all().values())
            out.add(view(game, rows.getOrDefault(game.id(), new Row(0, 0, 0, null)), bests.get(game.id())));
        return out;
    }

    public GameProgress progress(UUID playerId, String gameId) {
        GameCatalog.Game game = gameId == null ? null : GameCatalog.all().get(gameId);
        if (game == null) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "없는 게임이에요: " + gameId);
        Row row = db.sql("SELECT xp, plays, wins, best_score FROM player_game_xp WHERE player_id=? AND game_id=?").params(playerId, gameId)
                .query((rs, i) -> new Row(rs.getInt(1), rs.getInt(2), rs.getInt(3), (Integer) rs.getObject(4))).optional().orElse(new Row(0, 0, 0, null));
        LastGrant last = db.sql("""
                SELECT id, xp, outcome, reason, created_at FROM game_xp_grants WHERE player_id=? AND game_id=? ORDER BY created_at DESC, id LIMIT 1
                """).params(playerId, gameId).query((rs, i) -> new LastGrant(rs.getString(1), rs.getInt(2), rs.getString(3), rs.getString(4),
                        rs.getObject(5, OffsetDateTime.class).toInstant().toString())).optional().orElse(null);
        return view(game, row, historicBests(playerId).get(gameId)).with(last);
    }

    /** 경험치가 생기기 전 기록도 "내 기록"에 보이게: 미니게임 인정 점수 · 서바이벌 점수 최고. */
    private Map<String, Integer> historicBests(UUID playerId) {
        Map<String, Integer> out = new HashMap<>();
        db.sql("SELECT game_id, MAX(score) FROM minigame_runs WHERE player_id=? AND status IN ('ACCEPTED', 'LEGACY') AND score > 0 GROUP BY game_id")
                .param(playerId).query(rs -> {
                    out.put(rs.getString(1), rs.getInt(2));
                });
        db.sql("""
                SELECT CASE WHEN r.mode='coop' THEN 'survivalcoop' ELSE 'survival' END, MAX(r.score)
                  FROM survival_runs r JOIN survival_run_players p ON p.run_id=r.id
                 WHERE p.player_id=? AND p.eligible GROUP BY 1
                """).param(playerId).query(rs -> {
                    out.put(rs.getString(1), rs.getInt(2));
                });
        return out;
    }

    static GameProgress view(GameCatalog.Game game, Row row, Integer historicBest) {
        int level = GameMastery.level(row.xp());
        GameMastery.Tier tier = GameMastery.tier(level);
        Integer best = row.best();
        if (best == null || historicBest != null && historicBest > best) best = historicBest;
        Integer next = GameMastery.nextMilestone(level);
        Milestone milestone = next == null ? null : new Milestone(next, GameMastery.xpForLevel(next), Math.max(0, GameMastery.xpForLevel(next) - row.xp()),
                GameTitles.label(game.id(), next));
        return new GameProgress(game.id(), game.title(), row.xp(), level, tier.name(), tier.label(), GameMastery.xpForLevel(level),
                level >= GameMastery.MAX_LEVEL ? null : GameMastery.xpForLevel(level + 1), row.plays(), row.wins(), best, milestone, null);
    }
}
