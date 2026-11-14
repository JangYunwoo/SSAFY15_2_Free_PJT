package com.ssafy.seoulisland.vehicle;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * AI 자동차 2단계 베타 (app.vehicle-ai-v2.*): "게임 디자인" · "실사 자동차" 두 모드.
 *
 * <p>{@code enabled=true} 이고 {@code playerIds} 에 든 플레이어 또는 명시적 publicEnabled 대상만 새 모드를 쓴다.
 * publicEnabled 기본값은 false 이므로 빈 목록이 전체 공개로 바뀌지 않는다.
 *
 * @param enabled   베타 전체 스위치. 비우면 false (VEHICLE_AI_V2_ENABLED)
 * @param playerIds 쉼표로 나눈 플레이어 UUID 목록 (VEHICLE_AI_V2_PLAYER_IDS). UUID 가 아닌 항목은 무시한다
 */
@ConfigurationProperties(prefix = "app.vehicle-ai-v2")
public record VehicleAiV2Properties(Boolean enabled, List<String> playerIds,Boolean publicEnabled) {

    public VehicleAiV2Properties(Boolean enabled,List<String> playerIds) { this(enabled,playerIds,false); }

    @org.springframework.boot.context.properties.bind.ConstructorBinding
    public VehicleAiV2Properties {
        enabled = enabled != null && enabled;
        playerIds = playerIds == null ? List.of() : List.copyOf(playerIds);
        publicEnabled=Boolean.TRUE.equals(publicEnabled);
    }

    /** 허용 목록 (공백 · 빈 칸 · UUID 가 아닌 값은 빠진다) */
    public Set<UUID> allowedPlayerIds() {
        Set<UUID> ids = new LinkedHashSet<>();
        for (String raw : playerIds) {
            if (raw == null || raw.isBlank()) {
                continue;
            }
            try {
                ids.add(UUID.fromString(raw.trim()));
            } catch (IllegalArgumentException ignored) {
                // 잘못 적은 값 때문에 앱이 뜨지 않으면 안 된다. 그 값만 허용하지 않는다
            }
        }
        return Set.copyOf(ids);
    }
}
