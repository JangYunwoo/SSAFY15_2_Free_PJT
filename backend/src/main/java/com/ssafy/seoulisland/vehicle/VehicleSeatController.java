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
    private final VehicleSeatChat chat;
    private final tools.jackson.databind.ObjectMapper json;
    private final VehicleQualityWarnings quality;

    public VehicleSeatController(VehicleAppearanceService service, VehicleSeatAccess access, JdbcClient db, VehicleSeatChat chat, tools.jackson.databind.ObjectMapper json, VehicleQualityWarnings quality) {
        this.service = service;
        this.access = access;
        this.db = db;
        this.chat = chat;
        this.json = json;
        this.quality = quality;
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
        return Map.of("enabled", enabled, "chatEnabled", enabled && chat.enabled(), "assetIds", ids);
    }

    @PostMapping(value="/{id}/seat/interpret", consumes="application/json")
    public Map<String,Object> interpret(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        return chat.interpret(me.playerId(), id, readBody(request));
    }

    private JsonNode readBody(jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        byte[] bytes = request.getInputStream().readNBytes(8193);
        if (bytes.length > 8192) throw VehicleSeatCommand.invalid();
        JsonNode body;
        try { body=json.reader().with(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(bytes); }
        catch(RuntimeException e) { throw VehicleSeatCommand.invalid(); }
        return body;
    }

    @GetMapping("/{id}/seat")
    public Map<String, Object> read(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id) {
        var state = service.readSeat(me.playerId(), id);
        return view(me.playerId(),id,state);
    }

    private Map<String,Object> view(UUID player,UUID id,VehicleAppearanceService.AppearanceState state) {
        return Map.of("vehicleAssetId", id, "appearanceRevision", state.appearanceRevision(),
                "appearance", state.appearance().view(), "chatEnabled", chat.enabled(), "qualityEnabled", quality.allows(player),
                "appearanceEnabled",service.appearanceEnabled(),"appearanceCapability",service.editCapability(player,id).view());
    }

    @PutMapping("/{id}/seat")
    public Map<String, Object> save(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        var state = service.saveSeat(me.playerId(), id, readBody(request));
        return view(me.playerId(),id,state);
    }
}
