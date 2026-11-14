package com.ssafy.seoulisland.generation.worker;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import com.ssafy.seoulisland.support.*;
import com.ssafy.seoulisland.support.ApiClient.Res;

/** Actual HTTP/DB protocol, using synthetic uploaded PNGs and no model invocation. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={
    "app.vehicle-ai-v2.enabled=true","app.vehicle-ai-v2.public-enabled=true"})
@ActiveProfiles("test")
@ContextConfiguration(initializers={PostgresInitializer.class,S3MockInitializer.class})
class VehicleWorkerReadinessApiTest {
    @Value("${local.server.port}") int port;
    @Autowired JdbcTemplate db;
    ApiClient api;
    static final Map<String,String> AUTH=Map.of("X-Worker-Id","test-worker","X-Worker-Secret","test-worker-secret");
    static final String BASE="/internal/v1/generation-jobs";
    @BeforeEach void setup() {
        api=new ApiClient(port);
        db.update("UPDATE generation_jobs SET status='CANCELLED',finished_at=now(),leased_by=NULL,lease_token_hash=NULL,lease_expires_at=NULL WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')");
        db.update("DELETE FROM vehicle_worker_capabilities");
    }
    Map<String,Object> capability(List<String> modes) {
        return Map.of("protocolVersion",3,"workerVersion","fixture-v3","provider","hunyuan","readyModes",modes);
    }
    Res worker(String path,Object body) {return api.sendWithHeaders("POST",BASE+path,body,AUTH);}
    @SuppressWarnings("unchecked") String upload(String session) throws Exception {
        var image=new BufferedImage(64,64,BufferedImage.TYPE_INT_RGB);
        for(int x=0;x<64;x++)for(int y=0;y<64;y++)image.setRGB(x,y,(x*11011+y*1009)&0xFFFFFF);
        var output=new ByteArrayOutputStream();ImageIO.write(image,"png",output);byte[] bytes=output.toByteArray();
        var signed=api.send("POST","/api/v1/uploads/presign",Map.of("mimeType","image/png","sizeBytes",bytes.length,"checksum",ApiClient.sha256(bytes)),session);
        assertThat(signed.status()).isEqualTo(200);
        api.uploadTo((String)signed.body().get("uploadUrl"),(String)signed.body().get("method"),(Map<String,String>)signed.body().get("requiredHeaders"),bytes);
        String file=(String)signed.body().get("fileId");
        assertThat(api.send("POST","/api/v1/uploads/"+file+"/finalize",null,session).status()).isEqualTo(200);return file;
    }
    Res submit(String session,String file,String mode) {
        return api.send("POST","/api/v1/generation-jobs",Map.of("mode",mode,"inputs",List.of(Map.of("fileId",file,"viewRole","FRONT"))),session);
    }
    @Test void readiness_is_authenticated_bounded_closed_and_requires_real_provider() {
        assertThat(api.send("POST",BASE+"/readiness",capability(List.of("GAME_DESIGN")),null).status()).isEqualTo(401);
        for(var field:Map.<String,Object>of("provider","fake","protocolVersion",2,"readyModes",List.of("GAME_DESIGN","GAME_DESIGN"),"workerVersion","bad/version","extra",true).entrySet()) {
            var body=new LinkedHashMap<>(capability(List.of("GAME_DESIGN")));body.put(field.getKey(),field.getValue());
            assertThat(worker("/readiness",body).status()).as(field.getKey()).isEqualTo(400);
        }
        assertThat(db.queryForObject("SELECT count(*) FROM vehicle_worker_capabilities",Integer.class)).isZero();
        assertThat(worker("/readiness",Map.of("padding","x".repeat(2049))).status()).isEqualTo(400);
        assertThat(worker("/readiness",capability(List.of())).status()).isEqualTo(204);
        assertThat(db.queryForObject("SELECT ready_modes::text FROM vehicle_worker_capabilities",String.class)).isEqualTo("[]");
    }
    @Test void per_mode_readiness_is_not_inferred_from_other_modes_and_old_claim_cannot_take_v2() throws Exception {
        String session=api.newSession(),file=upload(session);
        assertThat(worker("/readiness",capability(List.of("GAME_DESIGN"))).status()).isEqualTo(204);
        for(String mode:List.of("REALISTIC_PHOTO","LEGACY")) {
            Res denied=submit(session,file,mode);assertThat(denied.status()).isEqualTo(503);assertThat(denied.code()).isEqualTo("GENERATION_WORKER_UNAVAILABLE");
        }
        Res accepted=submit(session,file,"GAME_DESIGN");assertThat(accepted.status()).isEqualTo(202);
        String job=(String)accepted.body().get("jobId");
        assertThat(worker("/claim",Map.of()).status()).isEqualTo(204);
        assertThat(db.queryForObject("SELECT attempt_count FROM generation_jobs WHERE id=?::uuid",Integer.class,job)).isZero();
        assertThat(submit(api.newSession(),file,"GAME_DESIGN").status()).isEqualTo(404); // no file-existence disclosure to another owner
        Res claimed=worker("/claim",capability(List.of("GAME_DESIGN")));
        assertThat(claimed.status()).isEqualTo(200);assertThat(claimed.body().get("jobId")).isEqualTo(job);
    }
    @Test void stale_or_withdrawn_initialization_never_admits_a_job() throws Exception {
        String session=api.newSession(),file=upload(session);
        assertThat(worker("/readiness",capability(List.of("GAME_DESIGN"))).status()).isEqualTo(204);
        db.update("UPDATE vehicle_worker_capabilities SET last_seen_at=now()-interval '31 seconds'");
        assertThat(submit(session,file,"GAME_DESIGN").status()).isEqualTo(503);
        assertThat(worker("/readiness",capability(List.of())).status()).isEqualTo(204);
        assertThat(submit(session,file,"GAME_DESIGN").status()).isEqualTo(503);
        String owner=(String)api.send("GET","/api/v1/me",null,session).child("player").get("id");
        assertThat(db.queryForObject("SELECT count(*) FROM generation_jobs WHERE requester_player_id=?::uuid",Integer.class,owner)).isZero();
    }

    @Test void rejected_lease_cannot_refresh_readiness_but_valid_active_lease_can() throws Exception {
        String session=api.newSession(),file=upload(session);
        assertThat(worker("/readiness",capability(List.of("GAME_DESIGN"))).status()).isEqualTo(204);
        Res created=submit(session,file,"GAME_DESIGN");assertThat(created.status()).isEqualTo(202);
        Res claimed=worker("/claim",capability(List.of("GAME_DESIGN")));assertThat(claimed.status()).isEqualTo(200);
        String job=(String)claimed.body().get("jobId");
        db.update("UPDATE vehicle_worker_capabilities SET last_seen_at=now()-interval '31 seconds'");
        var old=db.queryForObject("SELECT last_seen_at FROM vehicle_worker_capabilities",java.time.OffsetDateTime.class);
        var headers=new HashMap<>(AUTH);headers.put("X-Lease-Token","wrong-token");
        var heartbeat=Map.of("status","PREPROCESSING","progressPercent",1);
        assertThat(api.sendWithHeaders("POST",BASE+"/"+job+"/heartbeat",heartbeat,headers).status()).isEqualTo(409);
        assertThat(db.queryForObject("SELECT last_seen_at FROM vehicle_worker_capabilities",java.time.OffsetDateTime.class)).isEqualTo(old);
        headers.put("X-Lease-Token",(String)claimed.body().get("leaseToken"));
        assertThat(api.sendWithHeaders("POST",BASE+"/"+job+"/heartbeat",heartbeat,headers).status()).isEqualTo(200);
        assertThat(db.queryForObject("SELECT last_seen_at FROM vehicle_worker_capabilities",java.time.OffsetDateTime.class)).isAfter(old);
    }
}
