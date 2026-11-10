package com.ssafy.seoulisland.boat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.fishing.WaterMask;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandListener;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.storage.ObjectStorage;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 내가 그린 보트: 고르기 · 선착장에서 꺼내기 · 타기 · 내리기 · 회수 (docs/designs/boat-aquarium.md).
 *
 * <p>보트 그림 저장 · 고치기 · 지우기는 그린 탈것과 같은 API ({@code /api/v1/me/drawn-vehicles}, vehicleType BOAT).
 *
 * <p>지킬 것
 * <ul>
 *   <li>꺼낸 보트는 플레이어당 하나 (player_active_boats 기본 키). 이미 꺼냈으면 새로 만들지 않고 그 보트 자리를 알려 준다.</li>
 *   <li>꺼내기 · 타기 · 내리기는 서버가 아는 섬 위치로 선착장 근처인지 본다 (클라이언트가 보낸 좌표는 믿지 않음).</li>
 *   <li>타기 · 내리기 · 회수는 이미 그 상태면 그대로 성공 (두 번 눌러도 꼬이지 않음). 꺼내기는 Idempotency-Key.</li>
 *   <li>섬 연결이 끊기면 탑승을 풀고 보트는 마지막 선착장에 둔다 (다시 들어오면 선착장에서 다시 탄다).</li>
 * </ul>
 */
@Service
public class BoatService implements IslandListener {
    private static final Logger log = LoggerFactory.getLogger(BoatService.class);
    /** 선착장에서 이 거리(월드 단위) 안이어야 꺼내기 · 타기 · 내리기 */
    static final double PIER_REACH = 8;

    /** 응답 + 이미 그 상태였는지 (관리자 "중복 요청" 기록용) */
    public record Outcome(int status, Object body, boolean duplicate) {}

    public record LaunchRequest(String pierId) {}

    record Active(UUID boatId, String pierId, boolean aboard) {}

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final WaterMask water;
    private final ObjectStorage storage;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final java.time.Duration previewTtl;
    private final ExecutorService cleanup = Executors.newVirtualThreadPerTaskExecutor();

    public BoatService(JdbcClient db, BusinessOperations operations, Island island, WaterMask water, ObjectStorage storage, JsonMapper json,
            TransactionTemplate tx, @Value("${app.storage.preview-url-ttl:5m}") java.time.Duration previewTtl) {
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.water = water;
        this.storage = storage;
        this.json = json;
        this.tx = tx;
        this.previewTtl = previewTtl;
    }

    /** 내 보트 목록 · 고른 보트 · 꺼낸 보트 · 선착장 목록 */
    @Transactional(readOnly = true)
    public Map<String, Object> overview(UUID account) {
        UUID player = player(account, false);
        UUID selected = selectedId(player).orElse(null);
        List<Map<String, Object>> items = new ArrayList<>();
        db.sql("""
            SELECT d.id, d.name, d.revision, d.look_json::text AS look, d.created_at, u.storage_key, u.purged_at, d.hidden_at
            FROM drawn_vehicles d LEFT JOIN uploaded_files u ON u.id = d.source_file_id
            WHERE d.owner_player_id = ? AND d.vehicle_type = 'BOAT' AND d.deleted_at IS NULL
            ORDER BY d.created_at DESC, d.id
            """).param(player).query((rs, i) -> {
                Map<String, Object> v = new LinkedHashMap<>();
                UUID id = rs.getObject("id", UUID.class);
                v.put("id", id);
                v.put("name", rs.getString("name"));
                v.put("revision", rs.getLong("revision"));
                v.put("colors", colors(rs.getString("look")));
                v.put("selected", id.equals(selected));
                v.put("hidden", rs.getTimestamp("hidden_at") != null);
                v.put("createdAt", rs.getTimestamp("created_at").toInstant());
                String key = rs.getTimestamp("purged_at") == null ? rs.getString("storage_key") : null;
                v.put("sourceUrl", key == null ? null : storage.presignDownload(key, previewTtl).toString());
                return v;
            }).list().forEach(items::add);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("max", DrawnVehicleService.MAX_BOATS);
        out.put("selectedId", selected);
        out.put("active", active(player).map(this::activeView).orElse(null));
        out.put("piers", water.piers().stream().map(BoatService::pierView).toList());
        return out;
    }

    /** 탈 보트 고르기. 다른 보트를 띄워 둔 동안은 회수부터 */
    @Transactional
    public Map<String, Object> select(UUID account, UUID boatId) {
        UUID player = player(account, true);
        requireBoat(player, boatId);
        active(player).filter(a -> !a.boatId().equals(boatId)).ifPresent(a -> {
            throw new ApiProblem(409, "BOAT_RECALL_FIRST", "지금 띄운 보트를 선착장에서 회수한 뒤 다른 보트를 골라 주세요.", activeView(a));
        });
        db.sql("""
            INSERT INTO player_boat_selections(player_id, drawn_vehicle_id) VALUES (?, ?)
            ON CONFLICT (player_id) DO UPDATE SET drawn_vehicle_id = EXCLUDED.drawn_vehicle_id, updated_at = now()
            """).params(player, boatId).update();
        return Map.of("selectedId", boatId);
    }

