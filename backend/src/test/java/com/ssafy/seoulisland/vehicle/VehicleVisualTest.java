package com.ssafy.seoulisland.vehicle;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;
import java.nio.file.*;
import java.util.*;
import com.ssafy.seoulisland.generation.validation.*;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import tools.jackson.databind.*;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

class VehicleVisualTest {
    final JsonMapper json=JsonMapper.builder().build();
    byte[] fixture() throws Exception { return Files.readAllBytes(Path.of("../frontend/tests/fixtures/vehicle-explicit-parts.glb")); }
    JsonNode document() throws Exception { return GlbDocument.parse(fixture(),json).json(); }
    @Test void actualGlbDeclaresOnlyBodyMaterialOneWheelAndExistingPart() throws Exception {
        var report=new GlbValidator(json).validate(fixture(),null,"{}");
        assertThat(report.failures()).isEmpty(); assertThat(report.passed()).isTrue();
        assertThat(report.primaryPaint()).isEqualTo("material-role-v1");
        assertThat(report.visual().bodyMaterials()).containsExactly("main-body");
        assertThat(report.visual().wheelNodes()).containsExactly("front-wheel");
        assertThat(report.visual().parts()).containsExactlyEntriesOf(Map.of("roof-antenna","지붕 안테나"));
        String archived=json.writeValueAsString(Map.of("passed",true,"appearanceCapability",Map.of("schemaVersion",1,"primaryPaint",report.primaryPaint(),"visual",report.visual())));
        var restored=VehicleAppearance.readCapability(VehicleAppearance.capabilityJsonFromValidationReport(archived,json),json);
        assertThat(restored.supportsPrimaryPaint()).isTrue(); assertThat(restored.visual()).isEqualTo(report.visual());
        assertThat(VehicleAppearance.readCapability("{}",json).visual()).isEqualTo(VehicleVisual.Capability.NONE);
    }
    @Test void unmarkedMeshNamesNeverCreateCapabilitiesAndMalformedTagsAreRejected() throws Exception {
        JsonNode tree=document();
        ((ObjectNode)tree.path("materials").path(0)).remove("extras");
        ((ObjectNode)tree.path("nodes").path(3)).remove("extras"); ((ObjectNode)tree.path("nodes").path(4)).remove("extras");
        ((ObjectNode)tree.path("nodes").path(3)).put("name","wheel");
        assertThat(VehicleVisual.fromGlb(tree)).isEqualTo(VehicleVisual.Capability.NONE);
        for(String bad:List.of("body","unknown")) {
            tree=document(); ((ObjectNode)tree.path("nodes").path(3).path("extras").path("seoulislandEdit")).put("role",bad);
            JsonNode invalid=tree; assertThatThrownBy(()->VehicleVisual.fromGlb(invalid)).isInstanceOf(ApiV1Exception.class);
        }
        tree=document(); ((ObjectNode)tree.path("materials").path(0)).put("alphaMode","BLEND");
        JsonNode glass=tree; assertThatThrownBy(()->VehicleVisual.fromGlb(glass)).isInstanceOf(ApiV1Exception.class);
        tree=document(); ((ObjectNode)tree.path("nodes").path(3).path("extras").path("seoulislandEdit")).put("id","main-body");
        JsonNode duplicate=tree; assertThatThrownBy(()->VehicleVisual.fromGlb(duplicate)).isInstanceOf(ApiV1Exception.class);
        tree=document(); ((ObjectNode)tree.path("nodes").path(0)).set("scale",json.readTree("[2,1,1]"));
        JsonNode unbaked=tree;assertThatThrownBy(()->VehicleVisual.fromGlb(unbaked)).isInstanceOf(ApiV1Exception.class);
        assertThat(VehicleAppearance.readCapability("{\"schemaVersion\":1,\"primaryPaint\":\"material-role-v1\"}",json).supportsPrimaryPaint()).isFalse();
    }
    @Test void visualRoundTripPreservesZeroSeatAndRejectsBadNewMetadata() throws Exception {
        String raw="""
            {"schemaVersion":1,"paint":{"primary":"#FF0000"},"seat":{"schemaVersion":1,"position":[0,0,0],"yawDegrees":0,"avatarScale":1},
             "visual":{"schemaVersion":1,"wheelScale":1.2,"hiddenParts":["roof-antenna"]}}
            """;
        var written=VehicleAppearance.parseWrite(json.readTree(raw),json);
        assertThat(written.seat().yawDegrees()).isZero();
        assertThat(VehicleAppearance.read(json.writeValueAsString(written.view()),json)).isEqualTo(written);
        VehicleVisual.requireSupported(written.visual(),VehicleVisual.fromGlb(document()));
        assertThatThrownBy(()->VehicleVisual.requireSupported(written.visual(),VehicleVisual.Capability.NONE)).isInstanceOf(ApiV1Exception.class);
        for(String replacement:List.of("0","2","1e999","\"1.2\"")) {
            String bad=raw.replace("\"wheelScale\":1.2","\"wheelScale\":"+replacement);
            assertThatThrownBy(()->VehicleAppearance.parseWrite(json.readTree(bad),json)).isInstanceOf(ApiV1Exception.class);
            assertThat(VehicleAppearance.read(bad,json).visual()).isNull();
        }
        assertThat(VehicleVisual.read(json.readTree("{\"schemaVersion\":2}"))).isNull();
    }
}
