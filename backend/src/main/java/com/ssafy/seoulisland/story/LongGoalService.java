package com.ssafy.seoulisland.story;

import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.business.BusinessService;
import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.game.GameCatalog;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;

/**
 * 장기 목표 현황 (2번작업 5단계): 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산. 8단계 최종 자격이 이 판정을 그대로 쓴다.
 *
 * <ul>
 *   <li>프리미엄 아파트: APARTMENT 등급 · PENTHOUSE 공간을 지금 보유 + 연체(만기 지난 ACTIVE) 대출 없음 + 그 아파트를 가진 채로 주간 유지비 정산 1회 이상.
 *       `app.story.premium-requires-no-loan=true` 면 그 펜트하우스가 담보인 ACTIVE 대출도 없어야 한다 (11번 4-c, 기본 false)</li>
 *   <li>레이싱 영구 숙련: 게임 숙련 kart 가 최고 레벨({@link GameMastery#MAX_LEVEL}). 서버가 검증한 정상 완주만 쌓인다 ({@link GameXpService#racing})</li>
 *   <li>모든 게임 최고 숙련 (5막 최종 조건): {@link FinaleProperties#masteryGames()} 의 게임(비우면 kart 를 뺀 GameCatalog 전체)이
 *       모두 {@link FinaleProperties#masteryLevel()} 이상. 레이싱(kart)은 위 레이싱 숙련으로 따로 본다</li>
 *   <li>순자산: 대출을 뺀 값 ({@link NetWorthService}). 최종 조건이 아니라 기록으로만 쓴다</li>
 *   <li>배틀로얄 (6단계): 정상 경기 {@value #BATTLE_MATCHES_REQUIRED}회 + 상위권 1회. 정상 경기 기준은
 *       {@link #NORMAL_BATTLES_SQL} (잠수 · 이탈 제외, 혼자면 봇 연습 경기 보통 이상 · 예전 콘텐츠 스탬프에서 옮김).
 *       방이 최대 8명이라 문서의 '상위 10위'는 그대로 두면 모든 판이 되므로, 참가자의 상위 절반(최대 10위)으로 본다. 1위는 요구하지 않는다</li>
 *   <li>사업 (7단계): 지금 사업의 정산 수 · 흑자 수 · 누적 순이익 ({@link BusinessService#summary}). 누적 순이익은 기록으로만 쓴다</li>
 * </ul>
 */
@Service
@org.springframework.boot.context.properties.EnableConfigurationProperties(StoryPacingProperties.class)
public class LongGoalService {
    /**
     * @param noCollateralLoan 담보 대출(ACTIVE)이 걸리지 않은 펜트하우스를 가짐. {@link StoryPacingProperties#premiumRequiresNoLoan()} 이 true 일 때만 met 에 들어간다
     */
    public record PremiumApartment(boolean owned, boolean noOverdueLoan, boolean upkeepSettled, boolean noCollateralLoan, boolean met) {}

    public record RacingMastery(int level, int maxLevel, int xp, Integer nextLevelXp, int maxXp, boolean met) {}

    public record BattleRoyale(int matches, int requiredMatches, Integer bestPlacement, boolean topPlacement, boolean met) {}

    public record GameLevel(String gameId, String title, int level, int xp, int targetXp, boolean met) {}

    public record GameMasteries(int maxed, int total, int targetLevel, List<GameLevel> games, boolean met) {}

    public record LongGoals(PremiumApartment premiumApartment, RacingMastery racingMastery, NetWorthService.NetWorth netWorth,
            BattleRoyale battleRoyale, BusinessService.Summary business, GameMasteries gameMasteries) {}

    static final int BATTLE_MATCHES_REQUIRED = 5;
    /** 배틀로얄 잠수 판정 (engaged 열이 생기기 전 결과만): 이보다 짧게 살아남은 판은 정상 참가로 보지 않는다 (초). */
    static final int BATTLE_MIN_SURVIVED_SECONDS = 60;
    /**
     * 배틀로얄 정상 경기: 끝난 경기 · 나가지 않음 · 잠수 아님(총을 줍거나 쏘거나 피해를 줌).
     * 봇 연습 경기는 보통 · 어려움만. 결과 열: ref, placement, participants, at.
     */
    static final String NORMAL_BATTLES_SQL = """
            SELECT 'battle:'||r.match_id AS ref, r.placement, (SELECT count(*) FROM battle_results x WHERE x.match_id=r.match_id) AS participants,
                   m.finished_at AS at
              FROM battle_results r JOIN battle_matches m ON m.id=r.match_id
             WHERE r.player_id=:p AND m.status='finished' AND NOT r.left_match AND COALESCE(r.engaged, r.survived>=%d)
            UNION ALL
            SELECT 'practice:'||match_id, placement, participants, finished_at FROM battle_practice_results
             WHERE player_id=:p AND difficulty IN ('normal','hard') AND engaged AND NOT left_match
            """.formatted(BATTLE_MIN_SURVIVED_SECONDS);