    /** 선착장에서 고른 보트 꺼내기. 이미 꺼냈으면 새로 만들지 않고 그 보트(선착장)를 알려 준다 (200, already=true) */
    @Transactional
    public Outcome launch(UUID account, String key, LaunchRequest req) {
        UUID player = player(account, true);
        boolean replay = replayed(player, "BOAT_LAUNCH", key);
        Optional<Active> existing = active(player);
        if (existing.isPresent() && !replay) {
            return new Outcome(200, Map.of("active", activeView(existing.get()), "already", true), true);
        }
        String request = json.writeValueAsString(req == null ? Map.of() : req);
        var result = operations.execute(player, "BOAT_LAUNCH", key, request, 201, op -> {
            UUID boat = selectedId(player).orElseThrow(() -> new ApiProblem(409, "BOAT_NOT_SELECTED", "먼저 탈 보트를 골라 주세요."));
            requireBoat(player, boat);
            WaterMask.Pier pier = water.pier(req == null ? null : req.pierId())
                    .orElseThrow(() -> new ApiProblem(400, "BOAT_PIER_UNKNOWN", "선착장을 찾을 수 없어요."));
            requireNearPier(account, pier, "BOAT_NOT_AT_PIER", "선착장 데크에서 보트를 꺼낼 수 있어요.");
            db.sql("INSERT INTO player_active_boats(player_id, drawn_vehicle_id, pier_code) VALUES (?, ?, ?)").params(player, boat, pier.id()).update();
            return Map.of("active", activeView(new Active(boat, pier.id(), false)), "already", false);
        });
        return new Outcome(result.status(), result.body(), replay);
    }

    /** 보트에 타기: 보트가 대 있는 선착장 근처에서만. 이미 타 있으면 그대로 */
    @Transactional
    public Outcome board(UUID account) {
        UUID player = player(account, true);
        Active a = active(player).orElseThrow(() -> new ApiProblem(409, "BOAT_NOT_LAUNCHED", "먼저 선착장에서 보트를 꺼내 주세요."));
        if (a.aboard()) return new Outcome(200, Map.of("active", activeView(a)), true);
        WaterMask.Pier pier = water.pier(a.pierId()).orElseThrow(() -> new ApiProblem(409, "BOAT_PIER_UNKNOWN", "보트가 있는 선착장을 찾을 수 없어요."));
        requireNearPier(account, pier, "BOAT_FAR", "보트가 있는 " + pier.name() + " 선착장으로 가서 타 주세요.");
        db.sql("UPDATE player_active_boats SET aboard = true, updated_at = now() WHERE player_id = ?").param(player).update();
        return new Outcome(200, Map.of("active", activeView(new Active(a.boatId(), a.pierId(), true))), false);
    }

    /** 보트에서 내리기: 선착장 근처 물 위에서만. 보트는 그 선착장에 대고, 캐릭터는 데크(stand)에 선다 */
    @Transactional
    public Outcome disembark(UUID account) {
        UUID player = player(account, true);
        Active a = active(player).orElseThrow(() -> new ApiProblem(409, "BOAT_NOT_LAUNCHED", "띄운 보트가 없어요."));
        Optional<WaterMask.Pier> near = island.fishingPose(account).flatMap(p -> water.nearestPier(p.x(), p.z(), PIER_REACH));
        if (!a.aboard()) {
            // 이미 내림 (두 번 누름 · 연결이 끊겨 서버가 먼저 탑승을 풀었음): 지금 선착장 근처면 보트를 거기 댄 것으로 맞춘다
            WaterMask.Pier pier = near.orElseGet(() -> water.pier(a.pierId()).orElseThrow());
            if (!pier.id().equals(a.pierId()))
                db.sql("UPDATE player_active_boats SET pier_code = ?, updated_at = now() WHERE player_id = ?").params(pier.id(), player).update();
            return new Outcome(200, Map.of("active", activeView(new Active(a.boatId(), pier.id(), false)), "pier", pierView(pier)), true);
        }
        if (island.fishingPose(account).isEmpty())
            throw new ApiProblem(409, "BOAT_NO_POSITION", "섬에 다시 들어온 뒤 내려 주세요.");
        WaterMask.Pier pier = near.orElseThrow(() -> new ApiProblem(422, "BOAT_NOT_AT_PIER", "선착장 가까이 배를 대고 내려 주세요."));
        db.sql("UPDATE player_active_boats SET aboard = false, pier_code = ?, updated_at = now() WHERE player_id = ?").params(pier.id(), player).update();
        return new Outcome(200, Map.of("active", activeView(new Active(a.boatId(), pier.id(), false)), "pier", pierView(pier)), false);
    }

