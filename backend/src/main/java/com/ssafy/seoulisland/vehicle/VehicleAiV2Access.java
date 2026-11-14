package com.ssafy.seoulisland.vehicle;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.generation.GenerationMode;

/**
 * AI 자동차 2단계 베타 대상인지 서버가 정한다.
 *
 * <p>생성 접수({@code GenerationJobService})와 진입 화면 설정({@code VehicleCreationController})이 같은 판단을 쓴다.
 * 화면에서 숨기는 것만으로는 막지 못하므로, 접수 API 가 이 결과로 V2 모드 요청을 403 으로 거절한다.
 */
@Component
public class VehicleAiV2Access {

    private static final Logger log = LoggerFactory.getLogger(VehicleAiV2Access.class);

    /** 베타에서 고를 수 있는 모드 (LEGACY 는 고를 수 없다) */
    public static final List<GenerationMode> V2_MODES = List.of(GenerationMode.GAME_DESIGN, GenerationMode.REALISTIC_PHOTO);

    private final boolean enabled;
    private final Set<UUID> allowed;
    private final boolean publicEnabled;

    public VehicleAiV2Access(VehicleAiV2Properties properties) {
        this.enabled = properties.enabled();
        this.allowed = properties.allowedPlayerIds();
        this.publicEnabled=properties.publicEnabled();
        // 누구인지는 남기지 않는다. 켜졌는데 아무도 없으면 운영자가 알 수 있게 수만 남긴다
        log.info("event=vehicle_ai_v2_config enabled={} allowedPlayers={}", enabled, allowed.size());
    }

    /** Master switch plus explicit public access or exact UUID allowlist. */
    public boolean allows(UUID playerId) {
        return enabled && playerId != null && (publicEnabled || allowed.contains(playerId));
    }
}
