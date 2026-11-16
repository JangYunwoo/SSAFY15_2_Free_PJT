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
    private final VehicleResultDraft drafts;

    public VehicleSeatController(VehicleAppearanceService service, VehicleSeatAccess access, JdbcClient db, VehicleSeatChat chat, tools.jackson.databind.ObjectMapper json, VehicleQualityWarnings quality, VehicleResultDraft drafts) {
        this.drafts = drafts;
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
        // resultEditEnabled: 생성 결과 화면에서 저장 전 편집 (1116 기능 2). 꺼지면 예전 결과 화면
        return Map.of("enabled", enabled, "chatEnabled", enabled && chat.enabled(), "assetIds", ids,
                "resultEditEnabled", enabled && service.resultEditEnabled(), "appearanceEnabled", enabled && service.appearanceEnabled());
    }

    /** 저장 전 생성 결과를 결과 화면에서 편집할 수 있는지와 편집 능력. 대상이 아니면 403/404/400 → 예전 결과 화면 */
    @GetMapping("/drafts/{jobId}/seat-editor")
    public Map<String,Object> draftEditor(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId) {
        var capability = drafts.capability(me.playerId(), jobId);
        return Map.of("jobId", jobId, "chatEnabled", chat.enabled(), "appearanceEnabled", service.appearanceEnabled(),
                "appearanceCapability", capability.view(), "partsEnabled", service.presetEnabled());
    }

    /** 저장 전 생성 결과의 착석 · 외형 채팅 해석. 내 작업 · 성공 · AI v2 · 검사 통과만. 아무것도 저장하지 않는다 */
    @PostMapping(value="/drafts/{jobId}/seat/interpret", consumes="application/json")
    public Map<String,Object> interpretDraft(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID jobId, jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        return chat.interpretDraft(me.playerId(), jobId, readBody(request), drafts);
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
                "appearanceEnabled",service.appearanceEnabled(),"appearanceCapability",service.editCapability(player,id).view(),
                "partsEnabled",service.presetEnabled());
    }

    @PutMapping("/{id}/seat")
    public Map<String, Object> save(@CurrentPlayer PlayerPrincipal me, @PathVariable UUID id, jakarta.servlet.http.HttpServletRequest request) throws java.io.IOException {
        var state = service.saveSeat(me.playerId(), id, readBody(request));
        return view(me.playerId(),id,state);
    }
}
