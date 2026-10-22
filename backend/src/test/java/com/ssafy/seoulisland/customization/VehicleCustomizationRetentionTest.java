package com.ssafy.seoulisland.customization;

import static com.ssafy.seoulisland.support.CustomizationFixtures.data;
import static com.ssafy.seoulisland.support.CustomizationFixtures.key;
import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.generation.ops.RetentionCleanup;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.CustomizationFixtures;
import com.ssafy.seoulisland.support.CustomizationFixtures.Player;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 꾸미기 파일 수명 (docs/api/vehicle-customization-api.md §8).
 *
 * <p>참조 중인 decal derivative 는 만료 표시가 잘못 남아 있어도 지우지 않는다. 마지막 참조가 사라지면 7일 뒤 지운다.
 * 낡은 cache 는 바로 정리한다. 원본 사진이 지워져도 분석 결과와 preset 은 남는다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class VehicleCustomizationRetentionTest {

    private static final String MASK_HASH = "577193f56a9303ca0c4d22961a6975e272906f1be6b9b6d6bbd4d859f83b7053";

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private RetentionCleanup cleanup;

    @Autowired
    private ObjectStorage storage;

    private CustomizationFixtures fx;

    private CustomizationFixtures fx() {
        if (fx == null) {
            fx = new CustomizationFixtures(new ApiClient(port), jdbc);
        }
        return fx;
    }

    @Test
    @DisplayName("참조 중인 decal 은 지우지 않고, 마지막 참조가 사라지면 7일 뒤 지운다")
    void decal_수명() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String derivative = (String) fx().decal(me, CustomizationFixtures.png(24, 24, true), "image/png").body().get("fileId");
        Map<String, Object> withDecal = data(vehicle);
        @SuppressWarnings("unchecked")
        List<Object> decals = (List<Object>) withDecal.get("decals");
        decals.add(CustomizationFixtures.uploadDecal(derivative));
        String preset = (String) create(me, vehicle, withDecal).body().get("customizationId");

        // 만료 표시가 잘못 남아 있어도 참조 중이면 지우지 않는다
        jdbc.update("UPDATE uploaded_files SET expires_at = now() - interval '1 day' WHERE id = ?::uuid", derivative);
        purgeAll(Instant.now().plus(Duration.ofDays(30)));
        assertThat(purged(derivative)).isFalse();
        assertThat(expiresAt(derivative)).as("참조 중이라 다시 영구").isNull();
        assertThat(storage.head(storageKey(derivative))).isPresent();

        // 다른 preset 이 같은 decal 을 쓰면 하나를 지워도 남는다
        Res clone = fx().call(me, "POST", "/api/v1/customizations/" + preset + "/clone", null, key());
        String cloneId = (String) clone.body().get("customizationId");
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + preset + "?version=1", null, null).status())
                .isEqualTo(204);
        assertThat(expiresAt(derivative)).isNull();

        // PATCH 로 마지막 참조를 빼면 보존 기간이 시작된다
        assertThat(fx().call(me, "PATCH", "/api/v1/customizations/" + cloneId, Map.of("version", 1, "data", data(vehicle)),
                null).status()).isEqualTo(200);
        Instant expires = expiresAt(derivative);
        assertThat(expires).isNotNull().isAfter(Instant.now().plus(Duration.ofDays(6)));
        purgeAll(Instant.now().plus(Duration.ofDays(1)));
        assertThat(purged(derivative)).isFalse();
        purgeAll(Instant.now().plus(Duration.ofDays(8)));
        assertThat(purged(derivative)).isTrue();
        assertThat(storage.head(storageKey(derivative))).isEmpty();

        // 지워진 derivative 는 더 이상 참조할 수 없다
        assertThat(create(me, vehicle, withDecal).code()).isEqualTo("FILE_NOT_OWNED");
    }

    @Test
    @DisplayName("preset version 이 바뀐 cache 와 지운 preset 의 cache 는 바로 정리한다")
    void cache_수명() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String preset = (String) create(me, vehicle, data(vehicle)).body().get("customizationId");
        String upload = fx().upload(me, CustomizationFixtures.shared("templates/seoul-car/v1/body-mask.png"), "image/png");
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + preset + "/artifacts/right",
                Map.of("version", 1, "fileId", upload, "rawRgbaSha256", MASK_HASH), null).status()).isEqualTo(200);
        String cache = jdbc.queryForObject("SELECT file_id::text FROM vehicle_customization_artifacts"
                + " WHERE customization_id = ?::uuid", String.class, preset);
        assertThat(expiresAt(cache)).isNull();

        purgeAll(Instant.now().plus(Duration.ofSeconds(1)));
        assertThat(purged(cache)).as("현재 version 의 cache 는 남는다").isFalse();

        fx().call(me, "PATCH", "/api/v1/customizations/" + preset, Map.of("version", 1, "name", "v2"), null);
        purgeAll(Instant.now());
        purgeAll(Instant.now().plus(Duration.ofSeconds(1)));
        assertThat(purged(cache)).isTrue();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM vehicle_customization_artifacts WHERE customization_id = ?::uuid",
                Integer.class, preset)).isZero();

        // 지운 preset 의 cache
        assertThat(fx().call(me, "PUT", "/api/v1/customizations/" + preset + "/artifacts/left",
                Map.of("version", 2, "fileId", upload, "rawRgbaSha256", MASK_HASH), null).status()).isEqualTo(200);
        String second = jdbc.queryForObject("SELECT file_id::text FROM vehicle_customization_artifacts"
                + " WHERE customization_id = ?::uuid", String.class, preset);
        assertThat(fx().call(me, "DELETE", "/api/v1/customizations/" + preset + "?version=2", null, null).status())
                .isEqualTo(204);
        purgeAll(Instant.now().plus(Duration.ofSeconds(1)));
        assertThat(purged(second)).isTrue();
    }

    @Test
    @DisplayName("분석 원본 사진이 지워져도 분석 결과 후보는 남는다")
    void 분석_결과는_남는다() {
        Player me = fx().newPlayer();
        String vehicle = fx().baseVehicle(me);
        String photo = fx().upload(me, CustomizationFixtures.shared("fixtures/photos/red-car.png"), "image/png");
        fx().drainImageJobs();
        String jobId = (String) fx().call(me, "POST", "/api/v1/vehicle-images/analyze", Map.of("fileId", photo,
                "vehicleAssetId", vehicle, "templateCode", "seoul-car", "templateVersion", 1, "rightsConfirmed", true), key())
                .body().get("jobId");
        String token = (String) fx().worker("/claim", Map.of(), null).body().get("leaseToken");
        for (String status : List.of("REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING")) {
            fx().worker("/" + jobId + "/heartbeat", Map.of("attempt", 1, "status", status), token);
        }
        Map<String, Object> customization = data(vehicle);
        customization.put("source", "image");
        Map<String, Object> candidate = new LinkedHashMap<>();
        candidate.put("candidateId", "dominant");
        candidate.put("label", "대표색");
        candidate.put("customization", customization);
        assertThat(fx().worker("/" + jobId + "/complete", Map.of("attempt", 1, "candidates", List.of(candidate)), token)
                .status()).isEqualTo(200);

        purgeAll(Instant.now().plus(Duration.ofDays(8)));
        assertThat(purged(photo)).isTrue();
        Res job = fx().get(me, "/api/v1/vehicle-images/jobs/" + jobId);
        assertThat(job.body().get("status")).isEqualTo("COMPLETED");
        assertThat(job.list("candidates")).hasSize(1);
    }

    // --- 도움 -----------------------------------------------------------------

    private Res create(Player me, String vehicle, Map<String, Object> data) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("vehicleAssetId", vehicle);
        body.put("data", data);
        return fx().call(me, "POST", "/api/v1/customizations", body, key());
    }

    /** 한 번에 BATCH 개씩 지우므로 앞선 테스트가 남긴 만료 파일이 많아도 끝까지 돌린다. */
    private void purgeAll(Instant now) {
        for (int i = 0; i < 100 && cleanup.purge(now) > 0; i++) {
            // 다음 묶음
        }
    }

    private boolean purged(String fileId) {
        return jdbc.queryForObject("SELECT purged_at IS NOT NULL FROM uploaded_files WHERE id = ?::uuid", Boolean.class,
                fileId);
    }

    private Instant expiresAt(String fileId) {
        java.sql.Timestamp ts = jdbc.queryForObject("SELECT expires_at FROM uploaded_files WHERE id = ?::uuid",
                java.sql.Timestamp.class, fileId);
        return ts == null ? null : ts.toInstant();
    }

    private String storageKey(String fileId) {
        return jdbc.queryForObject("SELECT storage_key FROM uploaded_files WHERE id = ?::uuid", String.class, fileId);
    }
}
