package com.ssafy.seoulisland.story;

import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.NetWorthService;
import com.ssafy.seoulisland.economy.UpkeepService;
import com.ssafy.seoulisland.game.xp.GameMastery;
import com.ssafy.seoulisland.game.xp.GameXpService;

/**
 * 장기 목표 현황 (2번작업 5단계): 프리미엄 아파트 · 레이싱 영구 숙련 · 순자산. 8단계 최종 자격이 이 판정을 그대로 쓴다.
 *
 * <ul>
 *   <li>프리미엄 아파트: APARTMENT 등급 · PENTHOUSE 공간을 지금 보유 + 연체(만기 지난 ACTIVE) 대출 없음 + 그 아파트를 가진 채로 주간 유지비 정산 1회 이상</li>
 *   <li>레이싱 영구 숙련: 게임 숙련 kart 가 최고 레벨({@link GameMastery#MAX_LEVEL}). 서버가 검증한 정상 완주만 쌓인다 ({@link GameXpService#racing})</li>
 *   <li>순자산: 대출을 뺀 값 ({@link NetWorthService}). 목표 금액은 5막에서 정한다</li>
 * </ul>
 */
@Service
public class LongGoalService {
    public record PremiumApartment(boolean owned, boolean noOverdueLoan, boolean upkeepSettled, boolean met) {}

    public record RacingMastery(int level, int maxLevel, int xp, Integer nextLevelXp, int maxXp, boolean met) {}

    public record LongGoals(PremiumApartment premiumApartment, RacingMastery racingMastery, NetWorthService.NetWorth netWorth) {}

    private final JdbcClient db;
    private final UpkeepService upkeep;
    private final GameXpService gameXp;
    private final NetWorthService netWorth;

    public LongGoalService(JdbcClient db, UpkeepService upkeep, GameXpService gameXp, NetWorthService netWorth) {
        this.db = db;
        this.upkeep = upkeep;
        this.gameXp = gameXp;
        this.netWorth = netWorth;
    }

    @Transactional(readOnly = true)
    public LongGoals of(UUID playerId) {
        return new LongGoals(premiumApartment(playerId), racingMastery(playerId), netWorth.of(playerId));
    }

    public PremiumApartment premiumApartment(UUID playerId) {
        boolean owned = upkeep.ownsPremiumApartment(playerId);
        boolean noOverdue = !db.sql("SELECT EXISTS(SELECT 1 FROM loans WHERE player_id=? AND status='ACTIVE' AND due_at < now())")
                .param(playerId).query(Boolean.class).single();
        boolean settled = db.sql("SELECT EXISTS(SELECT 1 FROM upkeep_settlements WHERE player_id=? AND premium_apartment)")
                .param(playerId).query(Boolean.class).single();
        return new PremiumApartment(owned, noOverdue, settled, owned && noOverdue && settled);
    }

    public RacingMastery racingMastery(UUID playerId) {
        GameXpService.GameProgress kart = gameXp.progress(playerId, GameXpService.RACING_GAME);
        return new RacingMastery(kart.level(), GameMastery.MAX_LEVEL, kart.xp(), kart.nextLevelXp(),
                GameMastery.xpForLevel(GameMastery.MAX_LEVEL), kart.level() >= GameMastery.MAX_LEVEL);
    }
}
