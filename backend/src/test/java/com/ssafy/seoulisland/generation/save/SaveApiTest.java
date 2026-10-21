package com.ssafy.seoulisland.generation.save;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.generation.validation.GlbFixtures;
import com.ssafy.seoulisland.support.ApiClient;
import com.ssafy.seoulisland.support.ApiClient.Res;
import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;

/**
 * 저장(결제)·내 자산·활성 차량.
 *
 * <p>MVP 3 에서 코인이 빠지는 유일한 지점이라, 여기서 지켜야 할 것은 하나다 —
 * <b>어떤 경로로도 두 번 차감되지 않는다.</b> 재시도, 같은 키 동시 요청, 다른 키로 같은
 * 결과 재구매를 모두 확인한다.
 *
 * <p>지금 정본 가격은 0 벨(V9)이다. 그래도 가격을 다시 올릴 수 있으니 기본은 유료 경로를
 * 지키고(@BeforeEach 에서 {@link #PRICE} 로 올림), 무료 경로는 따로 확인한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class SaveApiTest {

    private static final String WORKER_ID = "test-worker";
    private static final String WORKER_SECRET = "test-worker-secret";
    private static final long PRICE = 500L;

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private jakarta.persistence.EntityManagerFactory entityManagerFactory;

    private ApiClient api;

    private ApiClient api() {
        if (api == null) {
            api = new ApiClient(port);
        }
        return api;
    }

    @BeforeEach
    void 유료_가격으로() {
        setPrice(PRICE);
    }

    @AfterEach
    void 정본_가격_되돌리기() {
        setPrice(0);
    }

    // --- 무료 저장 ----------------------------------------------------------

    @Test
    @DisplayName("벨이 0 이어도 무료로 저장하고 내 차로 고를 수 있다")
    void 무료_저장() {
        setPrice(0);
        Player buyer = newBuyer(0);
        String jobId = finishedJob(buyer, true);

        Res saved = save(buyer, jobId, newKey());

        assertThat(saved.status()).isEqualTo(201);
        assertThat(((Number) saved.body().get("chargedCoins")).longValue()).isZero();
        assertThat(((Number) saved.body().get("coinBalance")).longValue()).isZero();
        assertThat(coinBalance(buyer)).isZero();
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", buyer.id()))
                .as("0 벨 거래는 원장에 남기지 않는다").isZero();

        String assetId = (String) saved.body().get("assetId");
        assertThat(selectVehicle(buyer, worldId(), assetId).status()).isEqualTo(200);
    }

    @Test
    @DisplayName("무료여도 같은 결과를 두 번 저장할 수는 없다")
    void 무료_중복_저장() {
        setPrice(0);
        Player buyer = newBuyer(0);
        String jobId = finishedJob(buyer, true);
        save(buyer, jobId, newKey());

        Res again = save(buyer, jobId, newKey());

        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ALREADY_PURCHASED");
    }

    // --- 유료 저장 ----------------------------------------------------------

    @Test
    @DisplayName("검사를 통과한 결과를 저장하면 코인이 한 번 빠지고 차가 생긴다")
    void 정상_저장() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);

        Res saved = save(buyer, jobId, newKey());

        assertThat(saved.status()).isEqualTo(201);
        assertThat(((Number) saved.body().get("chargedCoins")).longValue()).isEqualTo(PRICE);
        assertThat(((Number) saved.body().get("coinBalance")).longValue()).isEqualTo(500);
        assertThat(saved.child("vehicleTemplate").get("code")).isEqualTo("seoul-car");
        assertThat(coinBalance(buyer)).isEqualTo(500);

        String assetId = (String) saved.body().get("assetId");
        assertThat(count("SELECT count(*) FROM owned_assets WHERE id=?::uuid AND lifecycle_status='ACTIVE'", assetId)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM generated_assets WHERE owned_asset_id=?::uuid", assetId)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM vehicle_instances WHERE owned_asset_id=?::uuid", assetId)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM asset_files WHERE asset_id=?::uuid", assetId)).isEqualTo(2);
        assertThat(count("SELECT count(*) FROM asset_transfers WHERE asset_id=?::uuid AND transfer_type='CREATE'", assetId)).isEqualTo(1);
    }

    @Test
    @DisplayName("코인 원장에 한 줄만 남고 잔액과 맞아떨어진다")
    void 원장이_남는다() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);

        save(buyer, jobId, newKey());

        Map<String, Object> ledger = jdbc.queryForMap(
                "SELECT amount, balance_after, reason_type, leg_type FROM coin_transactions WHERE player_id=?::uuid",
                buyer.id());
        assertThat(((Number) ledger.get("amount")).longValue()).isEqualTo(-PRICE);
        assertThat(((Number) ledger.get("balance_after")).longValue()).isEqualTo(500);
        assertThat(ledger.get("reason_type")).isEqualTo("VEHICLE_SAVE");
    }

    @Test
    @DisplayName("저장한 파일은 만료 대상에서 빠진다")
    void 구매한_파일은_영구보관() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);

        Res saved = save(buyer, jobId, newKey());

        Integer stillExpiring = jdbc.queryForObject("""
                SELECT count(*) FROM uploaded_files f
                  JOIN asset_files af ON af.uploaded_file_id = f.id
                 WHERE af.asset_id = ?::uuid AND f.expires_at IS NOT NULL
                """, Integer.class, saved.body().get("assetId"));

        assertThat(stillExpiring).as("구매한 GLB·썸네일은 7일 정리 대상이 아니다").isZero();
    }

    // --- 멱등성 -------------------------------------------------------------

    @Test
    @DisplayName("Idempotency-Key 없이는 저장할 수 없다")
    void 키_없으면_400() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);

        Res saved = api().send("POST", "/api/v1/generation-jobs/" + jobId + "/save", null, buyer.session());

        assertThat(saved.status()).isEqualTo(400);
        assertThat(saved.code()).isEqualTo("INVALID_REQUEST");
        assertThat(coinBalance(buyer)).isEqualTo(1000);
    }

    @Test
    @DisplayName("같은 키로 다시 보내면 저장된 응답을 그대로 돌려주고 또 차감하지 않는다")
    void 같은_키_재요청() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);
        String key = newKey();

        Res first = save(buyer, jobId, key);
        Res again = save(buyer, jobId, key);

        assertThat(first.status()).isEqualTo(201);
        assertThat(again.status()).isEqualTo(201);
        assertThat(again.body()).isEqualTo(first.body());
        assertThat(coinBalance(buyer)).isEqualTo(500);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", buyer.id())).isEqualTo(1);
    }

    @Test
    @DisplayName("같은 키를 다른 요청에 쓰면 거부한다")
    void 같은_키_다른_요청() {
        Player buyer = newBuyer(2000);
        String first = finishedJob(buyer, true);
        String second = finishedJob(buyer, true);
        String key = newKey();
        save(buyer, first, key);

        Res reused = save(buyer, second, key);

        assertThat(reused.status()).isEqualTo(409);
        assertThat(reused.code()).isEqualTo("IDEMPOTENCY_KEY_REUSED");
        assertThat(coinBalance(buyer)).isEqualTo(1500);
    }

    @Test
    @DisplayName("키를 바꿔도 같은 결과를 두 번 살 수 없다")
    void 같은_작업_중복_구매() {
        Player buyer = newBuyer(2000);
        String jobId = finishedJob(buyer, true);
        save(buyer, jobId, newKey());

        Res again = save(buyer, jobId, newKey());

        assertThat(again.status()).isEqualTo(409);
        assertThat(again.code()).isEqualTo("ALREADY_PURCHASED");
        assertThat(coinBalance(buyer)).isEqualTo(1500);
    }

    @Test
    @DisplayName("같은 키로 동시에 보내도 한 번만 차감된다")
    void 같은_키_동시_요청() throws Exception {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);
        String key = newKey();

        List<Integer> statuses = race(() -> save(buyer, jobId, key).status(), 4);

        assertThat(statuses).contains(201);
        assertThat(coinBalance(buyer)).as("동시 요청이어도 차감은 한 번").isEqualTo(500);
        assertThat(count("SELECT count(*) FROM coin_transactions WHERE player_id=?::uuid", buyer.id())).isEqualTo(1);
    }

    @Test
    @DisplayName("다른 키로 동시에 보내도 한 번만 차감된다")
    void 다른_키_동시_요청() throws Exception {
        Player buyer = newBuyer(2000);
        String jobId = finishedJob(buyer, true);

        List<Integer> statuses = race(() -> save(buyer, jobId, newKey()).status(), 4);

        assertThat(statuses.stream().filter(status -> status == 201).count())
                .as("성공은 한 번뿐이다").isEqualTo(1);
        assertThat(coinBalance(buyer)).isEqualTo(1500);
        assertThat(count("SELECT count(*) FROM generated_assets WHERE generation_job_id=?::uuid", jobId)).isEqualTo(1);
    }

    @Test
    @DisplayName("마지막 차 한 칸을 서로 다른 결과로 동시에 저장하면 하나만 성공한다")
    void 마지막_슬롯_동시_저장() throws Exception {
        Player buyer = newBuyer(2000);
        String first = finishedJob(buyer, true), second = finishedJob(buyer, true);
        java.util.concurrent.atomic.AtomicInteger turn = new java.util.concurrent.atomic.AtomicInteger();

        List<Res> results = race(() -> save(buyer, turn.getAndIncrement() == 0 ? first : second, newKey()), 2);

        assertThat(results.stream().map(Res::status).toList()).containsExactlyInAnyOrder(201, 409);
        assertThat(results.stream().filter(r -> r.status() == 409).findFirst().orElseThrow().code()).isEqualTo("VEHICLE_CAPACITY_EXCEEDED");
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=?::uuid AND asset_type='VEHICLE'", buyer.id())).isEqualTo(1);
        assertThat(coinBalance(buyer)).as("거절된 저장은 차감 없음").isEqualTo(1500);
    }

    @Test
    @DisplayName("이미 한도를 넘게 가진 차는 그대로 두고 새 저장만 막는다")
    void 초과_보유_유지() {
        Player buyer = newBuyer(1000);
        String garage = com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id()).toString();
        save(buyer, finishedJob(buyer, true), newKey());
        save(buyer, finishedJob(buyer, true), newKey());
        // 차고를 잃어(압류 등) 한도 1, 보유 2
        jdbc.update("UPDATE property_instances SET released_at=now() WHERE owned_asset_id=?::uuid", garage);
        jdbc.update("UPDATE owned_assets SET lifecycle_status='BURNED' WHERE id=?::uuid", garage);

        Res denied = save(buyer, finishedJob(buyer, true), newKey());

        assertThat(denied.status()).isEqualTo(409);
        assertThat(denied.code()).isEqualTo("VEHICLE_CAPACITY_EXCEEDED");
        assertThat(count("SELECT count(*) FROM owned_assets WHERE owner_player_id=?::uuid AND asset_type='VEHICLE' AND lifecycle_status='ACTIVE'", buyer.id()))
                .as("기존 차는 지우거나 멈추지 않는다").isEqualTo(2);
        assertThat(api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, buyer.session()).list("items")).hasSize(2);
    }

    // --- 거부 경로 ----------------------------------------------------------

    @Test
    @DisplayName("코인이 모자라면 저장할 수 없다")
    void 코인_부족() {
        Player buyer = newBuyer(100);
        String jobId = finishedJob(buyer, true);

        Res saved = save(buyer, jobId, newKey());

        assertThat(saved.status()).isEqualTo(422);
        assertThat(saved.code()).isEqualTo("INSUFFICIENT_COIN");
        assertThat(coinBalance(buyer)).isEqualTo(100);
        assertThat(count("SELECT count(*) FROM generated_assets WHERE generation_job_id=?::uuid", jobId)).isZero();
    }

    @Test
    @DisplayName("검사에 걸린 결과는 저장할 수 없다")
    void 검사_실패한_결과() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, false);

        Res saved = save(buyer, jobId, newKey());

        assertThat(saved.status()).isEqualTo(422);
        assertThat(saved.code()).isEqualTo("ARTIFACT_NOT_READY");
        assertThat(coinBalance(buyer)).isEqualTo(1000);
    }

    @Test
    @DisplayName("아직 끝나지 않은 작업은 저장할 수 없다")
    void 진행중_작업() {
        Player buyer = newBuyer(1000);
        drainQueue();
        String jobId = queueJob(buyer);

        Res saved = save(buyer, jobId, newKey());

        assertThat(saved.status()).isEqualTo(422);
        assertThat(saved.code()).isEqualTo("ARTIFACT_NOT_READY");
    }

    @Test
    @DisplayName("남의 작업은 저장할 수 없다")
    void 타인_작업_저장() {
        Player owner = newBuyer(1000);
        Player stranger = newBuyer(1000);
        String jobId = finishedJob(owner, true);

        Res saved = save(stranger, jobId, newKey());

        assertThat(saved.status()).isEqualTo(404);
        assertThat(coinBalance(stranger)).isEqualTo(1000);
    }

    // --- 내 자산 ------------------------------------------------------------

    @Test
    @DisplayName("내 차 목록에 저장한 차가 나온다")
    void 내_차_목록() {
        Player buyer = newBuyer(1000);
        String jobId = finishedJob(buyer, true);
        Res saved = save(buyer, jobId, newKey());

        Res assets = api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, buyer.session());

        assertThat(assets.status()).isEqualTo(200);
        Map<String, Object> item = (Map<String, Object>) assets.list("items").get(0);
        assertThat(item.get("assetId")).isEqualTo(saved.body().get("assetId"));
        assertThat(item.get("lifecycleStatus")).isEqualTo("ACTIVE");
        assertThat((String) item.get("glbUrl")).isNotBlank();
        assertThat((String) item.get("thumbnailUrl")).isNotBlank();
        assertThat(((Map<String, Object>) item.get("vehicleTemplate")).get("code")).isEqualTo("seoul-car");
        assertThat(assets.body().toString()).doesNotContain("storageKey");
    }

    @Test
    @DisplayName("남의 차는 내 목록에 나오지 않는다")
    void 남의_차는_안_보인다() {
        Player owner = newBuyer(1000);
        Player other = newBuyer(1000);
        save(owner, finishedJob(owner, true), newKey());

        Res assets = api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, other.session());

        assertThat(assets.list("items")).isEmpty();
    }

    @Test
    @SuppressWarnings("unchecked")
    @DisplayName("내 차 목록은 커서로 끊어 주고, 페이지가 겹치거나 빠지지 않는다")
    void 내_차_목록_페이지() {
        Player buyer = newBuyer(5000);
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id()); // 차 여러 대: 차고 슬롯
        List<String> saved = new java.util.ArrayList<>();
        for (int i = 0; i < 3; i++) {
            saved.add((String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId"));
        }

        Res first = api().send("GET", "/api/v1/me/assets?type=VEHICLE&size=2", null, buyer.session());
        String cursor = (String) first.body().get("nextCursor");
        Res second = api().send("GET", "/api/v1/me/assets?type=VEHICLE&size=2&cursor=" + cursor, null, buyer.session());

        assertThat(first.list("items")).hasSize(2);
        assertThat(cursor).isNotBlank();
        assertThat(second.list("items")).hasSize(1);
        assertThat(second.body().get("nextCursor")).as("마지막 페이지").isNull();
        List<Object> ids = new java.util.ArrayList<>();
        first.list("items").forEach(item -> ids.add(((Map<String, Object>) item).get("assetId")));
        second.list("items").forEach(item -> ids.add(((Map<String, Object>) item).get("assetId")));
        assertThat(ids).as("최신순, 겹침·빠짐 없음").containsExactlyElementsOf(saved.reversed());
    }

    @Test
    @DisplayName("잘못된 목록 커서는 400 이다")
    void 잘못된_커서는_400() {
        Player buyer = newBuyer(0);

        Res res = api().send("GET", "/api/v1/me/assets?type=VEHICLE&cursor=not-a-cursor", null, buyer.session());

        assertThat(res.status()).isEqualTo(400);
        assertThat(res.code()).isEqualTo("INVALID_REQUEST");
    }

    @Test
    @DisplayName("내 차 목록 쿼리 수는 차가 늘어도 그대로다 (N+1 없음)")
    void 내_차_목록_쿼리_수는_일정하다() {
        Player one = newBuyer(1000);
        save(one, finishedJob(one, true), newKey());
        Player three = newBuyer(5000);
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, three.id());
        for (int i = 0; i < 3; i++) {
            save(three, finishedJob(three, true), newKey());
        }

        long withOne = statementsFor(() -> api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, one.session()));
        long withThree = statementsFor(() -> api().send("GET", "/api/v1/me/assets?type=VEHICLE", null, three.session()));

        assertThat(withThree).as("차 1대: %d개, 3대: %d개", withOne, withThree).isEqualTo(withOne);
    }

    // --- 활성 차량 ----------------------------------------------------------

    @Test
    @DisplayName("같은 월드에 차를 동시에 여러 번 골라도 오류 없이 한 줄만 남는다")
    void 활성_차량_동시_선택() throws Exception {
        Player buyer = newBuyer(2000);
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id()); // 차 여러 대: 차고 슬롯
        String firstAsset = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");
        String secondAsset = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");
        String worldId = worldId();
        java.util.concurrent.atomic.AtomicInteger turn = new java.util.concurrent.atomic.AtomicInteger();

        List<Integer> statuses = race(() -> selectVehicle(buyer, worldId,
                turn.getAndIncrement() % 2 == 0 ? firstAsset : secondAsset).status(), 6);

        assertThat(statuses).as("처음 고르는 순간 둘이 겹쳐도 500 이 나면 안 된다").containsOnly(200);
        assertThat(count("SELECT count(*) FROM player_vehicle_selections WHERE player_id=?::uuid", buyer.id()))
                .isEqualTo(1);
    }

    @Test
    @DisplayName("월드에 쓸 차를 고르고 바꿀 수 있다")
    void 활성_차량_선택과_변경() {
        Player buyer = newBuyer(2000);
        com.ssafy.seoulisland.support.PropertyFixtures.garage(jdbc, buyer.id()); // 차 여러 대: 차고 슬롯
        String firstAsset = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");
        String secondAsset = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");
        String worldId = worldId();

        Res first = selectVehicle(buyer, worldId, firstAsset);
        Res second = selectVehicle(buyer, worldId, secondAsset);

        assertThat(first.status()).isEqualTo(200);
        assertThat(second.status()).isEqualTo(200);
        assertThat(second.body().get("vehicleAssetId")).isEqualTo(secondAsset);
        assertThat(count("SELECT count(*) FROM player_vehicle_selections WHERE player_id=?::uuid", buyer.id()))
                .as("월드당 한 대만 남는다").isEqualTo(1);
    }

    @Test
    @DisplayName("남의 차는 고를 수 없다")
    void 남의_차_선택은_404() {
        Player owner = newBuyer(1000);
        Player other = newBuyer(1000);
        String assetId = (String) save(owner, finishedJob(owner, true), newKey()).body().get("assetId");

        Res selected = selectVehicle(other, worldId(), assetId);

        assertThat(selected.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("없는 월드에는 차를 둘 수 없다")
    void 없는_월드는_404() {
        Player buyer = newBuyer(1000);
        String assetId = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");

        Res selected = selectVehicle(buyer, UUID.randomUUID().toString(), assetId);

        assertThat(selected.status()).isEqualTo(404);
    }

    @Test
    @DisplayName("고른 차를 다시 물으면 GLB 주소와 성능값까지 준다")
    void 활성_차량_조회() {
        Player buyer = newBuyer(1000);
        String assetId = (String) save(buyer, finishedJob(buyer, true), newKey()).body().get("assetId");
        String worldId = worldId();
        selectVehicle(buyer, worldId, assetId);

        Res current = api().send("GET", "/api/v1/me/worlds/" + worldId + "/active-vehicle", null, buyer.session());

        assertThat(current.status()).isEqualTo(200);
        assertThat(current.body().get("vehicleAssetId")).isEqualTo(assetId);
        // 모양만 와서는 탈 수 없다. 성능과 붙임새가 같이 와야 차를 세울 수 있다.
        assertThat((String) current.body().get("glbUrl")).isNotBlank();
        Map<String, Object> template = current.child("vehicleTemplate");
        assertThat(template.get("code")).isEqualTo("seoul-car");
        assertThat((Map<String, Object>) template.get("physics")).containsKeys("maxSpeed", "steer");
        assertThat((Map<String, Object>) template.get("attachment")).containsKeys("seat", "wheels", "wheelRadius");
    }

    @Test
    @DisplayName("아직 차를 안 골랐으면 오류가 아니라 빈 응답이다")
    void 안_고른_상태는_200() {
        Player buyer = newBuyer(0);

        Res current = api().send("GET", "/api/v1/me/worlds/" + worldId() + "/active-vehicle", null, buyer.session());

        // 404 로 주면 게임이 "오류"로 받아들인다. 안 고른 것은 정상 상태다.
        assertThat(current.status()).isEqualTo(200);
        assertThat(current.body().get("vehicleAssetId")).isNull();
        assertThat(current.body().get("glbUrl")).isNull();
    }

    @Test
    @DisplayName("월드 목록으로 월드 id 를 알아낼 수 있다")
    void 월드_목록() {
        Player buyer = newBuyer(0);

        Res worlds = api().send("GET", "/api/v1/worlds", null, buyer.session());

        assertThat(worlds.status()).isEqualTo(200);
        List<Object> items = worlds.list("items");
        assertThat(items).isNotEmpty();
        Map<String, Object> seoul = items.stream()
                .map(item -> (Map<String, Object>) item)
                .filter(item -> "seoul-island".equals(item.get("code")))
                .findFirst().orElseThrow();
        assertThat(seoul.get("id")).isEqualTo(worldId());
        assertThat((String) seoul.get("name")).isNotBlank();
    }

    @Test
    @DisplayName("로그인하지 않으면 저장할 수 없다")
    void 비로그인_저장은_401() {
        Res saved = api().sendWithHeaders("POST",
                "/api/v1/generation-jobs/" + UUID.randomUUID() + "/save", null,
                Map.of("Idempotency-Key", newKey()));

        assertThat(saved.status()).isEqualTo(401);
    }

    // --- 도우미 -------------------------------------------------------------

    private record Player(String session, String id) {
    }

    private static String newKey() {
        return UUID.randomUUID().toString();
    }

    private Res save(Player buyer, String jobId, String key) {
        return api().sendWithHeaders("POST", "/api/v1/generation-jobs/" + jobId + "/save", null,
                Map.of("Idempotency-Key", key, "Cookie", buyer.session()));
    }

    private Res selectVehicle(Player player, String worldId, String assetId) {
        return api().send("PUT", "/api/v1/me/worlds/" + worldId + "/active-vehicle",
                Map.of("vehicleAssetId", assetId), player.session());
    }

    private <T> List<T> race(Callable<T> call, int threads) throws Exception {
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            List<Future<T>> futures = pool.invokeAll(java.util.Collections.nCopies(threads, call));
            return futures.stream().map(future -> {
                try {
                    return future.get();
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }).toList();
        }
    }

    private Player newBuyer(long coins) {
        String session = api().newSession();
        Res me = api().send("GET", "/api/v1/me", null, session);
        String id = (String) me.child("player").get("id");
        // MVP 3 에는 코인을 넣는 사용자 API 가 없다. 퀘스트 보상은 MVP 2 범위라
        // 테스트는 잔액을 직접 세팅한다.
        jdbc.update("UPDATE players SET coin_balance = ? WHERE id = ?::uuid", coins, id);
        return new Player(session, id);
    }

    private void setPrice(long price) {
        jdbc.update("UPDATE item_definitions SET base_price = ? WHERE code = 'VEHICLE_TEMPLATE_SEOUL_CAR'", price);
    }

    /** 이 호출 동안 Hibernate 가 보낸 SQL 수. 세션 조회(Spring Session JDBC)는 Hibernate 밖이라 빠진다. */
    private long statementsFor(Runnable call) {
        org.hibernate.stat.Statistics stats = entityManagerFactory
                .unwrap(org.hibernate.SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true);
        stats.clear();
        call.run();
        long count = stats.getPrepareStatementCount();
        stats.setStatisticsEnabled(false);
        return count;
    }

    private long coinBalance(Player player) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id = ?::uuid",
                Long.class, player.id());
    }

    private int count(String sql, Object arg) {
        return jdbc.queryForObject(sql, Integer.class, arg);
    }

    private String worldId() {
        return jdbc.queryForObject("SELECT id::text FROM worlds WHERE code='seoul-island'", String.class);
    }

    /** 업로드 → 작업 → worker 완료까지 돌려 저장 가능한(또는 검사 실패한) 작업을 만든다. */
    @SuppressWarnings("unchecked")
    private String finishedJob(Player buyer, boolean shouldPass) {
        drainQueue();
        String jobId = queueJob(buyer);
        Res claimed = api().sendWithHeaders("POST", "/internal/v1/generation-jobs/claim",
                Map.of(), workerHeaders(null));
        Map<String, Object> model = (Map<String, Object>) claimed.child("upload").get("model");
        Map<String, Object> thumbnail = (Map<String, Object>) claimed.child("upload").get("thumbnail");

        byte[] glb = shouldPass ? GlbFixtures.car() : GlbFixtures.car(0.9, 4.3, 1.8, 1.45);
        api().uploadTo((String) model.get("url"), (String) model.get("method"),
                (Map<String, String>) model.get("requiredHeaders"), glb);
        api().uploadTo((String) thumbnail.get("url"), (String) thumbnail.get("method"),
                (Map<String, String>) thumbnail.get("requiredHeaders"), png());

        api().sendWithHeaders("POST", "/internal/v1/generation-jobs/" + jobId + "/complete", Map.of(
                "modelFileId", model.get("fileId"),
                "thumbnailFileId", thumbnail.get("fileId"),
                "polygonCount", 1000, "fileSizeBytes", glb.length,
                "widthM", "1.80", "heightM", "1.45", "lengthM", "4.30",
                "metadata", Map.of("seed", 1234)),
                workerHeaders((String) claimed.body().get("leaseToken")));
        return jobId;
    }

    private void drainQueue() {
        jdbc.update("""
                UPDATE generation_jobs
                   SET status='CANCELLED', finished_at=COALESCE(finished_at, now()),
                       leased_by=NULL, lease_token_hash=NULL, lease_expires_at=NULL
                 WHERE status NOT IN ('SUCCEEDED','FAILED','TIMEOUT','CANCELLED')
                """);
    }

    @SuppressWarnings("unchecked")
    private String queueJob(Player buyer) {
        byte[] png = png();
        Res presign = api().send("POST", "/api/v1/uploads/presign", Map.of(
                "mimeType", "image/png", "sizeBytes", png.length,
                "checksum", ApiClient.sha256(png)), buyer.session());
        api().uploadTo((String) presign.body().get("uploadUrl"), (String) presign.body().get("method"),
                (Map<String, String>) presign.body().get("requiredHeaders"), png);
        String fileId = (String) presign.body().get("fileId");
        api().send("POST", "/api/v1/uploads/" + fileId + "/finalize", null, buyer.session());

        Res created = api().send("POST", "/api/v1/generation-jobs",
                Map.of("inputs", List.of(Map.of("fileId", fileId, "viewRole", "FRONT"))), buyer.session());
        if (created.status() != 202) {
            throw new IllegalStateException("작업 생성 실패: " + created.body());
        }
        return (String) created.body().get("jobId");
    }

    private static Map<String, String> workerHeaders(String leaseToken) {
        Map<String, String> headers = new java.util.LinkedHashMap<>();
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
}
