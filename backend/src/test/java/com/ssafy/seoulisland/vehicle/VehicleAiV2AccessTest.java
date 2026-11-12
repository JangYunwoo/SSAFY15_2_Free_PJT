package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.ssafy.seoulisland.generation.GenerationMode;

/** AI 자동차 2단계 베타 대상 판단 (VEHICLE_AI_V2_ENABLED · VEHICLE_AI_V2_PLAYER_IDS). */
class VehicleAiV2AccessTest {

    private static final UUID ME = UUID.fromString("11111111-2222-3333-4444-555555555555");
    private static final UUID OTHER = UUID.fromString("99999999-2222-3333-4444-555555555555");

    @Test
    @DisplayName("설정을 비우면 꺼짐 · 빈 목록")
    void 기본값() {
        VehicleAiV2Properties props = new VehicleAiV2Properties(null, null);
        assertThat(props.enabled()).isFalse();
        assertThat(props.allowedPlayerIds()).isEmpty();
        assertThat(new VehicleAiV2Access(props).allows(ME)).isFalse();
    }

    @Test
    @DisplayName("꺼져 있으면 목록에 있어도 쓸 수 없다")
    void 꺼짐() {
        assertThat(new VehicleAiV2Access(new VehicleAiV2Properties(false, List.of(ME.toString()))).allows(ME)).isFalse();
    }

    @Test
    @DisplayName("켜져 있어도 목록이 비면 아무도 쓸 수 없다")
    void 빈_목록() {
        VehicleAiV2Access access = new VehicleAiV2Access(new VehicleAiV2Properties(true, List.of()));
        assertThat(access.allows(ME)).isFalse();
        assertThat(access.allows(null)).isFalse();
        // 환경 변수를 빈 문자열로 둔 경우 (VEHICLE_AI_V2_PLAYER_IDS=)
        assertThat(new VehicleAiV2Access(new VehicleAiV2Properties(true, List.of(""))).allows(ME)).isFalse();
    }

    @Test
    @DisplayName("켜져 있고 목록에 든 플레이어만 쓸 수 있다")
    void 목록에_든_플레이어만() {
        VehicleAiV2Access access = new VehicleAiV2Access(new VehicleAiV2Properties(true, List.of(" " + ME + " ")));
        assertThat(access.allows(ME)).isTrue();
        assertThat(access.allows(OTHER)).isFalse();
    }

    @Test
    @DisplayName("UUID 가 아닌 항목은 무시하고 나머지는 그대로 허용한다 (앱이 뜨지 않는 일이 없게)")
    void 잘못된_항목() {
        VehicleAiV2Properties props = new VehicleAiV2Properties(true, List.of("admin", "not-a-uuid", OTHER.toString()));
        assertThat(props.allowedPlayerIds()).containsExactly(OTHER);
        assertThat(new VehicleAiV2Access(props).allows(OTHER)).isTrue();
    }

    @Test
    @DisplayName("베타 모드는 GAME_DESIGN · REALISTIC_PHOTO 둘이고 LEGACY 는 고를 수 없다")
    void 베타_모드_목록() {
        assertThat(VehicleAiV2Access.V2_MODES).containsExactly(GenerationMode.GAME_DESIGN, GenerationMode.REALISTIC_PHOTO);
        assertThat(GenerationMode.LEGACY.isV2()).isFalse();
    }

    @Test
    @DisplayName("모드 문자열 해석: 비우면 LEGACY, 대소문자 · 공백만 너그럽게, 그 밖은 거절")
    void 모드_해석() {
        assertThat(GenerationMode.parse(null)).contains(GenerationMode.LEGACY);
        assertThat(GenerationMode.parse("  ")).contains(GenerationMode.LEGACY);
        assertThat(GenerationMode.parse(" game_design ")).contains(GenerationMode.GAME_DESIGN);
        assertThat(GenerationMode.parse("REALISTIC_PHOTO")).contains(GenerationMode.REALISTIC_PHOTO);
        assertThat(GenerationMode.parse("game-design")).isEmpty();
        assertThat(GenerationMode.parse("PHOTO")).isEmpty();
        assertThat(GenerationMode.GAME_DESIGN.wireName()).isEqualTo("game_design");
    }
}
