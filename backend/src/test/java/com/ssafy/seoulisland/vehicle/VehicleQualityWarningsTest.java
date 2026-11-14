package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.generation.*;
import com.ssafy.seoulisland.generation.validation.GlbValidator;
import com.ssafy.seoulisland.identity.GamePlayer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class VehicleQualityWarningsTest {
    final JsonMapper json=JsonMapper.builder().build();
    final UUID player=UUID.randomUUID();
    final VehicleQualityWarnings quality=new VehicleQualityWarnings(json,true,player.toString());
    GlbValidator.Report report(boolean passed,double w,double h,double l) {
        return new GlbValidator.Report(passed,passed?List.of():List.of("broken"),List.of("finiteNumbers"),
            new GlbValidator.Measured(1,1,1,0,0,0.,w,h,l,0.,0.));
    }
    JsonNode node(Object o) { return json.valueToTree(o); }
    @Test void archived_geometry_is_not_a_fresh_inspection_of_changed_visuals() {
        for(var mode:List.of(GenerationMode.GAME_DESIGN,GenerationMode.REALISTIC_PHOTO)) {
            assertThat(node(quality.visual(null,mode)).path("status").asText()).isEqualTo("NOT_APPLICABLE");
            assertThat(node(quality.visual("{\"schemaVersion\":1,\"paint\":{\"primary\":null}}",mode)).path("status").asText()).isEqualTo("NOT_APPLICABLE");
            var edited=node(quality.visual("{\"schemaVersion\":1,\"paint\":{\"primary\":\"#ff0000\"}}",mode));
            assertThat(edited.path("status").asText()).isEqualTo("UNAVAILABLE");
            assertThat(edited.path("codes").toString()).contains("VISUAL_EDITS_NOT_INSPECTED");
            assertThat(edited.path("source").asText()).isEqualTo("SAVED_VISUAL");
            assertThat(node(quality.visual("{\"schemaVersion\":1,\"paint\":{\"primary\":null},\"visual\":{\"schemaVersion\":1,\"wheelScale\":1.2,\"hiddenParts\":[]}}",mode)).path("codes").toString()).contains("VISUAL_EDITS_NOT_INSPECTED");
            assertThat(node(quality.visual("{malformed",mode)).path("codes").toString()).contains("INVALID_EDIT_METADATA");
        }
        assertThat(node(quality.visual("{\"paint\":{\"primary\":\"#ff0000\"}}",GenerationMode.LEGACY)).path("status").asText()).isEqualTo("NOT_APPLICABLE");
        assertThat(node(quality.visual(null,null)).path("status").asText()).isEqualTo("UNAVAILABLE");
    }
    @Test void normalAndFreeShapesAreObservationsNotCarGates() {
        for(var mode:List.of(GenerationMode.GAME_DESIGN,GenerationMode.REALISTIC_PHOTO)) {
            for(double[] dims:List.of(new double[]{1.8,1.45,4.3},new double[]{2.5,2.8,6.5},new double[]{1,1.2,6},new double[]{2,2.8,2})) {
                var r=VehicleQualityWarnings.dimensions(report(true,dims[0],dims[1],dims[2]),mode,"fixture");
                assertThat(r.get("status")).isEqualTo("OK"); assertThat(r).doesNotContainKeys("passed","score","similarity");
            }
            assertThat(VehicleQualityWarnings.dimensions(report(true,1.8,.6,6.5),mode,"fixture").get("status")).isEqualTo("WARNING");
            assertThat(VehicleQualityWarnings.dimensions(report(true,1.8,.6,6),mode,"fixture").get("status")).isEqualTo("OK");
        }
        assertThat(VehicleQualityWarnings.dimensions(report(true,.001,.001,10),GenerationMode.LEGACY,"fixture").get("status")).isEqualTo("NOT_APPLICABLE");
    }
    @Test void requiredFailureAndMissingMetricsNeverBecomeSuccess() {
        assertThat(VehicleQualityWarnings.dimensions(report(false,1,1,4),GenerationMode.GAME_DESIGN,"fixture").get("status")).isEqualTo("NOT_RUN");
        for(double invalid:List.of(Double.NaN,Double.POSITIVE_INFINITY,0.,-1.))
            assertThat(VehicleQualityWarnings.dimensions(report(true,invalid,1,4),GenerationMode.GAME_DESIGN,"fixture").get("status")).isEqualTo("UNAVAILABLE");
        assertThat(quality.stored("{}",GenerationMode.GAME_DESIGN).toString()).contains("UNAVAILABLE");
        assertThat(node(quality.stored("x".repeat(262145),GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("UNAVAILABLE");
    }
    @Test void archiveVersionViewerGateAndOptionalErrorRemainDistinct() {
        var r=report(true,1.8,.6,6.5);
        var archived=VehicleQualityWarnings.dimensions(r,GenerationMode.GAME_DESIGN,"SERVER_GLB_VALIDATION");
        String raw=json.writeValueAsString(Map.of("passed",true,"checked",List.of("finiteNumbers"),"measured",r.measured(),"qualityWarnings",archived));
        assertThat(quality.forViewer(raw,player,GenerationMode.GAME_DESIGN).path("qualityWarnings").path("status").asText()).isEqualTo("WARNING");
        var hidden=quality.forViewer(raw,UUID.randomUUID(),GenerationMode.GAME_DESIGN);
        assertThat(hidden.has("qualityWarnings")).isFalse(); assertThat(hidden.path("passed").asBoolean()).isTrue();
        assertThat(node(quality.stored(raw.replace("vehicle-warnings-v1","future-v9"),GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("UNAVAILABLE");
        assertThat(node(quality.stored(raw.replace("\"passed\":true","\"passed\":false"),GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("NOT_RUN");
        String unknown=json.writeValueAsString(Map.of("passed",true,"qualityWarnings",VehicleQualityWarnings.unavailable(GenerationMode.GAME_DESIGN)));
        assertThat(node(quality.stored(unknown,GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("UNAVAILABLE");
        String old=json.writeValueAsString(Map.of("passed",true,"measured",r.measured(),"generation",Map.of("url","file:///untrusted","score",100)));
        assertThat(node(quality.stored(old,GenerationMode.GAME_DESIGN)).path("source").asText()).isEqualTo("ARCHIVED_SERVER_MEASUREMENTS");
    }
    @Test void perOwnedSeatZeroThresholdsAndMalformedFallback() {
        String seat="{\"seat\":{\"schemaVersion\":1,\"position\":[0,0,0],\"yawDegrees\":0,\"avatarScale\":1}}";
        assertThat(node(quality.seat(seat,GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("OK");
        assertThat(node(quality.seat(seat.replace("[0,0,0]","[0,1.5,0]"),GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("OK");
        assertThat(node(quality.seat(seat.replace("[0,0,0]","[0,2,0]"),GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("WARNING");
        for(String bad:List.of(seat.replace("schemaVersion\":1","schemaVersion\":9"),seat.replace("[0,0,0]","[0,1e999,0]"),"not-json"))
            assertThat(node(quality.seat(bad,GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("UNAVAILABLE");
        assertThat(node(quality.seat("{}",GenerationMode.GAME_DESIGN)).path("status").asText()).isEqualTo("NOT_APPLICABLE");
    }
    @Test void independentFlagExactAccountAndWorkerJobTypeScope() {
        assertThat(new VehicleQualityWarnings(json,false,player.toString()).allows(player)).isFalse();
        assertThat(new VehicleQualityWarnings(json,true,"").allows(player)).isFalse(); assertThat(quality.allows(UUID.randomUUID())).isFalse();
        GenerationJob job=mock(GenerationJob.class); GamePlayer p=mock(GamePlayer.class);
        when(job.getRequesterPlayer()).thenReturn(p); when(p.getId()).thenReturn(player);
        when(job.getJobType()).thenReturn(JobType.IMAGE_TO_FISH);
        assertThat(quality.forJob(job,report(true,1,1,4))).isNull();
        when(job.getJobType()).thenReturn(JobType.IMAGE_TO_VEHICLE); when(job.getGenerationMode()).thenReturn(GenerationMode.REALISTIC_PHOTO);
        assertThat(quality.forJob(job,report(true,1,1,4)).get("status")).isEqualTo("OK");
    }
}
