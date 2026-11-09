package com.ssafy.seoulisland.boat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.fishing.FishingBoatService;
import com.ssafy.seoulisland.fishing.WaterMask;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

import tools.jackson.databind.JsonNode;

/**
 * 내가 그린 보트: 고르기 · 선착장에서 꺼내기 · 타기 · 내리기 · 회수 · 끊김 복구 · 중복 요청 · 보트 위 낚시 자리 검증.
 * 섬 위치는 Island 를 흉내 낸다 (서버는 클라이언트가 보낸 좌표를 믿지 않고 섬 위치만 본다).
 */
@Tag("postgres")
@SpringBootTest
@ActiveProfiles({"test", "local"})
@ContextConfiguration(initializers = PostgresInitializer.class)
@Transactional
class BoatServiceTest {
    @Autowired JdbcClient db;
    @Autowired BoatService boats;
    @Autowired DrawnVehicleService drawn;
    @Autowired FishingBoatService fishingBoats;
    @Autowired WaterMask water;
    @MockitoBean Island island;

    record Who(UUID account, UUID player) {}

    Who member() {
        UUID a = UUID.randomUUID(), p = UUID.randomUUID();
        db.sql("INSERT INTO accounts(id) VALUES(?)").param(a).update();
        db.sql("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,0)").params(p, a, "b" + a.toString().substring(0, 8)).update();
        return new Who(a, p);
    }

