package com.ssafy.seoulisland.vehicle;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import com.ssafy.seoulisland.identity.auth.*;
import com.ssafy.seoulisland.generation.GenerationMode;
import com.ssafy.seoulisland.global.error.ApiV1Exception;

@RestController
@RequestMapping("/api/v1/me/vehicles")
public class VehicleQualityController {
    private final VehicleQualityWarnings quality;
    private final JdbcClient db;
    public VehicleQualityController(VehicleQualityWarnings quality, JdbcClient db) { this.quality=quality;this.db=db; }

    @GetMapping("/{id}/quality")
    public Map<String,Object> read(@CurrentPlayer PlayerPrincipal me,@PathVariable UUID id) {
        if (!quality.allows(me.playerId())) return Map.of("enabled",false);
        return db.sql("""
            SELECT a.validation_status,a.validation_report_json::text AS report,j.generation_mode,
                   vi.appearance_config_json::text AS appearance,vi.appearance_revision,a.model_file_id
            FROM owned_assets oa JOIN generated_assets ga ON ga.owned_asset_id=oa.id
            JOIN generation_artifacts a ON a.id=ga.generation_artifact_id
            JOIN generation_jobs j ON j.id=ga.generation_job_id
            JOIN vehicle_instances vi ON vi.owned_asset_id=oa.id
            WHERE oa.id=? AND oa.owner_player_id=? AND oa.asset_type='VEHICLE'
              AND oa.lifecycle_status='ACTIVE' AND ga.disabled_at IS NULL
            """).param(id).param(me.playerId()).query((rs,row)->{
                GenerationMode mode;
                try { mode=GenerationMode.valueOf(rs.getString("generation_mode")); } catch(RuntimeException ignored) { mode=null; }
                return Map.<String,Object>of("enabled",true,"vehicleAssetId",id,"technicalStatus",rs.getString("validation_status"),
                    "dimensions",quality.stored(rs.getString("report"),mode),"seat",quality.seat(rs.getString("appearance"),mode),
                    "visual",quality.visual(rs.getString("appearance"),mode),
                    "inspectionTarget",Map.of("source","ORIGINAL_GLB","modelFileId",rs.getObject("model_file_id",UUID.class),"appearanceRevision",rs.getLong("appearance_revision")));
            }).optional().orElseThrow(ApiV1Exception::notFound);
    }
}
