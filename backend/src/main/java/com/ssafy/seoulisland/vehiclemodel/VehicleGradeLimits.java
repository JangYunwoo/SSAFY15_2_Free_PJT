package com.ssafy.seoulisland.vehiclemodel;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 등급별 보유 한도: 차 (AI · 기본 차) 와 그린 탈것을 합쳐 등급마다 {@link #PER_GRADE} 대까지.
 *
 * <p>차의 등급 = 적용된 성능 모델의 등급. 모델이 없거나 주인이 그 모델을 가지고 있지 않으면 일반 (성능 계산과 같은 규칙).
 * 지운 차(BURNED) · 지운 그린 탈것 · 예전에 무료로 받은 기본 차(procedural_creator_player_id)는 세지 않는다
 * (기본 차는 이제 주지 않고 자동차 매장에서 산다 — 차고 목록에서도 뺀다). 이미 한도를 넘게 가진 사람의 차는 그대로 두고 새로 늘리는 것만 막는다.
 * 부르는 쪽이 플레이어 행을 먼저 잠가야 동시 요청이 한도를 함께 넘지 못한다.
 */
@Component
public class VehicleGradeLimits {
    public static final int PER_GRADE = 5;
    public static final String COMMON = "COMMON";

    private static final String GRADE_OF = """
        CASE WHEN m.model_code IS NOT NULL AND (m.starter OR EXISTS (
                 SELECT 1 FROM player_vehicle_models pm WHERE pm.player_id = %s AND pm.model_code = m.model_code))
             THEN m.grade_code ELSE 'COMMON' END
        """;

    private final JdbcClient db;

    public VehicleGradeLimits(JdbcClient db) {
        this.db = db;
    }

    /** 한도를 넘는 요청 — 부르는 쪽이 자기 오류 형식으로 바꿔 던진다 */
    public record Full(String grade, String gradeName, long count, int limit) {
        public String message() {
            return gradeName + " 등급 탈것은 " + limit + "대까지 가질 수 있어요. 안 타는 " + gradeName + " 탈것을 지운 뒤에 해 주세요.";
        }

        public Map<String, Object> details() {
            return Map.of("grade", grade, "gradeName", gradeName, "count", count, "limit", limit);
        }
    }

    /** 등급별 보유 대수 (없는 등급은 0) */
    public Map<String, Long> counts(UUID player) {
        return counts(player, null, null);
    }

    /**
     * 이 플레이어가 grade 탈것을 하나 더 가질 수 있는지. 등급을 바꾸는 경우 바뀌는 그 차(ignoreAsset · ignoreDrawn)는 빼고 센다.
     * 자리가 있으면 null.
     */
    public Full check(UUID player, String grade, UUID ignoreAsset, UUID ignoreDrawn) {
        String g = grade == null ? COMMON : grade;
        long count = counts(player, ignoreAsset, ignoreDrawn).getOrDefault(g, 0L);
        if (count < PER_GRADE) return null;
        String name = db.sql("SELECT display_name FROM vehicle_grades WHERE code = ?").param(g).query(String.class)
                .optional().orElse(g);
        return new Full(g, name, count, PER_GRADE);
    }

    /** 이 모델 코드를 이 플레이어 차에 적용했을 때의 등급 (모델 없음 · 안 가짐 → 일반) */
    public String gradeOf(UUID player, String modelCode) {
        if (modelCode == null) return COMMON;
        return db.sql("SELECT " + GRADE_OF.formatted("?") + " FROM vehicle_models m WHERE m.model_code = ?")
                .params(player, modelCode).query(String.class).optional().orElse(COMMON);
    }

    /** 차(owned asset)가 이 플레이어 것이 되었을 때의 등급 — 거래소 구매 */
    public String gradeOfVehicle(UUID player, UUID vehicleAsset) {
        String code = db.sql("SELECT model_code FROM vehicle_instances WHERE owned_asset_id = ?").param(vehicleAsset)
                .query(String.class).optional().orElse(null);
        return gradeOf(player, code);
    }

    private Map<String, Long> counts(UUID player, UUID ignoreAsset, UUID ignoreDrawn) {
        Map<String, Long> out = new LinkedHashMap<>();
        for (String g : new String[] {"COMMON", "PREMIUM", "ELITE"}) out.put(g, 0L);
        db.sql("""
            SELECT grade, count(*) AS n FROM (
              SELECT %s AS grade
              FROM owned_assets a JOIN vehicle_instances v ON v.owned_asset_id = a.id
                   LEFT JOIN vehicle_models m ON m.model_code = v.model_code
              WHERE a.owner_player_id = ? AND a.asset_type = 'VEHICLE' AND a.lifecycle_status <> 'BURNED'
                AND v.procedural_creator_player_id IS NULL
                AND a.id IS DISTINCT FROM CAST(? AS uuid)
              UNION ALL
              SELECT %s AS grade
              FROM drawn_vehicles d LEFT JOIN vehicle_models m ON m.model_code = d.model_code
              WHERE d.owner_player_id = ? AND d.deleted_at IS NULL AND d.vehicle_type = 'CAR' AND d.id IS DISTINCT FROM CAST(? AS uuid)
            ) t GROUP BY grade
            """.formatted(GRADE_OF.formatted("a.owner_player_id"), GRADE_OF.formatted("d.owner_player_id")))
                .params(player, ignoreAsset, player, ignoreDrawn)
                .query((rs, i) -> Map.entry(rs.getString("grade"), rs.getLong("n")))
                .list().forEach(e -> out.put(e.getKey(), e.getValue()));
        return out;
    }
}
