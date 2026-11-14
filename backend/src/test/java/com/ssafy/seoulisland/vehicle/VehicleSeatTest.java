package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.*;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import tools.jackson.databind.json.JsonMapper;

class VehicleSeatTest {
    private final JsonMapper json = JsonMapper.builder().build();
    private final String valid = """
            {"schemaVersion":1,"position":[0,0,0],"yawDegrees":0,"avatarScale":1}
            """;

    @Test void zeroRoundTripAndMissingFallback() {
        var seat = VehicleSeat.parse(json.readTree(valid));
        assertThat(seat.position()).containsExactly(0.0, 0.0, 0.0);
        assertThat(seat.yawDegrees()).isZero();
        assertThat(VehicleSeat.read(json.readTree(json.writeValueAsString(seat)))).isEqualTo(seat);
        for (String invalid : List.of("{}", "null", "{\"schemaVersion\":2}", "[]")) {
            assertThat(VehicleSeat.read(json.readTree(invalid))).isNull();
        }
    }

    @Test void rejectsUnknownFieldsWrongTypesAndBounds() {
        for (String raw : List.of(valid.replace("\"schemaVersion\":1", "\"schemaVersion\":4294967297"),
                valid.replace("[0,0,0]", "[3,0,0]"), valid.replace("[0,0,0]", "[0,4,0]"),
                valid.replace("[0,0,0]", "[0,0,-3]"), valid.replace("[0,0,0]", "[0,0]"),
                valid.replace("\"yawDegrees\":0", "\"yawDegrees\":181"),
                valid.replace("\"avatarScale\":1", "\"avatarScale\":0"),
                valid.replace("\"avatarScale\":1", "\"avatarScale\":\"1\""),
                valid.replace("\"avatarScale\":1", "\"avatarScale\":1e999"),
                valid.replace("\"avatarScale\":1", "\"avatarScale\":1,\"url\":\"bad\""))) {
            assertThatThrownBy(() -> VehicleSeat.parse(json.readTree(raw))).isInstanceOf(ApiV1Exception.class);
            assertThat(VehicleSeat.read(json.readTree(raw))).isNull();
        }
    }

    @Test void independentAccessFailsClosed() {
        UUID player = UUID.randomUUID();
        assertThat(new VehicleSeatAccess(true, player.toString()).allows(player)).isTrue();
        assertThat(new VehicleSeatAccess(false, player.toString()).allows(player)).isFalse();
        assertThat(new VehicleSeatAccess(true, "").allows(player)).isFalse();
        assertThat(new VehicleSeatAccess(true, player.toString()).allows(UUID.randomUUID())).isFalse();
    }

    @Test void appearancePreservesSeatOnReadAndWrite() {
        String raw = "{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"seat\":" + valid + "}";
        var written = VehicleAppearance.parseWrite(json.readTree(raw), json);
        assertThat(written.seat()).isNotNull();
        assertThat(VehicleAppearance.read(json.writeValueAsString(written.view()), json)).isEqualTo(written);
        assertThat(VehicleAppearance.read(raw.replace("\"yawDegrees\":0", "\"yawDegrees\":999"), json).seat()).isNull();
    }

    @Test void explicitPublicFlagsKeepAnonymousAndDisabledAccessClosed() {
        UUID player=UUID.randomUUID();
        var seat=new VehicleSeatAccess(true,"");
        org.springframework.test.util.ReflectionTestUtils.setField(seat,"publicEnabled",true);
        assertThat(seat.allows(player)).isTrue();assertThat(seat.allows(null)).isFalse();
        var disabled=new VehicleSeatAccess(false,"");org.springframework.test.util.ReflectionTestUtils.setField(disabled,"publicEnabled",true);
        assertThat(disabled.allows(player)).isFalse();
        var generation=new VehicleAiV2Access(new VehicleAiV2Properties(true,List.of(),true));
        assertThat(generation.allows(player)).isTrue();assertThat(generation.allows(null)).isFalse();
        var warnings=new VehicleQualityWarnings(json,true,"");org.springframework.test.util.ReflectionTestUtils.setField(warnings,"publicEnabled",true);
        assertThat(warnings.allows(player)).isTrue();assertThat(warnings.allows(null)).isFalse();
    }
}