    private final JdbcClient db;
    private final UpkeepService upkeep;
    private final GameXpService gameXp;
    private final NetWorthService netWorth;
    private final BusinessService business;
    private final FinaleProperties finale;
    private final StoryPacingProperties pacing;

    public LongGoalService(JdbcClient db, UpkeepService upkeep, GameXpService gameXp, NetWorthService netWorth, BusinessService business,
            FinaleProperties finale, StoryPacingProperties pacing) {
        this.finale = finale;
        this.pacing = pacing;
        this.db = db;
        this.upkeep = upkeep;
        this.gameXp = gameXp;
        this.netWorth = netWorth;
        this.business = business;
    }

    @Transactional(readOnly = true)
    public LongGoals of(UUID playerId) {
        return new LongGoals(premiumApartment(playerId), racingMastery(playerId), netWorth.of(playerId), battleRoyale(playerId),
                business.summary(playerId), gameMasteries(playerId));
    }

    /** 최고 숙련을 요구하는 게임 (설정 순서 · 비우면 GameCatalog 순서에서 kart · f1 제외 — 레이싱은 따로). 모르는 id 는 건너뛴다. */
    List<String> masteryGames() {
        List<String> configured = finale.masteryGames() == null ? List.of() : finale.masteryGames();
        if (configured.isEmpty())
            return GameCatalog.all().keySet().stream().filter(id -> !GameXpService.RACING_GAME.equals(id) && !"f1".equals(id)).toList();
        return configured.stream().filter(GameCatalog.all()::containsKey).distinct().toList();
    }

    public GameMasteries gameMasteries(UUID playerId) {
        int target = targetLevel();
        int targetXp = GameMastery.xpForLevel(target);
        List<String> wanted = masteryGames();
        List<GameLevel> games = gameXp.progress(playerId).stream().filter(g -> wanted.contains(g.gameId()))
                .map(g -> new GameLevel(g.gameId(), g.title(), g.level(), g.xp(), targetXp, g.level() >= target)).toList();
        int maxed = (int) games.stream().filter(GameLevel::met).count();
        return new GameMasteries(maxed, games.size(), target, games, maxed == games.size());
    }

    public PremiumApartment premiumApartment(UUID playerId) {
        boolean owned = upkeep.ownsPremiumApartment(playerId);
        boolean noOverdue = !db.sql("SELECT EXISTS(SELECT 1 FROM loans WHERE player_id=? AND status='ACTIVE' AND due_at < now())")
                .param(playerId).query(Boolean.class).single();
        boolean settled = db.sql("SELECT EXISTS(SELECT 1 FROM upkeep_settlements WHERE player_id=? AND premium_apartment)")
                .param(playerId).query(Boolean.class).single();
        // 담보 대출 없는 펜트하우스 (보유 판정과 같은 조건 + 그 집이 담보인 ACTIVE 대출 없음)
        boolean noCollateral = owned && db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets oa
                  JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
                  JOIN property_parcels pp ON pp.id=pi.parcel_id
                 WHERE oa.owner_player_id=? AND oa.asset_type='PROPERTY' AND oa.lifecycle_status='ACTIVE'
                   AND pp.property_class='APARTMENT' AND pp.property_type='PENTHOUSE'
                   AND NOT EXISTS (SELECT 1 FROM loans l WHERE l.collateral_asset_id=oa.id AND l.status='ACTIVE'))
                """).param(playerId).query(Boolean.class).single();
        boolean met = owned && noOverdue && settled && (!pacing.premiumRequiresNoLoan() || noCollateral);
        return new PremiumApartment(owned, noOverdue, settled, noCollateral, met);
    }

    public BattleRoyale battleRoyale(UUID playerId) {
        return db.sql("""
                SELECT count(*)::int, min(placement),
                       COALESCE(bool_or(placement <= LEAST(10, GREATEST(1, participants / 2))), false)
                  FROM (%s) b
                """.formatted(NORMAL_BATTLES_SQL)).param("p", playerId)
                .query((rs, n) -> {
                    int matches = rs.getInt(1);
                    Integer best = (Integer) rs.getObject(2);
                    boolean top = rs.getBoolean(3);
                    return new BattleRoyale(matches, BATTLE_MATCHES_REQUIRED, best, top, matches >= BATTLE_MATCHES_REQUIRED && top);
                }).single();
    }

    public RacingMastery racingMastery(UUID playerId) {
        GameXpService.GameProgress kart = gameXp.progress(playerId, GameXpService.RACING_GAME);
        int target = targetLevel();
        return new RacingMastery(kart.level(), target, kart.xp(), kart.nextLevelXp(),
                GameMastery.xpForLevel(target), kart.level() >= target);
    }

    /** 최종 조건의 숙련 목표 레벨 (레이싱 · 다른 게임 공통) */
    int targetLevel() {
        return Math.max(1, Math.min(finale.masteryLevel(), GameMastery.MAX_LEVEL));
    }
}
