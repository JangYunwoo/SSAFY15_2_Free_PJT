package com.ssafy.seoulisland.vehicle;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.support.*;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties="app.vehicle-input.correction-enabled=true")
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class VehicleInputCorrectionApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate db;
    @MockitoBean VehicleAiV2Access access;
    ApiClient api;
    CustomizationFixtures fx;
    static final String ROOT="/api/v1/vehicle-input/corrections";
    static final Map<String,String> WORKER=Map.of("X-Worker-Id","test-worker","X-Worker-Secret","test-worker-secret");
    @BeforeEach void setup() {
        api=new ApiClient(port); fx=new CustomizationFixtures(api,db);
        db.update("DELETE FROM vehicle_input_corrections"); db.update("DELETE FROM vehicle_input_workers");
        when(access.allows(any())).thenReturn(true);
    }
    ApiClient.Res claim(String version) {
        return api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/claim",Map.of("version",version),WORKER);
    }
    @Test void oversizedAndUnknownFieldsNeverCreateOrClaimWork() {
        var player=fx.newPlayer();
        assertThat(api.send("POST",ROOT,Map.of("fileId","x".repeat(2000),"requestKey",UUID.randomUUID()),player.session()).status()).isEqualTo(400);
        assertThat(api.send("POST",ROOT,Map.of("fileId",UUID.randomUUID(),"requestKey",UUID.randomUUID(),"url","https://invalid.example"),player.session()).status()).isEqualTo(400);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/claim",Map.of("version",VehicleInputCorrection.VERSION,"model","unsupported"),WORKER).status()).isEqualTo(400);
        assertThat(db.queryForObject("SELECT count(*) FROM vehicle_input_corrections",Long.class)).isZero();
    }
    @Test void realUploadSelectionLineageOwnershipIdempotencyAndFencing() {
        var owner=fx.newPlayer(); var other=fx.newPlayer();
        String source=fx.upload(owner,CustomizationFixtures.png(768,768,false),"image/png");
        var request=Map.of("fileId",source,"requestKey",UUID.randomUUID().toString());
        assertThat(api.send("POST",ROOT,request,owner.session()).status()).isEqualTo(503);
        assertThat(claim("old-version").status()).isEqualTo(503);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/claim",Map.of("version",VehicleInputCorrection.VERSION),Map.of()).status()).isEqualTo(401);
        assertThat(claim(VehicleInputCorrection.VERSION).status()).isEqualTo(200);
        // Existing file ownership policy hides the existence of others' files.
        assertThat(api.send("POST",ROOT,request,other.session()).status()).isEqualTo(404);
        var created=api.send("POST",ROOT,request,owner.session());
        assertThat(created.status()).isEqualTo(200);
        String id=(String)created.body().get("jobId");
        assertThat(api.send("POST",ROOT,request,owner.session()).body().get("jobId")).isEqualTo(id);
        assertThat(api.send("GET",ROOT+"/"+id,null,other.session()).status()).isEqualTo(404);
        var task=claim(VehicleInputCorrection.VERSION);
        assertThat(task.body().get("jobId")).isEqualTo(id);
        String png=Base64.getEncoder().encodeToString(CustomizationFixtures.png(768,768,false));
        var bad=Map.of("leaseToken",UUID.randomUUID().toString(),"png",png,"failed",false);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/"+id+"/complete",bad,WORKER).status()).isEqualTo(409);
        var good=Map.of("leaseToken",task.body().get("leaseToken"),"png",png,"failed",false);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/"+id+"/complete",good,WORKER).status()).isEqualTo(200);
        var saved=api.send("GET",ROOT+"/"+id,null,owner.session());
        assertThat(saved.body()).containsEntry("status","SUCCEEDED").containsEntry("sourceFileId",source);
        UUID output=UUID.fromString((String)saved.body().get("outputFileId"));
        assertThat(db.queryForObject("SELECT uploader_player_id FROM uploaded_files WHERE id=?",UUID.class,output)).isEqualTo(UUID.fromString(owner.id()));
        assertThat(db.queryForObject("SELECT count(*) FROM generation_jobs WHERE requester_player_id=?",Long.class,UUID.fromString(owner.id()))).isZero();
        var generation = com.ssafy.seoulisland.support.GenerationFixtures.submit(api, Map.of("mode","GAME_DESIGN",
                "inputs",java.util.List.of(Map.of("fileId",output.toString(),"viewRole","FRONT"))),owner.session());
        assertThat(generation.status()).isEqualTo(202);
        UUID generationId=UUID.fromString((String)generation.body().get("jobId"));
        assertThat(db.queryForObject("SELECT uploaded_file_id FROM generation_job_inputs WHERE generation_job_id=?",UUID.class,generationId)).isEqualTo(output);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/"+id+"/complete",good,WORKER).status()).isEqualTo(409);
    }
    @Test void cancellationDeadlineLimitsAndDisabledAccessPreserveOriginal() {
        var player=fx.newPlayer();
        String source=fx.upload(player,CustomizationFixtures.png(768,768,false),"image/png");
        claim(VehicleInputCorrection.VERSION);
        var make=api.send("POST",ROOT,Map.of("fileId",source,"requestKey",UUID.randomUUID().toString()),player.session());
        String id=(String)make.body().get("jobId");
        assertThat(api.send("POST",ROOT,Map.of("fileId",source,"requestKey",UUID.randomUUID().toString()),player.session()).status()).isEqualTo(429);
        db.update("UPDATE vehicle_input_corrections SET version='future-v9' WHERE id=?",UUID.fromString(id));
        assertThat(claim(VehicleInputCorrection.VERSION).body()).doesNotContainKey("jobId");
        db.update("UPDATE vehicle_input_corrections SET version=? WHERE id=?",VehicleInputCorrection.VERSION,UUID.fromString(id));
        var task=claim(VehicleInputCorrection.VERSION);
        assertThat(api.send("DELETE",ROOT+"/"+id,null,player.session()).status()).isEqualTo(200);
        assertThat(api.sendWithHeaders("POST","/api/internal/v1/vehicle-input/"+id+"/complete",Map.of("leaseToken",task.body().get("leaseToken"),"failed",true),WORKER).status()).isEqualTo(409);
        var next=api.send("POST",ROOT,Map.of("fileId",source,"requestKey",UUID.randomUUID().toString()),player.session());
        UUID nextId=UUID.fromString((String)next.body().get("jobId"));
        db.update("UPDATE vehicle_input_corrections SET deadline=now()-interval '1 second' WHERE id=?",nextId);
        assertThat(api.send("GET",ROOT+"/"+nextId,null,player.session()).body()).containsEntry("status","TIMEOUT");
        assertThat(db.queryForObject("SELECT purged_at IS NULL FROM uploaded_files WHERE id=?",Boolean.class,UUID.fromString(source))).isTrue();
        when(access.allows(any())).thenReturn(false);
        assertThat(api.send("GET","/api/v1/vehicle-input/correction/options",null,player.session()).body()).containsEntry("enabled",false).containsEntry("available",false);
        assertThat(api.send("POST",ROOT,Map.of("fileId",source,"requestKey",UUID.randomUUID().toString()),player.session()).status()).isEqualTo(503);
    }
}
