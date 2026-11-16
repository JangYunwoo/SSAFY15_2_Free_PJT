package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 차체 단일 색상 MVP: PUT /api/v1/me/vehicles/{id}/appearance 와 섬(WebSocket) 반영.
 *
 * <p>차는 실제 생성 → worker 완료(서버 GLB 검사) → 저장 → 활성 차량 지정 경로로 만든다.
 * 도색 능력은 그 검사 결과에서만 생긴다 — 테스트도 DB 에 능력을 직접 넣지 않는다 (막는 쪽 테스트만 예외).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"app.vehicle-seat.chat-enabled=true","app.vehicle-seat.appearance-enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleAppearanceApiTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";
    private static final String PASSWORD = "testpassword1";

    @LocalServerPort
    int port;

    @Autowired
    JsonMapper mapper;

    @Autowired
    JdbcTemplate jdbc;

    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.ssafy.seoulisland.vehicle.VehicleSeatAccess seatAccess;

    @org.springframework.test.context.bean.override.mockito.MockitoBean
    com.ssafy.seoulisland.npc.NpcThinkBridge seatBrain;

    @org.springframework.test.context.bean.override.mockito.MockitoSpyBean
    com.ssafy.seoulisland.vehicle.VehicleQualityWarnings quality;

    @Autowired com.ssafy.seoulisland.vehicle.VehicleAppearanceService appearanceService;

    private Member visualMember(String mode) throws Exception {
        Member m=memberWithVehicle(java.nio.file.Files.readAllBytes(java.nio.file.Path.of("../frontend/tests/fixtures/vehicle-explicit-parts.glb")));
        jdbc.update("UPDATE generation_jobs SET generation_mode=? WHERE id=(SELECT generation_job_id FROM generated_assets WHERE owned_asset_id=?::uuid)",mode,m.assetId());
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(m.id()))).thenReturn(true);
        return m;
    }
    private Map<String,Object> visualAppearance() {
        return Map.of("schemaVersion",1,"paint",Map.of("primary","#FF0000"),"seat",seat(),
            "visual",Map.of("schemaVersion",1,"wheelScale",1.2,"hiddenParts",List.of("roof-antenna")));
    }
    private Res putFull(Member actor,String target,long revision,Map<String,Object> appearance) {
        Map<String,Object> body=new HashMap<>();body.put("expectedRevision",revision);body.put("seat",appearance.get("seat"));body.put("appearance",appearance);
        return api().send("PUT","/api/v1/me/vehicles/"+target+"/seat",body,actor.session());
    }
    @Test void explicitVisualGlbSaveReadReconnectOwnershipConflictAndLegacyClientPreservation() throws Exception {
        for(String mode:List.of("GAME_DESIGN","REALISTIC_PHOTO")) {
            Member a=visualMember(mode), b=member();
            org.mockito.Mockito.doReturn(true).when(quality).allows(UUID.fromString(a.id()));
            String qualityPath="/api/v1/me/vehicles/"+a.assetId()+"/quality";
            var originalQuality=api().send("GET",qualityPath,null,a.session());
            assertThat(originalQuality.status()).isEqualTo(200);
            assertThat(originalQuality.child("inspectionTarget").get("source")).isEqualTo("ORIGINAL_GLB");
            assertThat(((Number)originalQuality.child("inspectionTarget").get("appearanceRevision")).longValue()).isZero();
            var before=api().send("GET","/api/v1/me/vehicles/"+a.assetId()+"/seat",null,a.session());
            assertThat(before.body().get("appearanceEnabled")).isEqualTo(true);
            assertThat(before.child("appearanceCapability").get("primaryPaint")).isEqualTo("material-role-v1");
            assertThat(putFull(b,a.assetId(),0,visualAppearance()).status()).isEqualTo(404);
            assertThat(revision(a.assetId())).isZero();
            var saved=putFull(a,a.assetId(),0,visualAppearance());assertThat(saved.status()).as("%s",saved.body()).isEqualTo(200);
            assertThat(saved.child("appearance").get("visual")).isEqualTo(visualAppearance().get("visual"));
            var editedQuality=api().send("GET",qualityPath,null,a.session());
            assertThat(editedQuality.status()).isEqualTo(200);
            assertThat(editedQuality.child("inspectionTarget").get("modelFileId")).isEqualTo(originalQuality.child("inspectionTarget").get("modelFileId"));
            assertThat(((Number)editedQuality.child("inspectionTarget").get("appearanceRevision")).longValue()).isEqualTo(1);
            assertThat(editedQuality.child("visual").get("status")).isEqualTo("UNAVAILABLE");
            assertThat(editedQuality.child("visual").get("codes")).isEqualTo(List.of("VISUAL_EDITS_NOT_INSPECTED"));
            assertThat(editedQuality.child("dimensions")).isEqualTo(originalQuality.child("dimensions"));
            assertThat(putFull(a,a.assetId(),0,visualAppearance()).code()).isEqualTo("APPEARANCE_REVISION_CONFLICT");
            String again=login(a.loginId());
            var read=api().send("GET","/api/v1/me/vehicles/"+a.assetId()+"/seat",null,again);
            assertThat(read.child("appearance")).isEqualTo(saved.child("appearance"));
            assertThat(putSeat(a,a.assetId(),1,null).child("appearance").get("visual")).isEqualTo(saved.child("appearance").get("visual"));
            assertThat(put(a,a.assetId(),2,"#0000FF").child("appearance").get("visual")).isEqualTo(saved.child("appearance").get("visual"));
        }
    }
    @Test void fullEditIsFreeStrictBoundedAndIndependentFlagKeepsSeatUsable() throws Exception {
        Member a=visualMember("GAME_DESIGN");long coins=coins(a.id()), ledger=count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid",a.id());
        var bad=new HashMap<>(visualAppearance());bad.put("visual",Map.of("schemaVersion",1,"wheelScale",2,"hiddenParts",List.of()));
        assertThat(putFull(a,a.assetId(),0,bad).status()).isEqualTo(400);
        bad.put("visual",Map.of("schemaVersion",1,"wheelScale",1,"hiddenParts",List.of("invented-part")));
        assertThat(putFull(a,a.assetId(),0,bad).code()).isEqualTo("APPEARANCE_NOT_SUPPORTED");
        bad.put("unknown","x".repeat(9000));assertThat(putFull(a,a.assetId(),0,bad).status()).isEqualTo(400);
        org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"appearanceEnabled",false);
        try {
            assertThat(putFull(a,a.assetId(),0,visualAppearance()).code()).isEqualTo("APPEARANCE_NOT_SUPPORTED");
            assertThat(putSeat(a,a.assetId(),0,seat()).status()).isEqualTo(200);
        } finally { org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"appearanceEnabled",true); }
        assertThat(putFull(a,a.assetId(),1,visualAppearance()).status()).isEqualTo(200);
        assertThat(coins(a.id())).isEqualTo(coins);assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid",a.id())).isEqualTo(ledger);
    }
    @Test void fullVisualEditsBroadcastAndLateJoinReplaysOnlyOwnedInstance() throws Exception {
        Member a=visualMember("REALISTIC_PHOTO");Client driver=open(a.session());driver.send(hello(a.assetId()));String aid=driver.await("welcome").path("you").asText();
        Client watcher=open(member().session());watcher.send(hello(null));watcher.await("welcome");
        assertThat(putFull(a,a.assetId(),0,visualAppearance()).status()).isEqualTo(200);
        var changed=watcher.await("vehicle-appearance");assertThat(changed.path("app").path("e").path("wheelScale").asDouble()).isEqualTo(1.2);
        assertThat(changed.path("app").path("e").path("hiddenParts").path(0).asText()).isEqualTo("roof-antenna");
        Client late=open(member().session());late.send(hello(null));
        assertThat(find(late.await("welcome").path("players"),aid).path("v").path("app").path("e")).isEqualTo(changed.path("app").path("e"));
    }

    @Test void qualityReportSurvivesGenerationSaveReadAndFlagOffWithoutChangingSeatGate() {
        for(String mode:List.of("GAME_DESIGN","REALISTIC_PHOTO")) {
            Member m=member(); UUID player=UUID.fromString(m.id());
            org.mockito.Mockito.doReturn(true).when(quality).allows(player);
            String jobId=finishedJob(m,GlbFixtures.car(),mode);
            String raw=jdbc.queryForObject("SELECT validation_report_json::text FROM generation_artifacts WHERE generation_job_id=?::uuid",String.class,jobId);
            assertThat(mapper.readTree(raw).path("qualityWarnings").path("status").asText()).isEqualTo("OK");
            Res detail=api().send("GET","/api/v1/generation-jobs/"+jobId,null,m.session());
            assertThat(asMap(detail.child("artifact").get("validationReport"))).containsKey("qualityWarnings");
            Res saved=api().sendWithHeaders("POST","/api/v1/generation-jobs/"+jobId+"/save",null,Map.of("Idempotency-Key",UUID.randomUUID().toString(),"Cookie",m.session()));
            assertThat(saved.status()).isEqualTo(201); String asset=(String)saved.body().get("assetId");
            String path="/api/v1/me/vehicles/"+asset+"/quality";
            Res read=api().send("GET",path,null,m.session());
            assertThat(read.status()).isEqualTo(200); assertThat(read.child("dimensions").get("status")).isEqualTo("OK");
            assertThat(read.body().get("technicalStatus")).isEqualTo("PASSED");
            assertThat(api().send("GET","/api/v1/me/vehicles/"+asset+"/seat",null,m.session()).status()).isEqualTo(403);
            org.mockito.Mockito.when(seatAccess.allows(player)).thenReturn(true);
            assertThat(putSeat(new Member(m.session(),m.id(),asset,m.loginId()),asset,0,Map.of("schemaVersion",1,"position",List.of(0,2,0),"yawDegrees",0,"avatarScale",1)).status()).isEqualTo(200);
            assertThat(api().send("GET",path,null,m.session()).child("seat").get("status")).isEqualTo("WARNING");
            Member other=member(); org.mockito.Mockito.doReturn(true).when(quality).allows(UUID.fromString(other.id()));
            assertThat(api().send("GET",path,null,other.session()).status()).isEqualTo(404);
            org.mockito.Mockito.doReturn(false).when(quality).allows(player);
            assertThat(api().send("GET",path,null,m.session()).body().get("enabled")).isEqualTo(false);
            Res hidden=api().send("GET","/api/v1/generation-jobs/"+jobId,null,m.session());
            assertThat(asMap(hidden.child("artifact").get("validationReport"))).doesNotContainKey("qualityWarnings");
            assertThat(jdbc.queryForObject("SELECT validation_status FROM generation_artifacts WHERE generation_job_id=?::uuid",String.class,jobId)).isEqualTo("PASSED");
        }
    }

    @Test void seatChatInterpretsOnlyAndRejectsOtherOwnersAndUnsupportedVehicles() {
        Member a=seatMember("GAME_DESIGN"), b=seatMember("REALISTIC_PHOTO");
        org.mockito.Mockito.when(seatBrain.seat(org.mockito.ArgumentMatchers.anyList(),org.mockito.ArgumentMatchers.anyMap(),org.mockito.ArgumentMatchers.any()))
            .thenReturn(new com.ssafy.seoulisland.npc.NpcThinkBridge.PlanReply("{\"type\":\"yaw\",\"value\":0,\"relative\":false}",null));
        var body=new HashMap<String,Object>(); body.put("text","방향 0도");body.put("requestId","request_api_test");body.put("current",seat());body.put("selected",null);
        String path="/api/v1/me/vehicles/"+a.assetId()+"/seat/interpret";
        Res interpreted=api().send("POST",path,body,a.session());
        assertThat(interpreted.status()).as("%s",interpreted.body()).isEqualTo(200);
        Res read=api().send("GET","/api/v1/me/vehicles/"+a.assetId()+"/seat",null,a.session());
        assertThat(((Number)read.body().get("appearanceRevision")).longValue()).isZero();
        assertThat(api().send("POST",path,body,b.session()).status()).isEqualTo(404);
        body.put("text","x".repeat(9000));
        assertThat(api().send("POST",path,body,a.session()).status()).isEqualTo(400);
        body.put("text","조금 높여줘");
        jdbc.update("UPDATE generation_jobs SET generation_mode='LEGACY' WHERE id=(SELECT generation_job_id FROM generated_assets WHERE owned_asset_id=?::uuid)",a.assetId());
        assertThat(api().send("POST",path,body,a.session()).status()).isEqualTo(400);
    }

    // ---- 1116 기능 2: 생성 결과 화면 편집 (전체 색 · 저장 전 채팅) ----
    private Member aiBodyMember(String mode) {
        Member member = memberWithVehicle(GlbFixtures.car()); // 칠할 자리 마스크가 없는 AI 몸통 (능력 unsupported)
        jdbc.update("UPDATE generation_jobs SET generation_mode=? WHERE id=(SELECT generation_job_id FROM generated_assets WHERE owned_asset_id=?::uuid)", mode, member.assetId());
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(member.id()))).thenReturn(true);
        return member;
    }
    private Map<String,Object> tinted(String color) {
        Map<String,Object> paint=new HashMap<>(); paint.put("primary",color);
        return Map.of("schemaVersion",1,"paint",paint,"seat",seat());
    }

    @Test void aiBodyWholeTintFollowsResultEditFlagAndKeepsSavedPaint() {
        Member a=aiBodyMember("GAME_DESIGN"), other=aiBodyMember("GAME_DESIGN");
        Res options=api().send("GET","/api/v1/me/vehicles/seat-editor",null,a.session());
        assertThat(options.body()).containsEntry("resultEditEnabled",true).containsEntry("appearanceEnabled",true);
        Res read=api().send("GET","/api/v1/me/vehicles/"+a.assetId()+"/seat",null,a.session());
        assertThat(asMap(read.body().get("appearanceCapability"))).containsEntry("primaryPaint","vertex-tint-v1");
        assertThat(putFull(other,a.assetId(),0,tinted("#FFD400")).status()).as("남의 차").isEqualTo(404);
        Res saved=putFull(a,a.assetId(),0,tinted("#FFD400"));
        assertThat(saved.status()).as("%s",saved.body()).isEqualTo(200);
        assertThat(primary(saved.child("appearance"))).isEqualTo("#FFD400");
        assertThat(jdbc.queryForObject("SELECT appearance_capability_json->>'primaryPaint' FROM vehicle_instances WHERE owned_asset_id=?::uuid",String.class,a.assetId()))
            .as("파생 능력은 저장하지 않는다").isEqualTo("unsupported");
        org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"resultEditEnabled",false);
        try {
            assertThat(api().send("GET","/api/v1/me/vehicles/seat-editor",null,a.session()).body()).containsEntry("resultEditEnabled",false);
            Res off=api().send("GET","/api/v1/me/vehicles/"+a.assetId()+"/seat",null,a.session());
            assertThat(asMap(off.body().get("appearanceCapability"))).containsEntry("primaryPaint","unsupported");
            assertThat(primary(asMap(off.body().get("appearance")))).as("저장된 외형은 그대로").isEqualTo("#FFD400");
            assertThat(putFull(a,a.assetId(),1,tinted("#00FF00")).code()).as("새 색 변경은 막힘").isEqualTo("APPEARANCE_NOT_SUPPORTED");
            Res seatOnly=putSeat(a,a.assetId(),1,seat());
            assertThat(seatOnly.status()).as("착석 편집은 유지: %s",seatOnly.body()).isEqualTo(200);
            assertThat(primary(seatOnly.child("appearance"))).isEqualTo("#FFD400");
        } finally { org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"resultEditEnabled",true); }
        Member painted=seatMember("GAME_DESIGN");
        assertThat(asMap(api().send("GET","/api/v1/me/vehicles/"+painted.assetId()+"/seat",null,painted.session()).body().get("appearanceCapability")))
            .as("마스크가 있는 차는 그대로").containsEntry("primaryPaint","vertex-weight-v1");
    }

    @Test void draftInterpretChecksJobOwnerStatusModeAndFlag() {
        Member a=member(), b=member();
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(a.id()))).thenReturn(true);
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(b.id()))).thenReturn(true);
        String job=finishedJob(a,GlbFixtures.car(),"GAME_DESIGN");
        org.mockito.Mockito.when(seatBrain.seat(org.mockito.ArgumentMatchers.anyList(),org.mockito.ArgumentMatchers.anyMap(),org.mockito.ArgumentMatchers.any()))
            .thenReturn(new com.ssafy.seoulisland.npc.NpcThinkBridge.PlanReply("{\"type\":\"bodyColor\",\"value\":\"#FFFF00\"}",null));
        Map<String,Object> paint=new HashMap<>(); paint.put("primary",null);
        var body=new HashMap<String,Object>(); body.put("text","노란색으로 해줘");body.put("requestId","draft_api_test_1");body.put("current",null);body.put("selected",null);
        body.put("appearance",Map.of("schemaVersion",1,"paint",paint));
        String path="/api/v1/me/vehicles/drafts/"+job+"/seat/interpret";
        Res editor=api().send("GET","/api/v1/me/vehicles/drafts/"+job+"/seat-editor",null,a.session());
        assertThat(editor.status()).as("%s",editor.body()).isEqualTo(200);
        assertThat(editor.body()).containsEntry("chatEnabled",true).containsEntry("appearanceEnabled",true);
        assertThat(asMap(editor.body().get("appearanceCapability"))).containsEntry("primaryPaint","vertex-tint-v1");
        assertThat(api().send("GET","/api/v1/me/vehicles/drafts/"+job+"/seat-editor",null,b.session()).status()).as("남의 작업").isEqualTo(404);
        Res ok=api().send("POST",path,body,a.session());
        assertThat(ok.status()).as("%s",ok.body()).isEqualTo(200);
        assertThat(ok.body()).containsEntry("status","ok").containsEntry("vehicleAssetId",job);
        assertThat(asMap(ok.body().get("command"))).containsEntry("type","bodyColor").containsEntry("value","#FFFF00");
        assertThat(count("SELECT count(*) FROM generated_assets WHERE generation_job_id=?::uuid",job)).as("저장하지 않는다").isZero();
        body.put("requestId","draft_api_test_2");
        assertThat(api().send("POST",path,body,b.session()).status()).as("남의 작업").isEqualTo(404);
        assertThat(api().send("POST","/api/v1/me/vehicles/drafts/"+UUID.randomUUID()+"/seat/interpret",body,a.session()).status()).isEqualTo(404);
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(a.id()))).thenReturn(false);
        assertThat(api().send("POST",path,body,a.session()).status()).as("착석 편집 대상 아님").isEqualTo(403);
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(a.id()))).thenReturn(true);
        org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"resultEditEnabled",false);
        try { assertThat(api().send("POST",path,body,a.session()).status()).as("플래그 꺼짐").isEqualTo(403); }
        finally { org.springframework.test.util.ReflectionTestUtils.setField(appearanceService,"resultEditEnabled",true); }
        jdbc.update("UPDATE generation_jobs SET generation_mode='LEGACY' WHERE id=?::uuid",job);
        assertThat(api().send("POST",path,body,a.session()).code()).as("예전 모드").isEqualTo("INVALID_APPEARANCE");
    }

    private Map<String, Object> seat() {
        return Map.of("schemaVersion", 1, "position", List.of(0, 1.2, 0), "yawDegrees", 0, "avatarScale", .7);
    }

    private Member seatMember(String mode) {
        Member member = memberWithVehicle(GlbFixtures.paintedCar());
        // Isolated Testcontainers fixture, never an operational vehicle or a GPU result.
        jdbc.update("UPDATE generation_jobs SET generation_mode=? WHERE id=(SELECT generation_job_id FROM generated_assets WHERE owned_asset_id=?::uuid)", mode, member.assetId());
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(member.id()))).thenReturn(true);
        return member;
    }

    private Res putSeat(Member who, String asset, long revision, Object seat) {
        Map<String, Object> body = new HashMap<>(); body.put("expectedRevision", revision); body.put("seat", seat);
        return api().send("PUT", "/api/v1/me/vehicles/" + asset + "/seat", body, who.session());
    }

    @Test void seatSaveRestoreConflictAndLegacyPaintPreservesSeat() {
        for (String mode : List.of("GAME_DESIGN", "REALISTIC_PHOTO")) {
            Member a = seatMember(mode);
            Res saved = putSeat(a, a.assetId(), 0, seat());
            assertThat(saved.status()).as("%s", saved.body()).isEqualTo(200);
            assertThat(((Number) asMap(saved.child("appearance").get("seat")).get("yawDegrees")).doubleValue()).isZero();
            assertThat(myVehicle(a.session(), a.assetId()).get("appearance")).isEqualTo(saved.body().get("appearance"));
            Res read = api().send("GET", "/api/v1/me/vehicles/" + a.assetId() + "/seat", null, a.session());
            assertThat(read.body()).isEqualTo(saved.body());
            assertThat(putSeat(a, a.assetId(), 0, null).code()).isEqualTo("APPEARANCE_REVISION_CONFLICT");
            assertThat(put(a, a.assetId(), 1, "#112233").child("appearance").get("seat")).isEqualTo(saved.child("appearance").get("seat"));
            String again = login(a.loginId());
            Map<String, Object> restored = myVehicle(again, a.assetId());
            assertThat(asMap(restored.get("appearance")).get("seat")).isEqualTo(saved.child("appearance").get("seat"));
            assertThat(api().send("GET", "/api/v1/me/worlds/" + worldId() + "/active-vehicle", null, again).body().get("appearance")).isEqualTo(restored.get("appearance"));
            assertThat(putSeat(new Member(again, a.id(), a.assetId(), a.loginId()), a.assetId(), 2, null).child("appearance")).doesNotContainKey("seat");
        }
    }

    @Test void seatAdmissionOwnershipAndStrictValidation() {
        Member a = seatMember("GAME_DESIGN"), other = member();
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(other.id()))).thenReturn(true);
        assertThat(putSeat(other, a.assetId(), 0, seat()).code()).isEqualTo("VEHICLE_NOT_FOUND");
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(a.id()))).thenReturn(false);
        assertThat(putSeat(a, a.assetId(), 0, seat()).status()).isEqualTo(403);
        org.mockito.Mockito.when(seatAccess.allows(UUID.fromString(a.id()))).thenReturn(true);
        for (Map<String, Object> bad : List.of(Map.<String, Object>of("schemaVersion", 2),
                Map.<String, Object>of("schemaVersion", 1, "position", List.of(0, 99, 0), "yawDegrees", 0, "avatarScale", 1))) {
            assertThat(putSeat(a, a.assetId(), 0, bad).code()).isEqualTo("INVALID_APPEARANCE");
        }
        assertThat(revision(a.assetId())).isZero();
        Member legacy = seatMember("LEGACY");
        assertThat(putSeat(legacy, legacy.assetId(), 0, seat()).code()).isEqualTo("INVALID_APPEARANCE");
        Res options = api().send("GET", "/api/v1/me/vehicles/seat-editor", null, a.session());
        assertThat(options.list("assetIds")).contains(a.assetId()).doesNotContain(legacy.assetId());
    }

    @Test void seatBroadcastAndLateJoinUseSavedMetadata() throws Exception {
        Member a = seatMember("GAME_DESIGN");
        Client ca = open(a.session()); ca.send(hello(a.assetId()));
        String aid = ca.await("welcome").path("you").stringValue();
        Client watcher = open(member().session()); watcher.send(hello(null)); watcher.await("welcome");
        assertThat(putSeat(a, a.assetId(), 0, seat()).status()).isEqualTo(200);
        JsonNode changed = watcher.await("vehicle-appearance");
        assertThat(changed.path("app").path("s").path("position").get(1).asDouble()).isEqualTo(1.2);
        Client late = open(member().session()); late.send(hello(null));
        JsonNode seen = find(late.await("welcome").path("players"), aid);
        assertThat(seen.path("v").path("app").path("s")).isEqualTo(changed.path("app").path("s"));
        assertThat(putSeat(a, a.assetId(), 1, null).status()).isEqualTo(200);
        assertThat(watcher.await("vehicle-appearance").path("app").has("s")).isFalse();
    }

    @Test void simultaneousSeatSavesHaveOneWinner() throws Exception {
        Member a = seatMember("REALISTIC_PHOTO");
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var first = pool.submit(() -> { start.await(); return putSeat(a, a.assetId(), 0, seat()); });
            var second = pool.submit(() -> { start.await(); return putSeat(a, a.assetId(), 0, seat()); });
            start.countDown();
            var outcomes = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
            assertThat(outcomes.stream().map(Res::status).sorted().toList()).containsExactly(200, 409);
            assertThat(revision(a.assetId())).isEqualTo(1);
        }
    }

    private ApiClient api;
    private final List<Client> clients = new ArrayList<>();

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @AfterEach
    void closeAll() throws Exception {
        for (Client c : clients) {
            if (c.session.isOpen()) {
                c.session.sendMessage(new org.springframework.web.socket.TextMessage("{\"t\":\"bye\"}")); // 직접 나감: 퇴장 유예 없이
                c.session.close();
            }
        }
    }

    // --- 저장 · 읽기 --------------------------------------------------------

    @Test
    @DisplayName("색을 저장하면 대문자로 정규화되고, 다시 로그인해도 목록·활성 차량에 그대로 남는다")
    void 저장과_재로그인_복원() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());

        Res saved = put(a, a.assetId(), 0, "#5aa9e6");
        assertThat(saved.status()).as("%s", saved.body()).isEqualTo(200);
        assertThat(saved.body().get("vehicleAssetId")).isEqualTo(a.assetId());
        assertThat(((Number) saved.body().get("appearanceRevision")).longValue()).isEqualTo(1);
        assertThat(primary(saved.child("appearance"))).isEqualTo("#5AA9E6");

        String again = login(a.loginId());
        Map<String, Object> item = myVehicle(again, a.assetId());
        assertThat(primary(asMap(item.get("appearance")))).isEqualTo("#5AA9E6");
        assertThat(((Number) item.get("appearanceRevision")).longValue()).isEqualTo(1);
        assertThat(asMap(item.get("appearanceCapability"))).containsEntry("primaryPaint", "vertex-weight-v1");

        Res active = api().send("GET", "/api/v1/me/worlds/" + worldId() + "/active-vehicle", null, again);
        assertThat(primary(active.child("appearance"))).isEqualTo("#5AA9E6");
        assertThat(((Number) active.body().get("appearanceRevision")).longValue()).isEqualTo(1);
        assertThat(active.child("appearanceCapability")).containsEntry("primaryPaint", "vertex-weight-v1");
    }

    @Test
    @DisplayName("null 은 원본 색으로 초기화로 저장되고 리비전이 오른다")
    void 초기화_저장() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        assertThat(put(a, a.assetId(), 0, "#FF0000").status()).isEqualTo(200);

        Res reset = put(a, a.assetId(), 1, null);
        assertThat(reset.status()).as("%s", reset.body()).isEqualTo(200);
        assertThat(((Number) reset.body().get("appearanceRevision")).longValue()).isEqualTo(2);
        assertThat(reset.child("appearance").get("paint")).isEqualTo(java.util.Collections.singletonMap("primary", null));

        Map<String, Object> item = myVehicle(a.session(), a.assetId());
        assertThat(primary(asMap(item.get("appearance")))).isNull();
        assertThat(((Number) item.get("appearanceRevision")).longValue()).isEqualTo(2);
    }

    @Test
    @DisplayName("오래된 리비전은 409 APPEARANCE_REVISION_CONFLICT 와 서버의 현재 상태를 받는다")
    void 리비전_충돌() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        assertThat(put(a, a.assetId(), 0, "#112233").status()).isEqualTo(200);

        Res stale = put(a, a.assetId(), 0, "#445566");
        assertThat(stale.status()).isEqualTo(409);
        assertThat(stale.code()).isEqualTo("APPEARANCE_REVISION_CONFLICT");
        assertThat(((Number) stale.details().get("appearanceRevision")).longValue()).isEqualTo(1);
        assertThat(primary(asMap(stale.details().get("appearance")))).isEqualTo("#112233");
        assertThat(primary(asMap(myVehicle(a.session(), a.assetId()).get("appearance")))).isEqualTo("#112233");
    }

    @Test
    @DisplayName("남의 차 · 없는 차 · 자동차가 아닌 자산은 404 VEHICLE_NOT_FOUND, 쓸 수 없는 차는 409 VEHICLE_NOT_ACTIVE")
    void 소유와_상태() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        Member b = member();

        Res other = put(b, a.assetId(), 0, "#000000");
        assertThat(other.status()).isEqualTo(404);
        assertThat(other.code()).isEqualTo("VEHICLE_NOT_FOUND");
        assertThat(put(a, UUID.randomUUID().toString(), 0, "#000000").code()).isEqualTo("VEHICLE_NOT_FOUND");

        jdbc.update("UPDATE owned_assets SET lifecycle_status='SUSPENDED' WHERE id=?::uuid", a.assetId());
        Res inactive = put(a, a.assetId(), 0, "#000000");
        assertThat(inactive.status()).isEqualTo(409);
        assertThat(inactive.code()).isEqualTo("VEHICLE_NOT_ACTIVE");

        jdbc.update("UPDATE owned_assets SET lifecycle_status='ACTIVE', asset_type='PROPERTY' WHERE id=?::uuid", a.assetId());
        assertThat(put(a, a.assetId(), 0, "#000000").code()).isEqualTo("VEHICLE_NOT_FOUND");
        jdbc.update("UPDATE owned_assets SET asset_type='VEHICLE' WHERE id=?::uuid", a.assetId());

        assertThat(revision(a.assetId())).as("거절된 요청은 아무것도 바꾸지 않는다").isZero();
    }

    @Test
    @DisplayName("검증된 마스크가 없는 차는 409 APPEARANCE_NOT_SUPPORTED, 모르는 능력 값도 막는다")
    void 지원하지_않는_차() {
        Member legacy = memberWithVehicle(GlbFixtures.car());
        Map<String, Object> item = myVehicle(legacy.session(), legacy.assetId());
        assertThat(asMap(item.get("appearanceCapability"))).containsEntry("primaryPaint", "unsupported");

        Res denied = put(legacy, legacy.assetId(), 0, "#5AA9E6");
        assertThat(denied.status()).isEqualTo(409);
        assertThat(denied.code()).isEqualTo("APPEARANCE_NOT_SUPPORTED");

        // 칠할 수 없는 차(AI 차체)도 바퀴 방식만은 고를 수 있다 (색은 null 그대로)
        Map<String, Object> noPaint = new HashMap<>();
        noPaint.put("primary", null);
        Res wheels = send(legacy, legacy.assetId(), Map.of("expectedRevision", 0,
                "appearance", Map.of("schemaVersion", 1, "paint", noPaint, "wheels", "default")));
        assertThat(wheels.status()).as("바퀴만: %s", wheels.body()).isEqualTo(200);
        assertThat(wheels.child("appearance")).containsEntry("wheels", "default");
        assertThat(put(legacy, legacy.assetId(), 1, "#5AA9E6").code()).as("그래도 칠하기는 막힌다").isEqualTo("APPEARANCE_NOT_SUPPORTED");

        Member painted = memberWithVehicle(GlbFixtures.paintedCar());
        jdbc.update("""
                UPDATE vehicle_instances SET appearance_capability_json='{"schemaVersion":1,"primaryPaint":"vertex-weight-v2"}'::jsonb
                 WHERE owned_asset_id=?::uuid""", painted.assetId());
        assertThat(put(painted, painted.assetId(), 0, "#5AA9E6").code()).isEqualTo("APPEARANCE_NOT_SUPPORTED");
        assertThat(asMap(myVehicle(painted.session(), painted.assetId()).get("appearanceCapability")))
                .containsEntry("primaryPaint", "unsupported");
    }

    @Test
    @DisplayName("잘못된 색 · 모르는 키 · 모르는 스키마 · 너무 큰 값은 400")
    void 입력_검사() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        Res badHex = put(a, a.assetId(), 0, "blue");
        assertThat(badHex.status()).isEqualTo(400);
        assertThat(badHex.code()).isEqualTo("INVALID_APPEARANCE");
        assertThat(badHex.details()).containsEntry("field", "appearance.paint.primary");

        Res unknown = send(a, a.assetId(), Map.of("expectedRevision", 0,
                "appearance", Map.of("schemaVersion", 1, "paint", Map.of("primary", "#000000"), "decal", "x")));
        assertThat(unknown.code()).isEqualTo("INVALID_APPEARANCE");
        assertThat(unknown.details()).containsEntry("field", "appearance.decal");

        Res schema = send(a, a.assetId(), Map.of("expectedRevision", 0,
                "appearance", Map.of("schemaVersion", 2, "paint", Map.of("primary", "#000000"))));
        assertThat(schema.status()).isEqualTo(400);
        assertThat(schema.code()).isEqualTo("UNSUPPORTED_APPEARANCE_SCHEMA");

        Res huge = send(a, a.assetId(), Map.of("expectedRevision", 0,
                "appearance", Map.of("schemaVersion", 1, "paint", Map.of("primary", "#000000"), "x", "a".repeat(3000))));
        assertThat(huge.code()).isEqualTo("INVALID_APPEARANCE");

        Res noRevision = send(a, a.assetId(), Map.of(
                "appearance", Map.of("schemaVersion", 1, "paint", Map.of("primary", "#000000"))));
        assertThat(noRevision.details()).containsEntry("field", "expectedRevision");
        assertThat(revision(a.assetId())).isZero();
    }

    @Test
    @DisplayName("색 저장은 무료다: 코인 · 원장 · business operation 이 바뀌지 않는다")
    void 무료() {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        long coins = coins(a.id());
        long ledger = count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", a.id());
        long operations = count("SELECT count(*) FROM business_operations WHERE actor_player_id=?::uuid", a.id());

        assertThat(put(a, a.assetId(), 0, "#ABCDEF").status()).isEqualTo(200);
        assertThat(put(a, a.assetId(), 1, null).status()).isEqualTo(200);

        assertThat(coins(a.id())).isEqualTo(coins);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", a.id())).isEqualTo(ledger);
        assertThat(count("SELECT count(*) FROM business_operations WHERE actor_player_id=?::uuid", a.id())).isEqualTo(operations);
    }

    // --- 섬 반영 ------------------------------------------------------------

    @Test
    @DisplayName("저장하면 같은 섬의 다른 주민이 vehicle-appearance 를 받고, 초기화(p:null)도 더 높은 리비전으로 온다")
    void 섬에_반영() throws Exception {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        Client ca = open(a.session());
        ca.send(hello(a.assetId()));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null));
        JsonNode seen = find(cb.await("welcome").path("players"), aid);
        assertThat(seen.path("v").path("vehicleAssetId").stringValue()).isEqualTo(a.assetId());
        assertThat(seen.path("v").path("app").path("r").asLong()).isZero();
        assertThat(seen.path("v").path("app").path("p").isNull()).isTrue();

        assertThat(put(a, a.assetId(), 0, "#5aa9e6").status()).isEqualTo(200);
        JsonNode painted = cb.await("vehicle-appearance");
        assertThat(painted.path("residentId").stringValue()).isEqualTo(aid);
        assertThat(painted.path("vehicleAssetId").stringValue()).isEqualTo(a.assetId());
        assertThat(painted.path("app").path("v").asInt()).isEqualTo(1);
        assertThat(painted.path("app").path("r").asLong()).isEqualTo(1);
        assertThat(painted.path("app").path("p").stringValue()).isEqualTo("#5AA9E6");
        assertThat(painted.has("glb")).as("외형 알림은 모델 주소를 싣지 않는다").isFalse();
        assertThat(cb.none("vehicle", 300)).as("차 바뀜(모델 다시 받기)으로 알리지 않는다").isTrue();

        assertThat(put(a, a.assetId(), 1, null).status()).isEqualTo(200);
        JsonNode reset = cb.await("vehicle-appearance");
        assertThat(reset.path("app").path("r").asLong()).isEqualTo(2);
        assertThat(reset.path("app").path("p").isNull()).isTrue();

        // 늦게 들어온 주민은 welcome 의 전체 차 정보로 최신 외형을 받는다
        assertThat(put(a, a.assetId(), 2, "#112233").status()).isEqualTo(200);
        cb.await("vehicle-appearance");
        Client late = open(member().session());
        late.send(hello(null));
        JsonNode lateSeen = find(late.await("welcome").path("players"), aid);
        assertThat(lateSeen.path("v").path("app").path("r").asLong()).isEqualTo(3);
        assertThat(lateSeen.path("v").path("app").path("p").stringValue()).isEqualTo("#112233");
    }

    @Test
    @DisplayName("바퀴 방식을 저장하면 응답 · 섬 알림(w) · 늦게 들어온 주민 모두 같은 값, auto 로 되돌리면 w 가 없다")
    void 바퀴_방식_섬_반영() throws Exception {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        Client ca = open(a.session());
        ca.send(hello(a.assetId()));
        String aid = ca.await("welcome").path("you").stringValue();
        Client cb = open(member().session());
        cb.send(hello(null));
        assertThat(find(cb.await("welcome").path("players"), aid).path("v").path("app").has("w")).isFalse();

        Map<String, Object> paint = new HashMap<>();
        paint.put("primary", null);
        Res saved = send(a, a.assetId(), Map.of("expectedRevision", 0,
                "appearance", Map.of("schemaVersion", 1, "paint", paint, "wheels", "default")));
        assertThat(saved.status()).isEqualTo(200);
        assertThat(saved.child("appearance")).containsEntry("wheels", "default");
        JsonNode changed = cb.await("vehicle-appearance");
        assertThat(changed.path("app").path("w").stringValue()).isEqualTo("default");
        assertThat(changed.path("app").path("r").asLong()).isEqualTo(1);

        Client late = open(member().session());
        late.send(hello(null));
        assertThat(find(late.await("welcome").path("players"), aid).path("v").path("app").path("w").stringValue()).isEqualTo("default");

        Res back = send(a, a.assetId(), Map.of("expectedRevision", 1,
                "appearance", Map.of("schemaVersion", 1, "paint", paint, "wheels", "auto")));
        assertThat(back.status()).isEqualTo(200);
        assertThat(back.child("appearance")).doesNotContainKey("wheels");
        assertThat(cb.await("vehicle-appearance").path("app").has("w")).isFalse();
    }

    @Test
    @DisplayName("다시 들어오면 저장한 색이 join 프로필에 실린다")
    void 재접속_복원() throws Exception {
        Member a = memberWithVehicle(GlbFixtures.paintedCar());
        assertThat(put(a, a.assetId(), 0, "#ff8800").status()).isEqualTo(200);
        Client watcher = open(member().session());
        watcher.send(hello(null));
        watcher.await("welcome");

        Client ca = open(login(a.loginId()));
        ca.send(hello(a.assetId()));
        assertThat(ca.await("welcome").path("vehicle").path("app").path("p").stringValue()).isEqualTo("#FF8800");
        JsonNode join = watcher.await("join").path("p").path("v");
        assertThat(join.path("app").path("r").asLong()).isEqualTo(1);
        assertThat(join.path("app").path("p").stringValue()).isEqualTo("#FF8800");
    }

    // --- 도우미 ------------------------------------------------------------

    private Res put(Member who, String assetId, long expectedRevision, String primary) {
        Map<String, Object> paint = new HashMap<>();
        paint.put("primary", primary);
        return send(who, assetId, Map.of("expectedRevision", expectedRevision,
                "appearance", Map.of("schemaVersion", 1, "paint", paint)));
    }

    private Res send(Member who, String assetId, Map<String, Object> body) {
        return api().send("PUT", "/api/v1/me/vehicles/" + assetId + "/appearance", body, who.session());
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object value) {
        return (Map<String, Object>) value;
    }

    private static String primary(Map<String, Object> appearance) {
        return (String) asMap(appearance.get("paint")).get("primary");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> myVehicle(String session, String assetId) {
        Res list = api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, session);
        assertThat(list.status()).isEqualTo(200);
        return list.list("items").stream().map(o -> (Map<String, Object>) o)
                .filter(m -> assetId.equals(m.get("assetId"))).findFirst()
                .orElseThrow(() -> new AssertionError("목록에 차가 없어요: " + list.body()));
    }

    private long revision(String assetId) {
        return jdbc.queryForObject("SELECT appearance_revision FROM vehicle_instances WHERE owned_asset_id=?::uuid",
                Long.class, assetId);
    }

    private long coins(String playerId) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?::uuid", Long.class, playerId);
    }

    private long count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }

    private String worldId() {
        return jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
    }

    private record Member(String session, String id, String assetId, String loginId) {
    }

    private String login(String loginId) {
        Res login = api().send("POST", "/api/v1/auth/login", Map.of("loginId", loginId, "password", PASSWORD), null);
        assertThat(login.cookie()).as("로그인: %s", login.body()).isNotNull();
        return login.cookie();
    }

    private Member member() {
        String uid = UUID.randomUUID().toString().substring(0, 8);
        String loginId = "ap" + uid;
        api().send("POST", "/api/v1/auth/signup", Map.of("loginId", loginId, "password", PASSWORD, "nickname", uid), null);
        String session = login(loginId);
        String id = (String) api().send("GET", "/api/v1/me", null, session).child("player").get("id");
        return new Member(session, id, null, loginId);
    }

    private Member memberWithVehicle(byte[] glb) {
        Member m = member();
        String jobId = finishedJob(m, glb);
        Res saved = api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString(), "Cookie", m.session()));
        assertThat(saved.status()).as("저장: %s", saved.body()).isEqualTo(201);
        String assetId = (String) saved.body().get("assetId");
        Res chosen = api().send("PUT", "/api/v1/me/worlds/" + worldId() + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), m.session());
        assertThat(chosen.status()).isEqualTo(200);
        return new Member(m.session(), m.id(), assetId, m.loginId());
    }

    @SuppressWarnings("unchecked")
    private String finishedJob(Member buyer, byte[] glb) {
        return finishedJob(buyer,glb,"LEGACY");
    }

    @SuppressWarnings("unchecked")
    private String finishedJob(Member buyer, byte[] glb, String fixtureMode) {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), buyer.session());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, buyer.session());
        Res created = com.ssafy.seoulisland.support.GenerationFixtures.submit(api(), Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), buyer.session());
        assertThat(created.status()).as("작업 생성: %s", created.body()).isEqualTo(202);
        String jobId = (String) created.body().get("jobId");

        // Isolated fixture: exercise both modes without a GPU or enabling generation admission.
        if (!"LEGACY".equals(fixtureMode)) jdbc.update("UPDATE generation_jobs SET generation_mode=? WHERE id=?::uuid",fixtureMode,jobId);

        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim", com.ssafy.seoulisland.support.GenerationFixtures.workerReadyBody(), workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png);
        Res completed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)),
                workerHeaders((String) claimed.body().get("leaseToken")));
        assertThat(completed.status()).as("완료: %s", completed.body()).isEqualTo(200);
        return jobId;
    }

    private static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("X-Worker-Id", WORKER_ID);
        headers.put("X-Worker-Secret", WORKER_SECRET);
        if (leaseToken != null) {
            headers.put("X-Lease-Token", leaseToken);
        }
        return headers;
    }

    private static byte[] png() {
        try {
            BufferedImage image = new BufferedImage(64, 48, BufferedImage.TYPE_INT_RGB);
            for (int x = 0; x < 64; x++) {
                for (int y = 0; y < 48; y++) {
                    image.setRGB(x, y, (x * 13 + y * 7) & 0xFFFFFF);
                }
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // --- 섬 접속 ------------------------------------------------------------

    class Client extends TextWebSocketHandler {
        final BlockingQueue<JsonNode> inbox = new LinkedBlockingQueue<>();
        WebSocketSession session;

        void send(Map<String, Object> msg) throws Exception {
            session.sendMessage(new TextMessage(mapper.writeValueAsString(msg)));
        }

        JsonNode await(String type) throws Exception {
            long until = System.currentTimeMillis() + 5_000;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(100, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return m;
                }
            }
            throw new AssertionError(type + " 메시지가 오지 않았어요");
        }

        boolean none(String type, long ms) throws Exception {
            long until = System.currentTimeMillis() + ms;
            while (System.currentTimeMillis() < until) {
                JsonNode m = inbox.poll(50, TimeUnit.MILLISECONDS);
                if (m != null && type.equals(m.path("t").stringValue())) {
                    return false;
                }
            }
            return true;
        }

        @Override
        protected void handleTextMessage(WebSocketSession s, TextMessage message) {
            inbox.add(mapper.readTree(message.getPayload()));
        }
    }

    private Client open(String cookie) throws Exception {
        Client c = new Client();
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        if (cookie != null) {
            headers.add("Cookie", cookie);
        }
        c.session = new StandardWebSocketClient()
                .execute(c, headers, URI.create("ws://localhost:" + port + "/ws/island")).get(5, TimeUnit.SECONDS);
        clients.add(c);
        return c;
    }

    private static Map<String, Object> hello(String vehicle) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("t", "hello", "name", "주민",
                "look", Map.of("type", "cat"), "x", 0, "z", 0, "pl", "world"));
        if (vehicle != null) {
            m.put("vehicle", vehicle);
        }
        m.put("car", null);
        return m;
    }

    private static JsonNode find(JsonNode players, String id) {
        for (JsonNode p : players) {
            if (p.path("id").stringValue().equals(id)) {
                return p;
            }
        }
        return null;
    }
}
