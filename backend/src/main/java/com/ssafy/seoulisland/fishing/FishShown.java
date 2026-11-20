package com.ssafy.seoulisland.fishing;

import java.util.UUID;

/**
 * 물고기 자랑이 주변에 보내진 뒤 알리는 이벤트 (시연: 따라오는 나현이 말없이 자기 물고기를 자랑). fishId 로 같은 자랑의 재전달을 가린다.
 * manual: 가방에서 직접 누른 자랑이면 true, 낚은 직후 자동으로 보여 주기면 false (2026-11-20: 자동 보여 주기에는 시연 주민이 반응하지 않음).
 */
public record FishShown(UUID playerId, UUID fishId, boolean manual) {
    public FishShown(UUID playerId, UUID fishId) { this(playerId, fishId, true); }
}
