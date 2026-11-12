package com.ssafy.seoulisland.boat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ssafy.seoulisland.admin.AdminGuard;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.property.AquariumRules;

/**
 * 관리자: 보트 · 수족관 관측 (읽기 전용). {@code GET /api/v1/admin/fishing/boat-aquarium}
 * 만든 보트 수 · 띄운 보트 수 · 탄 사람 · 놓인 수족관 · 수족관 물고기 · 24시간 실패/중복 요청 (동작 · 코드별) · 최근 기록.
 */
@RestController
@RequestMapping("/api/v1/admin/fishing/boat-aquarium")
public class BoatAquariumAdminController {
    private final JdbcClient db;
    private final AdminGuard guard;

    public BoatAquariumAdminController(JdbcClient db, AdminGuard guard) {
        this.db = db;
        this.guard = guard;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public Map<String, Object> overview(@CurrentPlayer PlayerPrincipal me) {
        guard.require(me.accountId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("boatsDrawn", count("SELECT count(*) FROM drawn_vehicles WHERE vehicle_type = 'BOAT' AND deleted_at IS NULL"));
        out.put("boatOwners", count("SELECT count(DISTINCT owner_player_id) FROM drawn_vehicles WHERE vehicle_type = 'BOAT' AND deleted_at IS NULL"));
        out.put("boatsLaunched", count("SELECT count(*) FROM player_active_boats"));
        out.put("boatsAboard", count("SELECT count(*) FROM player_active_boats WHERE aboard"));
        String aquariumCodes = String.join(",", AquariumRules.CAPACITY.keySet().stream().sorted().map(c -> "'" + c + "'").toList());
        out.put("aquariumsPlaced", count("SELECT count(*) FROM placed_assets WHERE item_code IN (" + aquariumCodes + ")"));
        out.put("aquariumHomes", count("SELECT count(DISTINCT space_id) FROM placed_assets WHERE item_code IN (" + aquariumCodes + ")"));
        out.put("fishInAquariums", count("SELECT count(*) FROM sea_fish_catches WHERE aquarium_space_id IS NOT NULL AND status IN ('AQUARIUM','SOLD')"));
        out.put("events24h", db.sql("""
            SELECT action, outcome, COALESCE(code, '') AS code, count(*) AS n FROM boat_aquarium_events
            WHERE created_at > now() - interval '24 hours' GROUP BY 1, 2, 3 ORDER BY n DESC, 1, 2, 3 LIMIT 50
            """).query((rs, i) -> Map.of("action", rs.getString("action"), "outcome", rs.getString("outcome"),
                    "code", rs.getString("code"), "count", rs.getLong("n"))).list());
        List<Map<String, Object>> recent = db.sql("""
            SELECT e.created_at, e.action, e.outcome, COALESCE(e.code, '') AS code, COALESCE(p.nickname, '') AS nickname
            FROM boat_aquarium_events e LEFT JOIN players p ON p.id = e.player_id
            ORDER BY e.created_at DESC, e.id DESC LIMIT 30
            """).query((rs, i) -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("at", rs.getTimestamp("created_at").toInstant());
                m.put("action", rs.getString("action"));
                m.put("outcome", rs.getString("outcome"));
                m.put("code", rs.getString("code"));
                m.put("nickname", rs.getString("nickname"));
                return m;
            }).list();
        out.put("recent", recent);
        return out;
    }

    private long count(String sql) { return db.sql(sql).query(Long.class).single(); }
}
