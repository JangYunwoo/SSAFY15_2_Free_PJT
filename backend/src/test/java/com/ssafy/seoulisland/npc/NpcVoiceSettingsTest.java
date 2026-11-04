package com.ssafy.seoulisland.npc;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class NpcVoiceSettingsTest {
    @Test void validatesEnumsAndNumericBounds() {
        var valid = new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 101L);
        valid.validate();
        for (var invalid : java.util.List.of(
                new NpcVoiceSettings.Settings("other", "young_adult", "high", "normal", 1.0, 101L),
                new NpcVoiceSettings.Settings("female", "adult", "high", "normal", 1.0, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "loud", "normal", 1.0, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "sing", 1.0, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", Double.NaN, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", Double.POSITIVE_INFINITY, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 0.49, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 2.01, 101L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, -1L),
                new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.0, 2147483648L))) {
            assertThatThrownBy(invalid::validate).extracting("code").isEqualTo("INVALID_VOICE_SETTINGS");
        }
    }
    @Test void defaultDoesNotCreateOverride() {
        var settings = new NpcVoiceSettings(mock(JdbcTemplate.class));
        var entry = settings.get("seohyun");
        assertThat(entry.revision()).isZero();
        assertThat(entry.customized()).isFalse();
        assertThat(entry.settings()).isEqualTo(new NpcVoiceSettings.Settings("female", "young_adult", "high", "normal", 1.05, 101L));
    }
    @Test void defaultsCoverEveryAiNpcAndKeepCharacterAge() {
        var settings = new NpcVoiceSettings(mock(JdbcTemplate.class));
        assertThat(NpcVoiceSettings.supportedCodes()).containsExactlyInAnyOrderElementsOf(NpcSixOnlyLlmTest.SIX);
        assertThat(NpcVoiceSettings.routesToOmniVoice("rangi")).isTrue();
        assertThat(NpcVoiceSettings.supports("rangi")).isFalse();
        assertThat(settings.get("chicken").settings()).isEqualTo(new NpcVoiceSettings.Settings("male", "middle_aged", "low", "normal", 1.0, 109L));
        assertThat(settings.get("claw").settings()).isEqualTo(new NpcVoiceSettings.Settings("male", "elderly", "low", "normal", 0.92, 110L));
    }
    @Test void jsonBoundaryRejectsCoercionAndUnknownFields() {
        var json = tools.jackson.databind.json.JsonMapper.builder().build();
        String valid = "{\"gender\":\"female\",\"age\":\"young_adult\",\"tone\":\"high\",\"style\":\"normal\",\"speed\":1.0,\"seed\":101}";
        assertThat(NpcVoiceSettings.parse(json.readTree(valid)).seed()).isEqualTo(101L);
        for (String invalid : java.util.List.of(valid.replace("101", "1.5"), valid.replace("101", "true"),
                valid.replace("101", "\"101\""), valid.replace("1.0", "\"1.0\""),
                valid.replace("\"seed\":101", "\"seed\":101,\"extra\":1"), valid.replace(",\"seed\":101", ""))) {
            assertThatThrownBy(() -> NpcVoiceSettings.parse(json.readTree(invalid))).extracting("code").isEqualTo("INVALID_VOICE_SETTINGS");
        }
        for (String invalid : java.util.List.of("1.5", "true", "\"1\"", "-1", "9223372036854775808")) {
            assertThatThrownBy(() -> NpcVoiceSettings.integer(json.readTree(invalid), Long.MAX_VALUE)).extracting("code").isEqualTo("INVALID_VOICE_SETTINGS");
        }
    }
}