    /** 보트 회수 (내린 뒤에만). 없으면 그대로 성공 */
    @Transactional
    public Outcome recall(UUID account) {
        UUID player = player(account, true);
        Optional<Active> a = active(player);
        if (a.isEmpty()) return new Outcome(200, Map.of("recalled", false), true);
        if (a.get().aboard()) throw new ApiProblem(409, "BOAT_ABOARD", "보트에서 내린 뒤 회수해 주세요.");
        db.sql("DELETE FROM player_active_boats WHERE player_id = ?").param(player).update();
        return new Outcome(200, Map.of("recalled", true), false);
    }

    /** 낚시 · 섬: 이 플레이어가 지금 자기 보트에 타 있는지 */
    @Transactional(readOnly = true)
    public boolean aboardOwnBoat(UUID playerId) {
        return db.sql("SELECT EXISTS(SELECT 1 FROM player_active_boats WHERE player_id = ? AND aboard)").param(playerId).query(Boolean.class).single();
    }

    /** 섬 접속이 끊김 → 탑승을 풀고 보트는 마지막 선착장에. Island 잠금 안에서 불리므로 따로 실행한다 */
    @Override
    public void memberLeft(UUID playerId) {
        cleanup.submit(() -> {
            try {
                disconnected(playerId);
            } catch (RuntimeException e) {
                log.warn("event=boat_disconnect_cleanup_failed player={} error={}", playerId, e.getClass().getSimpleName());
            }
        });
    }

    /** 연결 끊김 복구 (멱등) */
    public void disconnected(UUID playerId) {
        tx.executeWithoutResult(s -> db.sql("UPDATE player_active_boats SET aboard = false, updated_at = now() WHERE player_id = ? AND aboard")
                .param(playerId).update());
    }

    // ---------- 내부 ----------

    private void requireNearPier(UUID account, WaterMask.Pier pier, String code, String message) {
        Island.FishingPose pose = island.fishingPose(account)
                .orElseThrow(() -> new ApiProblem(409, "BOAT_NO_POSITION", "섬에 들어온 뒤 다시 해 주세요."));
        double d = Math.min(WaterMask.dist(pier.stand(), pose.x(), pose.z()),
                Math.min(WaterMask.dist(pier.boatAt(), pose.x(), pose.z()), WaterMask.dist(pier.land(), pose.x(), pose.z())));
        if (d > PIER_REACH) throw new ApiProblem(422, code, message, Map.of("pierId", pier.id()));
    }

    private void requireBoat(UUID player, UUID boatId) {
        boolean ok = db.sql("""
            SELECT EXISTS(SELECT 1 FROM drawn_vehicles WHERE id = ? AND owner_player_id = ? AND vehicle_type = 'BOAT'
                          AND deleted_at IS NULL AND hidden_at IS NULL)
            """).params(boatId, player).query(Boolean.class).single();
        if (!ok) throw new ApiProblem(404, "BOAT_NOT_FOUND", "보트를 찾을 수 없어요.");
    }

    private boolean replayed(UUID player, String type, String key) {
        return key != null && db.sql("SELECT EXISTS(SELECT 1 FROM business_operations WHERE actor_player_id = ? AND operation_type = ? AND idempotency_key = ?)")
                .params(player, type, key).query(Boolean.class).single();
    }

    private Optional<UUID> selectedId(UUID player) {
        return db.sql("""
            SELECT s.drawn_vehicle_id FROM player_boat_selections s JOIN drawn_vehicles d ON d.id = s.drawn_vehicle_id
            WHERE s.player_id = ? AND d.deleted_at IS NULL AND d.vehicle_type = 'BOAT'
            """).param(player).query(UUID.class).optional();
    }

    private Optional<Active> active(UUID player) {
        return db.sql("SELECT drawn_vehicle_id, pier_code, aboard FROM player_active_boats WHERE player_id = ?").param(player)
                .query((rs, i) -> new Active(rs.getObject("drawn_vehicle_id", UUID.class), rs.getString("pier_code"), rs.getBoolean("aboard")))
                .optional();
    }

    private Map<String, Object> activeView(Active a) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("boatId", a.boatId());
        v.put("aboard", a.aboard());
        water.pier(a.pierId()).ifPresentOrElse(p -> v.put("pier", pierView(p)), () -> v.put("pier", Map.of("id", a.pierId())));
        return v;
    }

    static Map<String, Object> pierView(WaterMask.Pier p) {
        return Map.of("id", p.id(), "name", p.name(), "stand", p.stand(), "boatAt", p.boatAt());
    }

    private List<String> colors(String look) {
        List<String> out = new ArrayList<>();
        if (look == null) return out;
        JsonNode node = json.readTree(look);
        for (var e : node.path("regions").properties()) out.add(e.getValue().asString());
        return out;
    }

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id = ?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }
}
