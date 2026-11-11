package com.ssafy.seoulisland.minigame;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.economy.DailyGameRewardCap;
import com.ssafy.seoulisland.economy.IncomeSource;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.season.GameSeasonStandings;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.minigame.MinigameDtos.Ranking;
import com.ssafy.seoulisland.minigame.MinigameDtos.RankingEntry;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitRequest;
import com.ssafy.seoulisland.minigame.MinigameDtos.SubmitResult;
import com.ssafy.seoulisland.minigame.MinigameDtos.Ticket;
import com.ssafy.seoulisland.story.ContentTierGate;

import io.micrometer.core.instrument.MeterRegistry;

/**
 * 섬 미니게임 판 티켓 · 결과 검증 · 서버 코인 (S9, docs/designs/server-scale-and-admin.md D-4).
 *
 * <p>start: 그 사람의 아직 안 낸 티켓은 ABANDONED 로 닫고 새 티켓(OPEN · 서버 시각 · 씨앗)을 만든다.
 * results: players 행 잠금 → 티켓 잠금 → (1) 내 것 · 같은 게임 · OPEN (2) 유효 시간 (3) 최소 시간
 * (4) 점수 ≤ burst + 초당 점수 × 지난 서버 초 → 통과하면 서버 공식 코인({@link GameCatalog#coinsFor})을
 * 하루 한도({@link DailyGameRewardCap})로 줄여 GAME_REWARD 원장에 쓴다. 한 티켓은 한 번만 (같은 점수 재전송은 저장된 결과).
 *
 * <p>거절은 예외가 아니라 200 · accepted=false 로 답하고, 이유를 로그와 지표 {@code game.submit.rejected{game,reason}} 에 남긴다.
 * 티켓 없는 옛 클라이언트는 {@code app.games.legacy-submit-until} (그날 끝, 한국 시간)까지 코인 0 · 점수만 기록하고 그 뒤 거절.
 *
 * <p>TODO(S11 관리자 프리셋): "게임별 점수 상위 0.1%" = minigame_runs 의 ACCEPTED · LEGACY score 백분위,
 * "하루 코인 상위" = awarded_coins 를 submitted_at 하루 단위로 합친 순위. 필요한 열은 다 있다.
 */
@Service
public class MinigameService {
    private static final Logger log = LoggerFactory.getLogger(MinigameService.class);
    public static final String OPERATION_TYPE = "MINIGAME_RUN";
    public static final String REJECTED_METRIC = "game.submit.rejected";
    /** 티켓 유효 시간 (가장 긴 판 = 노래방 곡 · 오리배 로비도 넉넉히) */
    static final Duration TICKET_TTL = Duration.ofMinutes(30);
    static final int MAX_SCORE = 1_000_000;
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final DailyGameRewardCap rewardCap;
    private final MeterRegistry meters;
    private final ContentTierGate tierGate;
    private volatile LocalDate legacyUntil;
    /** 게임별 경험치 (인정한 판과 같은 트랜잭션). 없으면(단위 테스트) 주지 않음. */
    private GameXpService gameXp;
    /** 시즌 랭킹 (period=season). 없으면(단위 테스트) 시즌 랭킹을 주지 않음. */
    private GameSeasonStandings seasons;

    public MinigameService(JdbcClient db, PlatformTransactionManager txManager, DailyGameRewardCap rewardCap, MeterRegistry meters,
            ContentTierGate tierGate, @Value("${app.games.legacy-submit-until:2026-11-01}") LocalDate legacyUntil) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
        this.rewardCap = rewardCap;
        this.meters = meters;
        this.tierGate = tierGate;
        this.legacyUntil = legacyUntil;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void gameXpService(GameXpService gameXp) {
        this.gameXp = gameXp;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void seasonStandings(GameSeasonStandings seasons) {
        this.seasons = seasons;
    }

    /** 테스트용: 옛 클라이언트 유예 마지막 날 바꾸기 */
    void setLegacyUntil(LocalDate until) {
        this.legacyUntil = until;
    }

    boolean legacyOpen(Instant now) {
        return now.isBefore(legacyUntil.plusDays(1).atStartOfDay(KST).toInstant());
    }

    static GameCatalog.Game soloGame(String gameId) {
        GameCatalog.Game game = gameId == null ? null : GameCatalog.all().get(gameId);
        if (game == null || !game.solo()) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "티켓으로 기록하는 미니게임이 아니에요: " + gameId);
        return game;
    }

    public Ticket start(UUID playerId, String gameId) {
        return start(playerId, gameId, null);
    }

    public Ticket start(UUID playerId, String gameId, String inputMode) {
        return start(playerId, gameId, inputMode, false);
    }

