package com.ssafy.seoulisland.customization;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;

import tools.jackson.databind.JsonNode;

/**
 * 꾸미기 ↔ 차종 호환 (로드맵 7단계). 판정 규칙은 {@link ChassisFit}, 여기는 서버 데이터를 잇는다.
 *
 * <ul>
 * <li>스티커 크기: stock 은 계약 목록, 올린 그림은 {@code customization_decal_files} (서버가 만든 derivative)
 * <li>차의 지금 차종: 차에 적힌 성능 모델을 지금 주인이 가졌을 때만 그 차종, 아니면 OPEN (활성 차량 · 섬 카드와 같은 규칙)
 * <li>맞지 않는 적용은 {@code 409 CHASSIS_INCOMPATIBLE} + 이유 (몇 번 스티커가 무엇에 가리는지)
 * </ul>
 */
@Component
public class CustomizationChassisGuard {

    private static final Map<String, String> CLASS_NAME = Map.of("OPEN", "오픈카", "KEI", "경차", "SEDAN", "세단",
            "SUV", "SUV", "SPORTS", "스포츠카");
    private static final Map<String, String> REASON_TEXT = Map.of("outside", "차체 밖으로 나가요", "wheel", "바퀴에 가려져요",
            "window", "창문에 가려져요", "bumper", "범퍼에 걸려요", "light", "등에 가려져요", "unknown", "그림 크기를 알 수 없어요");

    private final JdbcClient db;
    private final ChassisFit fit;
    private final CustomizationContract contract;

    public CustomizationChassisGuard(JdbcClient db, ChassisFit fit, CustomizationContract contract) {
        this.db = db;
        this.fit = fit;
        this.contract = contract;
    }

    /** data 의 스티커 노드 → {width, height} */
    public Function<JsonNode, int[]> sizes(JsonNode data) {
        Set<UUID> uploads = CustomizationStore.uploadRefs(data);
        Map<UUID, int[]> uploaded = new HashMap<>();
        if (!uploads.isEmpty()) {
            String in = String.join(",", uploads.stream().map(id -> "?").toList());
            db.sql("SELECT file_id, width_px, height_px FROM customization_decal_files WHERE file_id IN (" + in + ")")
                    .params(uploads.toArray())
                    .query((rs, n) -> uploaded.put(rs.getObject("file_id", UUID.class),
                            new int[] {rs.getInt("width_px"), rs.getInt("height_px")}))
                    .list();
        }
        Map<String, int[]> stock = new HashMap<>();
        for (JsonNode item : contract.stockDecals()) {
            stock.put(item.path("stockId").asString(), new int[] {item.path("width").asInt(), item.path("height").asInt()});
        }
        return decal -> {
            JsonNode ref = decal.path("ref");
            if ("stock".equals(ref.path("kind").asString())) {
                return stock.get(ref.path("stockId").asString());
            }
            try {
                return uploaded.get(UUID.fromString(ref.path("fileId").asString()));
            } catch (IllegalArgumentException e) {
                return null;
            }
        };
    }

    /** 차종 bodyClass · 실제 차 모델 realModel(null 이면 차종 기본) 에 맞는가 */
    public ChassisFit.Fit check(JsonNode data, String bodyClass, String realModel) {
        return fit.fit(data, bodyClass, realModel, sizes(data));
    }

    public List<String> compatible(JsonNode data) {
        return fit.compatible(data, sizes(data));
    }

    /** "OPEN,KEI,..." (DB 열 값) */
    public String compatibleColumn(JsonNode data) {
        return String.join(",", compatible(data));
    }

    /** 맞지 않으면 409 CHASSIS_INCOMPATIBLE (realModel: 판정한 실제 차 모델 · 박스 영역이면 빠짐) */
    public void require(JsonNode data, Target target) {
        ChassisFit.Fit result = check(data, target.bodyClass(), target.realModel());
        if (result.ok()) {
            return;
        }
        ChassisFit.Problem p = result.problems().get(0);
        List<Object> details = new java.util.ArrayList<>(List.of("bodyClass", result.bodyClass(), "decalIndex", p.index(),
                "side", p.side(), "reason", p.reason(), "visibleRatio", p.ratio(), "problems", result.problems().size()));
        if (result.realModel() != null) {
            details.addAll(List.of("realModel", result.realModel()));
        }
        throw ApiV1Exception.detailed(ErrorCode.CHASSIS_INCOMPATIBLE, message(result), details.toArray());
    }

    /** "경차에는 스티커 2번이 창문에 가려져요 (외 1개)" */
    public static String message(ChassisFit.Fit result) {
        ChassisFit.Problem p = result.problems().get(0);
        String more = result.problems().size() > 1 ? " 외 " + (result.problems().size() - 1) + "개" : "";
        return CLASS_NAME.getOrDefault(result.bodyClass(), result.bodyClass()) + "에는 스티커 " + (p.index() + 1) + "번이 "
                + REASON_TEXT.getOrDefault(p.reason(), "가려져요") + more + ".";
    }

    /** 저장 기록에 남기는 성능 모델 (차종 · 등급 · 모델 코드) */
    public record ModelRef(String modelCode, String bodyClass, String gradeCode) {
    }

    /** 차의 지금 성능 모델: 차에 적힌 모델을 지금 주인이 가졌을 때만, 아니면 기본 모델(starter) */
    public ModelRef modelOf(UUID vehicleAssetId) {
        return db.sql("""
                SELECT m.model_code, m.body_class, m.grade_code
                  FROM vehicle_instances vi
                  JOIN owned_assets a ON a.id = vi.owned_asset_id
                  JOIN vehicle_models m ON m.model_code = vi.model_code
                 WHERE vi.owned_asset_id = ?
                   AND (m.starter OR EXISTS (SELECT 1 FROM player_vehicle_models p
                                              WHERE p.player_id = a.owner_player_id AND p.model_code = vi.model_code))
                """).param(vehicleAssetId)
                .query((rs, n) -> new ModelRef(rs.getString(1), rs.getString(2), rs.getString(3))).optional()
                .orElseGet(() -> db.sql("SELECT model_code, body_class, grade_code FROM vehicle_models WHERE starter LIMIT 1")
                        .query((rs, n) -> new ModelRef(rs.getString(1), rs.getString(2), rs.getString(3))).single());
    }

    /** 판정할 차: 차종 · 실제 차 모델 열쇠(성능 모델 appearance.realModel · 없으면 null = 차종 기본 모델) */
    public record Target(String bodyClass, String realModel) {
    }

    /** 차의 지금 차종 · 실제 차 모델: 차에 적힌 모델을 지금 주인이 가졌을 때만 그 모델 값, 아니면 OPEN 기본 */
    public Target targetOf(UUID vehicleAssetId) {
        return db.sql("""
                SELECT m.body_class, m.appearance_config ->> 'realModel'
                  FROM vehicle_instances vi
                  JOIN owned_assets a ON a.id = vi.owned_asset_id
                  JOIN vehicle_models m ON m.model_code = vi.model_code
                 WHERE vi.owned_asset_id = ?
                   AND (m.starter OR EXISTS (SELECT 1 FROM player_vehicle_models p
                                              WHERE p.player_id = a.owner_player_id AND p.model_code = vi.model_code))
                """).param(vehicleAssetId)
                .query((rs, n) -> new Target(ChassisFit.normalize(rs.getString(1)), rs.getString(2))).optional()
                .orElse(new Target("OPEN", null));
    }
}
