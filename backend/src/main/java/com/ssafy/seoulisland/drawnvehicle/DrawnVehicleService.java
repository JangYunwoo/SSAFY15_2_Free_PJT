package com.ssafy.seoulisland.drawnvehicle;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.customization.CustomizationContract;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.storage.ObjectStorage;
import com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 그린 탈것 저장 · 불러오기 · 목록 · 고치기 · 지우기 · 소환 선택.
 *
 * <p>지킬 것
 * <ul>
 *   <li>남의 것은 없는 것처럼 404 (존재를 알리지 않음). 지운 것도 404.</li>
 *   <li>만들기는 Idempotency-Key 로 한 번만 (같은 키 = 같은 응답 · 다른 본문이면 409). 플레이어 행을 먼저 잠근다.</li>
 *   <li>원본 그림은 내 CLEAN 업로드만, 한 탈것만. 저장하면 보관 기한을 풀고, 지우면 다시 걸어 정리 작업이 지운다.</li>
 *   <li>성능 모델은 가진 것만 (VehicleModelService). mesh · look 은 {@link DrawnVehicleRules} 로 검사.</li>
 *   <li>저장은 {@link DrawnVehicleRules#SAVE_COST} 냥 (지워도 환불 없음). 차와 합쳐 등급별 5대까지 ({@link VehicleGradeLimits}).</li>
 *   <li>고치기는 revision 이 맞을 때만 (늦게 온 저장이 새 편집을 덮지 않게) — 409 DRAWN_VEHICLE_CONFLICT.</li>
 * </ul>
 */
@Service
public class DrawnVehicleService {
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final JsonMapper json;
    private final VehicleModelService models;
    private final CustomizationContract contract;
    private final ObjectStorage storage;
    private final Duration previewTtl;
    private final ApplicationEventPublisher events;
    private final VehicleGradeLimits limits;
    private final com.ssafy.seoulisland.economy.CoinLedger ledger;

    public DrawnVehicleService(JdbcClient db, BusinessOperations operations, JsonMapper json, VehicleModelService models,
            CustomizationContract contract, ObjectStorage storage,
            @Value("${app.storage.preview-url-ttl:5m}") Duration previewTtl, ApplicationEventPublisher events,
            VehicleGradeLimits limits, com.ssafy.seoulisland.economy.CoinLedger ledger) {
        this.ledger = ledger;
        this.events = events;
        this.limits = limits;
        this.db = db;
        this.operations = operations;
        this.json = json;
        this.models = models;
        this.contract = contract;
        this.storage = storage;
        this.previewTtl = previewTtl;
    }

    /** 만들기 · 고치기 본문. 고치기는 name · look · modelCode 중 보낸 것만 바꾸고 revision 필수 */
    /** sideSourceFileId: 앞 + 옆 두 장(mesh view both)일 때 옆모습 원본 그림 (그 밖에는 보내면 거절)
     *  shape: 고치기에서만 — 꾸미기 모양 탭 { thickness, wheels } (부풀린 몸 mesh 의 그 두 값만 바꿈) */
    public record Body(String name, UUID sourceFileId, JsonNode mesh, JsonNode look, String modelCode, Long revision, UUID sideSourceFileId, JsonNode shape,
            String vehicleType) {
        public Body(String name, UUID sourceFileId, JsonNode mesh, JsonNode look, String modelCode, Long revision, UUID sideSourceFileId, JsonNode shape) {
            this(name, sourceFileId, mesh, look, modelCode, revision, sideSourceFileId, shape, null);
        }
    }

    /** 그린 탈것 종류. 보트는 같은 그림 · 3D · 저장 흐름을 쓰고, 차 등급 한도 · 소환 · 거래소 · 레이싱에는 끼지 않는다 */
    public static final String CAR = "CAR", BOAT = "BOAT";
    /** 보트는 플레이어당 이만큼까지 (성능 모델이 없어 model_code 는 기본 모델을 둔다 — 열이 NOT NULL) */
    public static final int MAX_BOATS = 5;

    static String type(String raw) {
        if (raw == null || raw.isBlank() || CAR.equalsIgnoreCase(raw.strip())) return CAR;
        if (BOAT.equalsIgnoreCase(raw.strip())) return BOAT;
        throw invalid(List.of("vehicleType"));
    }

    /** 다른 주민에게 보여 줄 소환 중인 그린 탈것 (id · 꾸미기 revision). 보는 쪽은 revision 이 바뀌면 다시 받는다 */
    public record Shared(UUID id, long revision) {}

    /** 이 플레이어의 소환 선택 · 소환 중인 탈것의 꾸미기가 바뀔 수 있음 (커밋 뒤 섬이 다시 확인해 알린다) */
    public record SelectionChanged(UUID playerId) {}

    @Transactional
    public BusinessOperations.Result create(UUID account, String key, Body body) {
        UUID player = lockPlayer(account);
        String request = json.writeValueAsString(body);
        return operations.execute(player, "DRAWN_VEHICLE_CREATE", key, request, 201, operation -> {
            // 저장 한도는 등급별 5대(차 + 그린 탈것 합산, 아래 requireGradeRoom) 하나뿐이다. 예전 그린 탈것 20대 한도는 없앴다 (1101 #18)
            String name = name(body.name());
            var mesh = DrawnVehicleRules.checkMesh(body.mesh(), bytes(body.mesh()));
            if (!mesh.ok()) throw invalid(mesh.errors());
            var lookErrors = DrawnVehicleRules.checkLook(body.look(), mesh.regionCount(), bytes(body.look()), contract::isStock);
            if (!lookErrors.isEmpty()) throw invalid(lookErrors);
            String type = type(body.vehicleType());
            String modelCode;
            if (BOAT.equals(type)) {
                // 보트: 성능 모델 · 슈퍼카 차체 · 차 등급 한도와 상관없이 보트 수만 센다
                long boats = db.sql("SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = ? AND vehicle_type = 'BOAT' AND deleted_at IS NULL")
                        .param(player).query(Long.class).single();
                if (boats >= MAX_BOATS)
                    throw new ApiProblem(409, "BOAT_LIMIT", "보트는 " + MAX_BOATS + "척까지 만들 수 있어요. 안 쓰는 보트를 지운 뒤 다시 저장해 주세요.",
                            Map.of("max", MAX_BOATS));
                modelCode = VehicleModelService.STARTER;
            } else {
                var model = models.requireDrawableOwned(player, body.modelCode());
                if (DrawnVehicleRules.needsSupercar(body.mesh()) && !models.ownsBodyClass(player, "SPORTS"))
                    throw new ApiProblem(403, "DRAWN_VEHICLE_SUPERCAR_LOCKED", "슈퍼카 차체는 성능 상점에서 슈퍼카를 산 뒤에 쓸 수 있어요.");
                models.requireGradeRoom(player, model.gradeCode(), null, null);
                modelCode = model.code();
            }
            if (body.sourceFileId() == null) throw invalid(List.of("sourceFileId"));
            requireSource(player, body.sourceFileId());
            boolean twoView = "both".equals(body.mesh().path("view").asString(""));
            if (body.sideSourceFileId() != null) {
                if (!twoView || body.sideSourceFileId().equals(body.sourceFileId())) throw invalid(List.of("sideSourceFileId"));
                requireSource(player, body.sideSourceFileId());
            }
            UUID id = UUID.randomUUID();
            long balance = charge(player, id, operation);
            try {
                db.sql("""
                    INSERT INTO drawn_vehicles(id, owner_player_id, name, source_file_id, side_source_file_id, generator_version, mesh_json, look_json, model_code, business_operation_id, vehicle_type)
                    VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, ?)
                    """).params(id, player, name, body.sourceFileId(), body.sideSourceFileId(), body.mesh().path("version").asInt(),
                        json.writeValueAsString(body.mesh()), json.writeValueAsString(body.look()), modelCode, operation, type).update();
            } catch (org.springframework.dao.DuplicateKeyException e) {
                throw new ApiProblem(409, "DRAWN_VEHICLE_SOURCE_USED", "이 그림은 이미 다른 탈것으로 저장했어요.");
            }
            // 저장된 원본 그림은 보관 (기한 해제 · 정리 작업 대상에서 빠짐)
            db.sql("UPDATE uploaded_files SET expires_at = NULL WHERE id = ?").param(body.sourceFileId()).update();
            if (body.sideSourceFileId() != null)
                db.sql("UPDATE uploaded_files SET expires_at = NULL WHERE id = ?").param(body.sideSourceFileId()).update();
            Map<String, Object> created = view(player, row(player, id).orElseThrow(), true);
            created.put("pricePaid", DrawnVehicleRules.SAVE_COST);
            created.put("coinBalance", balance);
            return created;
        });
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(UUID account) {
        UUID player = player(account);
        UUID active = activeId(player).orElse(null);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Row r : rows(player)) {
            if (!CAR.equals(r.vehicleType())) continue; // 차고 목록은 자동차만 (보트는 BoatService.overview)
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("id", r.id());
            v.put("name", r.name());
            v.put("modelCode", r.modelCode());
            v.put("modelName", models.find(r.modelCode()).map(VehicleModelService.Model::name).orElse(null));
            v.put("colors", regionsOf(r.look()));
            v.put("fallback", "fallback".equals(r.mesh().path("source").asString()));
            v.put("active", r.id().equals(active));
            v.put("revision", r.revision());
            v.put("createdAt", r.createdAt());
            v.put("grade", limits.gradeOf(player, r.modelCode()));
            v.put("sourceUrl", r.storageKey() == null ? null : storage.presignDownload(r.storageKey(), previewTtl).toString());
            items.add(v);
        }
        // 등급별 보유 대수(차 + 그린 탈것)와 한도 — 화면이 "일반 3/5" 처럼 보여 준다
        return Map.of("items", items, "saveCost", DrawnVehicleRules.SAVE_COST,
                "gradeCounts", limits.counts(player), "perGrade", VehicleGradeLimits.PER_GRADE);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> get(UUID account, UUID id) {
        UUID player = player(account);
        return view(player, row(player, id).orElseThrow(DrawnVehicleService::notFound), true);
    }

    /** 이름 · 꾸미기 · 성능 고치기. revision 이 지금 값과 같아야 한다 */
    @Transactional
    public Map<String, Object> update(UUID account, UUID id, Body body) {
        UUID player = lockPlayer(account);
        Row r = db.sql(SELECT + " AND d.id = ? FOR UPDATE OF d").params(player, id).query(this::map).optional()
                .orElseThrow(DrawnVehicleService::notFound);
        if (db.sql("SELECT EXISTS(SELECT 1 FROM vehicle_listings WHERE vehicle_asset_id=? AND status='ACTIVE')")
                .param(id).query(Boolean.class).single())
            throw new ApiProblem(409, "ALREADY_LISTED", "판매를 취소한 뒤 차량을 수정해 주세요.");
        if (body.revision() == null || body.revision() != r.revision())
            throw new ApiProblem(409, "DRAWN_VEHICLE_CONFLICT", "다른 곳에서 먼저 바뀌었어요. 최신 모습을 다시 불러왔어요.",
                    Map.of("revision", r.revision()));
        String name = body.name() == null ? r.name() : name(body.name());
        JsonNode look = r.look();
        if (body.look() != null) {
            int regionCount = r.mesh().path("paint").path("regions").size();
            var errors = DrawnVehicleRules.checkLook(body.look(), regionCount, bytes(body.look()), contract::isStock);
            if (!errors.isEmpty()) throw invalid(errors);
            look = body.look();
        }
        JsonNode mesh = r.mesh();
        if (body.shape() != null) {
            List<String> errors = new ArrayList<>();
            JsonNode changed = DrawnVehicleRules.withShape(mesh, body.shape(), errors);
            if (!errors.isEmpty()) throw invalid(errors);
            mesh = changed;
        }
        String modelCode = r.modelCode();
        if (body.modelCode() != null && !BOAT.equals(r.vehicleType())) {
            var model = models.requireDrawableOwned(player, body.modelCode());
            models.requireGradeRoom(player, model.gradeCode(), null, id);
            modelCode = model.code();
        }
        db.sql("""
            UPDATE drawn_vehicles SET name = ?, look_json = CAST(? AS jsonb), mesh_json = CAST(? AS jsonb), model_code = ?, revision = revision + 1, updated_at = now()
            WHERE id = ?
            """).params(name, json.writeValueAsString(look), json.writeValueAsString(mesh), modelCode, id).update();
        events.publishEvent(new SelectionChanged(player));
        return view(player, row(player, id).orElseThrow(), true);
    }

    /** 지우기 (표시만). 소환 중이면 선택도 지우고, 원본 그림은 보관 기한을 다시 걸어 정리 작업이 지운다 */
    @Transactional
    public void delete(UUID account, UUID id) {
        UUID player = lockPlayer(account);
        Row r = row(player, id).orElseThrow(DrawnVehicleService::notFound);
        if (BOAT.equals(r.vehicleType())) {
            if (db.sql("SELECT EXISTS(SELECT 1 FROM player_active_boats WHERE player_id = ? AND drawn_vehicle_id = ?)").params(player, id)
                    .query(Boolean.class).single())
                throw new ApiProblem(409, "BOAT_IN_USE", "물에 띄운 보트예요. 선착장에서 회수한 뒤 지워 주세요.");
            db.sql("DELETE FROM player_boat_selections WHERE player_id = ? AND drawn_vehicle_id = ?").params(player, id).update();
        }
        db.sql("UPDATE vehicle_listings SET status='CANCELLED', cancelled_at=now(), listing_version=listing_version+1 WHERE vehicle_asset_id=? AND seller_player_id=? AND status='ACTIVE'")
                .params(id, player).update();
        db.sql("DELETE FROM player_drawn_vehicle_selections WHERE player_id = ? AND drawn_vehicle_id = ?").params(player, id).update();
        db.sql("UPDATE drawn_vehicles SET deleted_at = now(), updated_at = now() WHERE id = ?").param(id).update();
        for (UUID file : java.util.Arrays.asList(r.sourceFileId(), r.sideSourceFileId()))
            if (file != null) db.sql("UPDATE uploaded_files SET expires_at = now() WHERE id = ? AND purged_at IS NULL").param(file).update();
        events.publishEvent(new SelectionChanged(player));
    }

    /** 소환해 탈 그린 탈것 고르기 (플레이어당 하나) */
    @Transactional
    public Map<String, Object> select(UUID account, UUID id) {
        UUID player = lockPlayer(account);
        Row r = row(player, id).orElseThrow(DrawnVehicleService::notFound);
        if (BOAT.equals(r.vehicleType()))
            throw new ApiProblem(422, "DRAWN_VEHICLE_IS_BOAT", "보트는 도로에서 탈 수 없어요. 선착장에서 꺼내 주세요.");
        db.sql("""
            INSERT INTO player_drawn_vehicle_selections(player_id, drawn_vehicle_id) VALUES (?, ?)
            ON CONFLICT (player_id) DO UPDATE SET drawn_vehicle_id = EXCLUDED.drawn_vehicle_id, updated_at = now()
            """).params(player, id).update();
        events.publishEvent(new SelectionChanged(player));
        return view(player, r, true);
    }

    /** 선택 해제 (서버 차를 고르면 클라이언트가 부른다). 없으면 그대로 204 */
    @Transactional
    public void clearSelection(UUID account) {
        UUID player = lockPlayer(account);
        db.sql("DELETE FROM player_drawn_vehicle_selections WHERE player_id = ?").param(player).update();
        events.publishEvent(new SelectionChanged(player));
    }

    @Transactional(readOnly = true)
    public Optional<Map<String, Object>> active(UUID account) {
        UUID player = player(account);
        return activeId(player).flatMap(id -> row(player, id)).map(r -> view(player, r, true));
    }

    /** 섬: 이 플레이어가 지금 소환 중인 그린 탈것 (지운 것 · 관리자가 숨긴 것 · 선택 없음이면 빈 값) */
    @Transactional(readOnly = true)
    public Optional<Shared> shared(UUID player) {
        return db.sql("""
            SELECT d.id, d.revision FROM player_drawn_vehicle_selections s
            JOIN drawn_vehicles d ON d.id = s.drawn_vehicle_id AND d.owner_player_id = s.player_id
            WHERE s.player_id = ? AND d.deleted_at IS NULL AND d.hidden_at IS NULL AND d.vehicle_type = 'CAR'
            """).param(player).query((rs, i) -> new Shared(rs.getObject("id", UUID.class), rs.getLong("revision"))).optional();
    }

    /**
     * 다른 주민 화면에 그릴 몸통 { id, revision, mesh, look }. 주인이 지금 소환 중인 것만 (섬에서 이미 모두에게 보이는 모습).
     * 이름 · 원본 그림 · 주인 · 성능은 보내지 않는다. 소환 중이 아니면 없는 것처럼 404
     */
    @Transactional(readOnly = true)
    public Map<String, Object> sharedBody(UUID id) {
        return db.sql("""
            SELECT d.id, d.revision, d.mesh_json::text AS mesh, d.look_json::text AS look FROM drawn_vehicles d
            WHERE d.id = ? AND d.deleted_at IS NULL AND d.hidden_at IS NULL
              AND (EXISTS (SELECT 1 FROM player_drawn_vehicle_selections s WHERE s.drawn_vehicle_id = d.id AND s.player_id = d.owner_player_id)
                OR EXISTS (SELECT 1 FROM player_active_boats b WHERE b.drawn_vehicle_id = d.id AND b.player_id = d.owner_player_id))
            """).param(id).query((rs, i) -> {
                Map<String, Object> v = new LinkedHashMap<>();
                v.put("id", rs.getObject("id", UUID.class));
                v.put("revision", rs.getLong("revision"));
                v.put("mesh", json.readTree(rs.getString("mesh")));
                v.put("look", json.readTree(rs.getString("look")));
                return v;
            }).optional().orElseThrow(DrawnVehicleService::notFound);
    }

    // ---------- 내부 ----------

    record Row(UUID id, String name, UUID sourceFileId, String storageKey, JsonNode mesh, JsonNode look, String modelCode,
            long revision, java.time.Instant createdAt, java.time.Instant updatedAt, UUID sideSourceFileId, String sideStorageKey, String vehicleType) {}

    private static final String SELECT = """
        SELECT d.id, d.name, d.source_file_id, u.storage_key, u.purged_at, d.mesh_json::text AS mesh, d.look_json::text AS look,
               d.model_code, d.revision, d.created_at, d.updated_at,
               d.side_source_file_id, s.storage_key AS side_storage_key, s.purged_at AS side_purged_at, d.vehicle_type
        FROM drawn_vehicles d LEFT JOIN uploaded_files u ON u.id = d.source_file_id
             LEFT JOIN uploaded_files s ON s.id = d.side_source_file_id
        WHERE d.owner_player_id = ? AND d.deleted_at IS NULL
        """;

    private Row map(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        String key = rs.getTimestamp("purged_at") == null ? rs.getString("storage_key") : null;
        return new Row(rs.getObject("id", UUID.class), rs.getString("name"), rs.getObject("source_file_id", UUID.class), key,
                json.readTree(rs.getString("mesh")), json.readTree(rs.getString("look")), rs.getString("model_code"),
                rs.getLong("revision"), rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant(),
                rs.getObject("side_source_file_id", UUID.class), rs.getTimestamp("side_purged_at") == null ? rs.getString("side_storage_key") : null,
                rs.getString("vehicle_type"));
    }

    private Optional<Row> row(UUID player, UUID id) {
        return db.sql(SELECT + " AND d.id = ?").params(player, id).query(this::map).optional();
    }

    private List<Row> rows(UUID player) {
        return db.sql(SELECT + " ORDER BY d.created_at DESC, d.id").param(player).query(this::map).list();
    }

    private Optional<UUID> activeId(UUID player) {
        return db.sql("SELECT drawn_vehicle_id FROM player_drawn_vehicle_selections WHERE player_id = ?").param(player)
                .query(UUID.class).optional();
    }

    private Map<String, Object> view(UUID player, Row r, boolean full) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("id", r.id());
        v.put("name", r.name());
        v.put("vehicleType", r.vehicleType());
        v.put("revision", r.revision());
        v.put("modelCode", r.modelCode());
        // 성능은 모델로만: 지금도 가지고 있어야 그 모델 physics (없으면 기본 모델)
        var model = models.find(r.modelCode()).filter(m -> models.owns(player, m.code()))
                .orElseGet(() -> models.find(VehicleModelService.STARTER).orElseThrow());
        v.put("model", models.view(model, true));
        if (full) {
            v.put("mesh", r.mesh());
            v.put("look", r.look());
            v.put("sourceUrl", r.storageKey() == null ? null : storage.presignDownload(r.storageKey(), previewTtl).toString());
            v.put("sideSourceUrl", r.sideStorageKey() == null ? null : storage.presignDownload(r.sideStorageKey(), previewTtl).toString());
        }
        v.put("active", activeId(player).map(r.id()::equals).orElse(false));
        v.put("createdAt", r.createdAt());
        v.put("updatedAt", r.updatedAt());
        return v;
    }

    private List<String> regionsOf(JsonNode look) {
        List<String> out = new ArrayList<>();
        for (var e : look.path("regions").properties()) out.add(e.getValue().asString());
        return out;
    }

    /** 저장 비용 차감 (환불 없음). 잔액이 모자라면 422 · 차감 뒤 잔액을 돌려준다. 조건부 차감 (13번 9-3, 덮어쓰기 아님) */
    private long charge(UUID player, UUID drawnId, UUID operation) {
        long price = DrawnVehicleRules.SAVE_COST;
        if (price <= 0) return db.sql("SELECT coin_balance FROM players WHERE id = ?").param(player).query(Long.class).single();
        try {
            return ledger.debit(player, price, com.ssafy.seoulisland.economy.CoinReasonType.DRAWN_VEHICLE_SAVE, drawnId, operation,
                    com.ssafy.seoulisland.economy.CoinLegType.PRIMARY);
        } catch (ApiProblem e) {
            if (!"INSUFFICIENT_COIN".equals(e.code())) throw e;
            throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자라요. 그린 탈것 저장에는 " + price + "냥이 들어요.", e.details());
        }
    }

    private void requireSource(UUID player, UUID fileId) {
        boolean ok = db.sql("""
            SELECT count(*) FROM uploaded_files
            WHERE id = ? AND uploader_player_id = ? AND scan_status = 'CLEAN' AND purpose = 'GENERATION_SOURCE' AND purged_at IS NULL
            """).params(fileId, player).query(Long.class).single() > 0;
        if (!ok) throw new ApiProblem(404, "SOURCE_FILE_NOT_FOUND", "원본 그림을 찾을 수 없어요. 그림을 다시 올려 주세요.");
    }

    private UUID lockPlayer(UUID account) {
        return db.sql("SELECT id FROM players WHERE account_id = ? FOR UPDATE").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private UUID player(UUID account) {
        return db.sql("SELECT id FROM players WHERE account_id = ?").param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private static String name(String raw) {
        String n = raw == null ? "" : raw.strip();
        if (n.isEmpty()) n = "내 그린 탈것";
        if (n.codePointCount(0, n.length()) > 30 || n.chars().anyMatch(Character::isISOControl))
            throw new ApiProblem(400, "INVALID_DRAWN_VEHICLE", "이름은 30자 이하로 써 주세요.", Map.of("errors", List.of("name")));
        return n;
    }

    private int bytes(JsonNode node) {
        return node == null ? 0 : json.writeValueAsString(node).getBytes(StandardCharsets.UTF_8).length;
    }

    private static ApiProblem invalid(List<String> errors) {
        return new ApiProblem(400, "INVALID_DRAWN_VEHICLE", "저장할 수 없는 탈것 정보예요.",
                Map.of("errors", errors.subList(0, Math.min(20, errors.size()))));
    }

    private static ApiProblem notFound() {
        return new ApiProblem(404, "DRAWN_VEHICLE_NOT_FOUND", "탈것을 찾을 수 없어요.");
    }
}