    /** taste: 잠긴 등급이면 오늘 맛보기 한 판으로 연다 (게이트 꺼짐 · 열린 게임이면 보통 판). */
    public Ticket start(UUID playerId, String gameId, String inputMode, boolean taste) {
        soloGame(gameId);
        // 콘텐츠 등급 잠금 (app.story.features.content-tier-gates, 기본 꺼짐): 잠긴 등급은 티켓을 주지 않는다. 지금 임무가 요구하는 판은 예외.
        // 잠긴 B · A급은 맛보기를 원하면 하루 한 판 (content_taste_uses 에 이 티켓으로 기록 · 결과는 TASTE)
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        ContentTierGate.Access access = tierGate.requirePlayable(playerId, gameId, taste, now);
        String mode = switch (inputMode == null ? "" : inputMode) {
            case "MEDIAPIPE", "KEYBOARD" -> inputMode;
            default -> null;
        };
        return tx.execute(status -> {
            lockPlayer(playerId);
            db.sql("UPDATE minigame_runs SET status='ABANDONED' WHERE player_id=? AND status='OPEN'").param(playerId).update();
            UUID id = UUID.randomUUID();
            long seed = ThreadLocalRandom.current().nextLong(1, Long.MAX_VALUE);
            OffsetDateTime at = now.atOffset(ZoneOffset.UTC);
            db.sql("INSERT INTO minigame_runs(id, player_id, game_id, seed, started_at, input_mode) VALUES (?, ?, ?, ?, ?, ?)")
                    .params(id, playerId, gameId, seed, at, mode).update();
            boolean tasting = access == ContentTierGate.Access.TASTE;
            // 같은 날 두 번째 맛보기(동시 요청 포함)는 PK 에 걸려 거절 → 트랜잭션째 되돌린다
            if (tasting && !tierGate.claimTaste(playerId, gameId, id, now))
                throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, ContentTierGate.TASTE_USED_MESSAGE);
            return new Ticket(id, gameId, seed, at.toInstant().toString(), tasting);
        });
    }

    private record Run(UUID player, String game, OffsetDateTime startedAt, String status, Integer score, int coins) {
    }

    public SubmitResult submit(UUID playerId, String gameId, SubmitRequest req) {
        GameCatalog.Game game = soloGame(gameId);
        if (req == null || req.score() == null || req.score() < 0 || req.score() > MAX_SCORE)
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "점수가 올바르지 않아요.");
        int score = req.score();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        if("construction".equals(gameId)&&req.ticketId()==null)
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST,"공사 시작 티켓이 필요해요.");
        SubmitResult result = tx.execute(status -> submitInTx(playerId, game, req.ticketId(), score, now,req.construction()));
        if (!result.accepted()) {
            meters.counter(REJECTED_METRIC, "game", game.id(), "reason", result.reason()).increment();
            log.info("minigame submit rejected player={} game={} ticket={} score={} reason={}", playerId, game.id(), req.ticketId(), score, result.reason());
        }
        return result;
    }

    private SubmitResult submitInTx(UUID playerId, GameCatalog.Game game, UUID ticketId, int score, Instant now,ConstructionResults.Details construction) {
        long balance = lockPlayer(playerId);
        OffsetDateTime at = now.atOffset(ZoneOffset.UTC);
        if (ticketId == null) {
            // 등급 게이트가 켜졌을 때 잠긴 게임(맛보기 거절 · 티켓 거절)은 티켓 없는 점수도 남기지 않는다 (랭킹에 들어가지 않게)
            if (!tierGate.freelyPlayable(playerId, game.id())) return rejected("locked", score, playerId, game, balance);
            boolean grace = legacyOpen(now);
            String reason = !grace ? "no_ticket" : !MinigameScoreRules.valid(game, score) ? "score_rate" : null;
            db.sql("""
                    INSERT INTO minigame_runs(id, player_id, game_id, seed, started_at, status, submitted_at, score, reject_reason)
                    VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), playerId, game.id(), at, reason == null ? "LEGACY" : "REJECTED", at, score, reason).update();
            if (reason != null) return rejected(reason, score, playerId, game, balance);
            int best = best(playerId, game.id());
            return new SubmitResult(true, "legacy", "화면을 새로 고치면 미니게임 냥을 받을 수 있어요. 이번 판은 점수만 기록했어요.",
                    score, best, best == score && score > 0, 0, false, balance);
        }
        Optional<Run> found = db.sql("SELECT player_id, game_id, started_at, status, score, awarded_coins FROM minigame_runs WHERE id=? FOR UPDATE")
                .param(ticketId).query((rs, i) -> new Run(rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, OffsetDateTime.class),
                        rs.getString(4), (Integer) rs.getObject(5), rs.getInt(6))).optional();
        if (found.isEmpty() || !found.get().player().equals(playerId) || !found.get().game().equals(game.id()))
            return rejected("bad_ticket", score, playerId, game, balance);
        Run run = found.get();
        if (!"OPEN".equals(run.status())) {
            if (!MinigameScoreRules.valid(game, score)) return rejected("score_rate", score, playerId, game, balance);
            // 응답을 못 받고 같은 판을 다시 보낸 경우: 처음 결과 그대로 (냥은 다시 주지 않음)
            if ("ACCEPTED".equals(run.status()) && run.score() != null && run.score() == score) {
                int best = best(playerId, game.id());
                return new SubmitResult(true, "replay", null, score, best, false, run.coins(), false, balance);
            }
            if ("TASTE".equals(run.status()) && run.score() != null && run.score() == score)
                return new SubmitResult(true, "taste", null, score, best(playerId, game.id()), false, 0, false, balance);
            return rejected("ABANDONED".equals(run.status()) ? "abandoned" : "used", score, playerId, game, balance);
        }
        double elapsed = Duration.between(run.startedAt().toInstant(), now).toMillis() / 1000.0;
        String reason = elapsed > TICKET_TTL.toSeconds() ? "expired"
                : elapsed < game.minSeconds() ? "too_fast"
                : score > Math.min(game.maxScore(elapsed), game.scoreCap()) ? "score_rate"
                : null;
        if(reason==null&&"construction".equals(game.id())&&!ConstructionResults.valid(construction,score,
                gameXp==null?0:gameXp.progress(playerId,"construction").xp()))reason="invalid_construction";
        if (reason != null) {
            db.sql("UPDATE minigame_runs SET status='REJECTED', submitted_at=?, score=?, reject_reason=? WHERE id=?")
                    .params(at, score, reason, ticketId).update();
            return rejected(reason, score, playerId, game, balance);
        }

        // 맛보기 판: 검증은 같게 하되 냥 · 경험치 · 랭킹(ACCEPTED · LEGACY) · 시즌(ACCEPTED) · 스토리 판정 모두 없음
        if (tierGate.tasteRun(ticketId)) {
            db.sql("UPDATE minigame_runs SET status='TASTE', submitted_at=?, score=?, awarded_coins=0 WHERE id=?")
                    .params(at, score, ticketId).update();
            return new SubmitResult(true, "taste", null, score, best(playerId, game.id()), false, 0, false, balance);
        }

        // 브라우저가 선언한 입력 모드는 실제 카메라 사용을 증명하지 못한다. 보상은 입력 모드와 무관하게 계산한다.
        long formula = GameCatalog.coinsFor(game.id(), score);
        long coins = rewardCap.clamp(playerId, IncomeSource.MINIGAME, formula, now);
        int previousBest = best(playerId, game.id());
        db.sql("UPDATE minigame_runs SET status='ACCEPTED', submitted_at=?, score=?, awarded_coins=? WHERE id=?")
                .params(at, score, coins, ticketId).update();
        long total = balance;
        if (coins > 0) {
            UUID op = UUID.randomUUID();
            db.sql("""
                    INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                    VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)
                    """).params(op, playerId, OPERATION_TYPE, "minigame:" + ticketId, "0".repeat(64), at).update();
            total = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                    .params(coins, playerId).query(Long.class).single();
            db.sql("""
                    INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """).params(UUID.randomUUID(), playerId, coins, total, CoinReasonType.GAME_REWARD.name(), ticketId, op,
                    CoinLegType.PRIMARY.name(), at).update();
        }
        // 게임 경험치: 인정한 판만 (거절 · 옛 클라이언트 · 재전송은 여기까지 오지 않음)
        if (gameXp != null) gameXp.grant("construction".equals(game.id())
                ? ConstructionResults.award(ticketId,playerId,score,elapsed,construction)
                : GameXpService.minigame(ticketId, playerId, game.id(), score, score > previousBest, elapsed));
        boolean capped = coins < formula;
        return new SubmitResult(true, null, capped ? "오늘 받을 수 있는 게임 보상을 거의 다 받았어요." : null,
                score, Math.max(previousBest, score), score > previousBest, coins, capped, total);
    }

    private SubmitResult rejected(String reason, int score, UUID playerId, GameCatalog.Game game, long balance) {
        String message = switch (reason) {
            case "no_ticket" -> "화면을 새로 고친 뒤 다시 해 주세요. 이번 판은 기록하지 못했어요.";
            case "expired" -> "판을 시작한 지 너무 오래돼서 이번 판은 기록하지 못했어요.";
            case "used", "abandoned" -> "이미 끝난 판이에요. 새 판을 시작해 주세요.";
            case "locked" -> "아직 잠긴 게임이라 이번 판은 기록하지 않았어요.";
            default -> "이번 판 기록을 확인하지 못해 보상을 드리지 못했어요.";
        };
        return new SubmitResult(false, reason, message, score, best(playerId, game.id()), false, 0, false, balance);
    }

    static final int RANKING_MAX = 50;
    /** 주민마다 최고 인정 점수 하나 → 점수 높은 순, 같으면 먼저 낸 순. 정지 · 탈퇴 계정은 뺀다 (idx_minigame_runs_game_score) */
    private static final String RANKED = """
            WITH best AS (
                SELECT DISTINCT ON (r.player_id) r.player_id, r.score, r.submitted_at
                  FROM minigame_runs r
                 WHERE r.game_id = :game AND r.status IN ('ACCEPTED', 'LEGACY') AND r.score > 0 AND %s
                 ORDER BY r.player_id, r.score DESC, r.submitted_at ASC
            ), ranked AS (
                SELECT b.player_id, p.nickname, b.score,
                       ROW_NUMBER() OVER (ORDER BY b.score DESC, b.submitted_at ASC, b.player_id) AS rank
                  FROM best b JOIN players p ON p.id = b.player_id JOIN accounts a ON a.id = p.account_id
                 WHERE a.status = 'ACTIVE'
                   -- AI 에이전트(agent_cards)는 공개 랭킹에서 뺀다 (에이전트 로드맵 8단계: 랭킹 왜곡 방지)
                   AND NOT EXISTS (SELECT 1 FROM auth_identities ai JOIN agent_cards c ON c.login_id = ai.provider_subject
                                    WHERE ai.account_id = a.id AND ai.provider = 'LOCAL' AND c.enabled)
            )
            """.formatted(MinigameScoreRules.VALID_RUN_SQL);

    /** 미니게임 랭킹 (손님도). me: 로그인한 주민이면 그 사람 순위도 같이 */
    public Ranking ranking(String gameId, int size, UUID me) {
        return ranking(gameId, size, me, "all");
    }

    /** period: all (전체 최고 기록) | season (이번 시즌 창 안 서버 인정 기록, 시즌 정산과 같은 식) */
    public Ranking ranking(String gameId, int size, UUID me, String period) {
        if (gameId == null || GameCatalog.all().get(gameId) == null)
            throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "없는 미니게임이에요: " + gameId);
        int limit = Math.max(1, Math.min(size, RANKING_MAX));
        if ("season".equals(period) && seasons != null) {
            GameSeasonStandings.Season s = seasons.current();
            List<RankingEntry> items = seasons.top(s, gameId, limit).stream()
                    .map(st -> new RankingEntry(st.rank(), st.nickname(), st.score())).toList();
            GameSeasonStandings.Standing own = me == null ? null : seasons.mine(s, me).get(gameId);
            return new Ranking(gameId, items, own == null ? null : new RankingEntry(own.rank(), own.nickname(), own.score()),
                    "season", s.id(), s.endsAt().toString());
        }
        if (!"all".equals(period)) throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST, "랭킹 기간을 확인해 주세요");
        List<RankingEntry> items = db.sql(RANKED + "SELECT rank, nickname, score FROM ranked ORDER BY rank LIMIT :limit")
                .param("game", gameId).param("limit", limit)
                .query((rs, i) -> new RankingEntry(rs.getInt(1), rs.getString(2), rs.getInt(3))).list();
        RankingEntry mine = me == null ? null : db.sql(RANKED + "SELECT rank, nickname, score FROM ranked WHERE player_id = :me")
                .param("game", gameId).param("me", me)
                .query((rs, i) -> new RankingEntry(rs.getInt(1), rs.getString(2), rs.getInt(3))).optional().orElse(null);
        return new Ranking(gameId, items, mine);
    }

    /** 한 번이라도 해 본 섬 미니게임 id (끝까지 낸 판만 · 다시 시작으로 닫힌 ABANDONED 판은 빼고). 메인 스토리 미니게임 추천 · 지도 표시용 */
    public List<String> played(UUID playerId) {
        return db.sql("SELECT DISTINCT game_id FROM minigame_runs WHERE player_id=? AND status NOT IN ('OPEN', 'ABANDONED') ORDER BY game_id")
                .param(playerId).query(String.class).list();
    }

    private int best(UUID playerId, String gameId) {
        return db.sql("SELECT COALESCE(MAX(r.score), 0) FROM minigame_runs r WHERE r.player_id=? AND r.game_id=? AND r.status IN ('ACCEPTED', 'LEGACY') AND " + MinigameScoreRules.VALID_RUN_SQL)
                .params(playerId, gameId).query(Integer.class).single();
    }

    private long lockPlayer(UUID playerId) {
        return db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(playerId).query(Long.class).optional()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.AUTH_REQUIRED));
    }
}