    UUID drawnVehicle(Who w, String type, String name) {
        UUID op = UUID.randomUUID(), id = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status) VALUES (?, ?, 'SEED', ?, ?, 'COMMITTED')")
                .params(op, w.player, "seed-" + op, "0".repeat(64)).update();
        db.sql("""
            INSERT INTO drawn_vehicles(id, owner_player_id, name, generator_version, mesh_json, look_json, model_code, business_operation_id, vehicle_type)
            VALUES (?, ?, ?, 2, '{}'::jsonb, '{"regions":{"0":"#3366ff"}}'::jsonb, ?, ?, ?)
            """).params(id, w.player, name, com.ssafy.seoulisland.vehiclemodel.VehicleModelService.STARTER, op, type).update();
        return id;
    }

    WaterMask.Pier pier(String id) { return water.pier(id).orElseThrow(); }

    void standAt(Who w, String place, double[] at, double speed) {
        when(island.fishingPose(w.account)).thenReturn(Optional.of(new Island.FishingPose(place, at[0], at[1], speed, null)));
    }

    String code(Runnable r) {
        try { r.run(); return null; } catch (ApiProblem e) { return e.code(); }
    }

    JsonNode body(BoatService.Outcome o) { return tools.jackson.databind.json.JsonMapper.builder().build().valueToTree(o.body()); }

    long activeRows(Who w) { return db.sql("SELECT count(*) FROM player_active_boats WHERE player_id = ?").param(w.player).query(Long.class).single(); }

    @Test void drawSelectLaunchSailDisembarkRecall() {
        Who w = member();
        UUID boat = drawnVehicle(w, "BOAT", "고래배");
        assertThat(boats.overview(w.account).get("items")).asList().hasSize(1);

        boats.select(w.account, boat);
        WaterMask.Pier ichon = pier("ichon");
        standAt(w, "world", ichon.stand(), 0);
        var launched = boats.launch(w.account, "launch-1", new BoatService.LaunchRequest("ichon"));
        assertThat(launched.status()).isEqualTo(201);
        assertThat(body(launched).path("active").path("pier").path("id").asString()).isEqualTo("ichon");

        assertThat(boats.board(w.account).duplicate()).isFalse();
        assertThat(boats.board(w.account).duplicate()).as("두 번 타기는 그대로").isTrue();

        // 바다 한가운데서는 못 내림 → 잠실 선착장 앞에서 내림 → 보트는 잠실에 댐
        standAt(w, "boat", new double[] {99_999, 99_999}, 0);
        assertThat(code(() -> boats.disembark(w.account))).isEqualTo("BOAT_NOT_AT_PIER");
        WaterMask.Pier jamsil = pier("jamsil");
        standAt(w, "boat", jamsil.boatAt(), 0);
        var off = boats.disembark(w.account);
        assertThat(body(off).path("pier").path("id").asString()).isEqualTo("jamsil");
        assertThat(boats.disembark(w.account).duplicate()).as("두 번 내리기는 그대로").isTrue();

        // 다른 선착장(이촌)에서는 못 탐 — 보트는 잠실에 있음
        standAt(w, "world", ichon.stand(), 0);
        assertThat(code(() -> boats.board(w.account))).isEqualTo("BOAT_FAR");

        assertThat(boats.recall(w.account).duplicate()).isFalse();
        assertThat(activeRows(w)).isZero();
        assertThat(boats.recall(w.account).duplicate()).as("없으면 그대로").isTrue();
    }

    @Test void launchingTwiceNeverMakesASecondBoat() {
        Who w = member();
        UUID boat = drawnVehicle(w, "BOAT", "하나");
        boats.select(w.account, boat);
        standAt(w, "world", pier("ichon").stand(), 0);
        var first = boats.launch(w.account, "k1", new BoatService.LaunchRequest("ichon"));
        var replay = boats.launch(w.account, "k1", new BoatService.LaunchRequest("ichon"));
        assertThat(replay.status()).as("같은 키 = 같은 응답").isEqualTo(first.status());
        assertThat(replay.duplicate()).isTrue();
        standAt(w, "world", pier("jamsil").stand(), 0);
        var again = boats.launch(w.account, "k2", new BoatService.LaunchRequest("jamsil"));
        assertThat(again.status()).isEqualTo(200);
        assertThat(again.duplicate()).isTrue();
        assertThat(body(again).path("already").asBoolean()).isTrue();
        assertThat(body(again).path("active").path("pier").path("id").asString()).as("이미 꺼낸 보트 자리를 알려 줌").isEqualTo("ichon");
        assertThat(activeRows(w)).isEqualTo(1);
    }

    @Test void launchNeedsASelectedBoatAndAPier() {
        Who w = member();
        UUID boat = drawnVehicle(w, "BOAT", "하나");
        standAt(w, "world", pier("ichon").stand(), 0);
        assertThat(code(() -> boats.launch(w.account, "a", new BoatService.LaunchRequest("ichon")))).isEqualTo("BOAT_NOT_SELECTED");
        boats.select(w.account, boat);
        assertThat(code(() -> boats.launch(w.account, "b", new BoatService.LaunchRequest("nowhere")))).isEqualTo("BOAT_PIER_UNKNOWN");
        standAt(w, "world", new double[] {0, 0}, 0);
        assertThat(code(() -> boats.launch(w.account, "c", new BoatService.LaunchRequest("ichon")))).isEqualTo("BOAT_NOT_AT_PIER");
        when(island.fishingPose(w.account)).thenReturn(Optional.empty());
        assertThat(code(() -> boats.launch(w.account, "d", new BoatService.LaunchRequest("ichon")))).isEqualTo("BOAT_NO_POSITION");
        assertThat(activeRows(w)).isZero();
    }

    @Test void switchingBoatsNeedsARecallAndOnlyOwnBoats() {
        Who w = member(), other = member();
        UUID a = drawnVehicle(w, "BOAT", "가"), b = drawnVehicle(w, "BOAT", "나");
        UUID car = drawnVehicle(w, "CAR", "차"), theirs = drawnVehicle(other, "BOAT", "남의 배");
        assertThat(code(() -> boats.select(w.account, car))).as("자동차는 보트로 못 고름").isEqualTo("BOAT_NOT_FOUND");
        assertThat(code(() -> boats.select(w.account, theirs))).as("남의 보트").isEqualTo("BOAT_NOT_FOUND");

        boats.select(w.account, a);
        standAt(w, "world", pier("ichon").stand(), 0);
        boats.launch(w.account, "l", new BoatService.LaunchRequest("ichon"));
        assertThat(code(() -> boats.select(w.account, b))).isEqualTo("BOAT_RECALL_FIRST");
        boats.board(w.account);
        assertThat(code(() -> boats.recall(w.account))).isEqualTo("BOAT_ABOARD");
        assertThat(code(() -> drawn.delete(w.account, a))).as("띄운 보트는 못 지움").isEqualTo("BOAT_IN_USE");
        standAt(w, "boat", pier("ichon").boatAt(), 0);
        boats.disembark(w.account);
        boats.recall(w.account);
        boats.select(w.account, b);
        assertThat(boats.overview(w.account).get("selectedId")).isEqualTo(b);
    }

    @Test void disconnectingLeavesTheBoatSafelyAtItsPier() {
        Who w = member();
        UUID boat = drawnVehicle(w, "BOAT", "하나");
        boats.select(w.account, boat);
        standAt(w, "world", pier("ichon").stand(), 0);
        boats.launch(w.account, "l", new BoatService.LaunchRequest("ichon"));
        boats.board(w.account);
        assertThat(boats.aboardOwnBoat(w.player)).isTrue();

        boats.disconnected(w.player);
        boats.disconnected(w.player); // 멱등
        assertThat(boats.aboardOwnBoat(w.player)).isFalse();
        @SuppressWarnings("unchecked") var active = (java.util.Map<String, Object>) boats.overview(w.account).get("active");
        assertThat(active.get("aboard")).isEqualTo(false);
        assertThat(((java.util.Map<?, ?>) active.get("pier")).get("id")).as("다시 들어오면 선착장에서 다시 탐").isEqualTo("ichon");
        // 끊긴 사이 다른 선착장까지 와서 내리기를 누르면 그 선착장에 댄 것으로 맞춤 (상태가 꼬이지 않음)
        standAt(w, "boat", pier("jamsil").boatAt(), 0);
        assertThat(body(boats.disembark(w.account)).path("pier").path("id").asString()).isEqualTo("jamsil");
    }

    @Test void boatsStayOutOfCarFeatures() {
        Who w = member();
        UUID boat = drawnVehicle(w, "BOAT", "배"), car = drawnVehicle(w, "CAR", "차");
        @SuppressWarnings("unchecked") var items = (java.util.List<java.util.Map<String, Object>>) drawn.list(w.account).get("items");
        assertThat(items).extracting(m -> m.get("id")).containsExactly(car);
        assertThat(code(() -> drawn.select(w.account, boat))).isEqualTo("DRAWN_VEHICLE_IS_BOAT");
        assertThat(drawn.get(w.account, boat).get("vehicleType")).isEqualTo("BOAT");
    }

    @Test void fishingFromABoatNeedsRealWaterAndAStoppedBoat() {
        Who w = member();
        double[] onHan = pier("ichon").boatAt();
        var spot = fishingBoats.boatSpot(w.player, new Island.FishingPose("boat", onHan[0], onHan[1], 0, null), "sea");
        assertThat(spot.zone().code()).as("물 종류는 클라이언트 힌트가 아니라 서버 물 지도로").isEqualTo("HAN_RIVER");
        double[] land = pier("ichon").land();
        assertThat(code(() -> fishingBoats.boatSpot(w.player, new Island.FishingPose("boat", land[0], land[1] - 3, 0, null), "han")))
                .as("뭍 위에서 배낚시 불가").isEqualTo("FISH_BOAT_NOT_ON_WATER");
        assertThat(code(() -> fishingBoats.boatSpot(w.player, new Island.FishingPose("boat", onHan[0], onHan[1], 5, null), "han")))
                .as("움직이는 중에는 시작 못 함").isEqualTo("FISH_BOAT_MOVING");
        UUID cast = UUID.randomUUID();
        assertThat(code(() -> fishingBoats.checkStillAboard(w.player, cast, Optional.of(new Island.FishingPose("boat", onHan[0], onHan[1], 5, null)))))
                .as("낚는 중 배를 몰면 무효").isEqualTo("FISH_BOAT_MOVED");
        assertThat(code(() -> fishingBoats.checkStillAboard(w.player, cast, Optional.of(new Island.FishingPose("world", 0, 0, 0, null)))))
                .as("내리면 무효").isEqualTo("FISH_BOAT_LEFT");
        assertThat(code(() -> fishingBoats.checkStillAboard(w.player, cast, Optional.of(new Island.FishingPose("boat", onHan[0], onHan[1], 0.1, null)))))
                .as("멈춰 있으면 그대로").isNull();
    }
}
