package com.ssafy.seoulisland.vehicle;

import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.CurrentPlayer;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/me/vehicles")
public class VehicleSeatController {
    private final VehicleAppearanceService service;
    private final VehicleSeatAccess access;
    private final JdbcClient db;

    public VehicleSeatController(VehicleAppearanceService service, VehicleSeatAccess access, JdbcClient db) {
        this.service = service;
        this.access = access;
        this.db = db;
    }

    @GetMapping("/seat-editor")
    public Map<String, Object> options(@CurrentPlayer PlayerPrincipal me) {
        boolean enabled = access.allows(me.playerId());
        var ids = enabled ? db.sql("""
                SELECT ga.owned_asset_id FROM generated_assets ga
                JOIN generation_jobs gj ON gj.id = ga.generation_job_id
                JOIN owned_assets oa ON oa.id = ga.owned_asset_id
                WHERE oa.owner_player_id = ? AND oa.lifecycle_status = 'ACTIVE'
                AND oa.asset_type = 'VEHICLE' AND ga.disabled_at IS NULL
                AND gj.generation_mode IN ('GAME_DESIGN', 'REALISTIC_PHOTO')
                """).param(me.playerId()).query(UUID.class).list() : java.util.List.of();
        return Map.of("enabled", enabled, "assetIds", ids);
    }

    @GetMapping("/{id}/seat")
    public Map<String, Object> read(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        var state = service.readSeat(me.playerId(), id);
        return Map.of("vehicleAssetId", id, "appearanceRevision", state.appearanceRevision(),
                "appearance", state.appearance().view());
    }

    @PutMapping("/{id}/seat")
    public Map<String, Object> save(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, @RequestBody JsonNode body) {
        var state = service.saveSeat(me.playerId(), id, body);
        return Map.of("vehicleAssetId", id, "appearanceRevision", state.appearanceRevision(),
                "appearance", state.appearance().view());
    }
}
