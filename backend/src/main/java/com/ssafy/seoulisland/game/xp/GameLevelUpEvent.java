package com.ssafy.seoulisland.game.xp;

import java.util.List;
import java.util.UUID;

/**
 * 게임 숙련 레벨이 오른 순간 (경험치를 쌓은 트랜잭션 안에서 동기로 발행).
 *
 * <p>칭호 단계(10 · 25 · 50)는 {@code milestones} 에 담긴다. 같은 트랜잭션에서 칭호를 주려면
 * {@code @EventListener} 로 받으면 된다 (실패하면 경험치도 같이 되돌아감). 경험치는 판마다 한 번만 쌓이므로
 * 같은 레벨업이 두 번 오지 않지만, 받는 쪽도 (player_id, code) 같은 유일 키로 한 번만 주는 게 안전하다.
 *
 * @param milestones 이번에 새로 닿은 칭호 레벨 (없으면 빈 목록)
 */
public record GameLevelUpEvent(UUID playerId, String gameId, int levelBefore, int level, List<Integer> milestones,
        String sourceType, String sourceId) {
}
