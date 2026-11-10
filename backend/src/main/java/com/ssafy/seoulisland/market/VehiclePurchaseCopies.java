package com.ssafy.seoulisland.market;

import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Snapshot a sale into a buyer-owned vehicle; never mutate the creator's original or selections. */
@Component
public class VehiclePurchaseCopies {
    private final JdbcClient db;
    public VehiclePurchaseCopies(JdbcClient db) { this.db = db; }

    @Transactional(propagation = Propagation.MANDATORY)
    public UUID create(UUID source, UUID buyer, UUID operation, boolean drawn) {
        UUID copy = UUID.randomUUID();
        db.sql("""
                INSERT INTO owned_assets(id,asset_type,template_item_id,creator_player_id,owner_player_id,lifecycle_status,tradable)
                SELECT ?,asset_type,template_item_id,creator_player_id,?,'ACTIVE',false FROM owned_assets WHERE id=?
                """).params(copy, buyer, source).update();
        if (drawn) {
            // Source images belong to the creator. The complete mesh/color snapshot is sufficient to render and drive a copy.
            // Do not share unique source-file references or their deletion/expiry lifecycle.
            db.sql("""
                    INSERT INTO drawn_vehicles(id,owner_player_id,name,generator_version,mesh_json,look_json,model_code,business_operation_id)
                    SELECT ?,?,name,generator_version,mesh_json,look_json,model_code,? FROM drawn_vehicles WHERE id=?
                    """).params(copy, buyer, operation, source).update();
        } else {
            db.sql("""
                    INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id,appearance_config_json,
                        appearance_revision,appearance_capability_json,appearance_kind,model_code)
                    SELECT ?,vehicle_template_id,appearance_config_json,appearance_revision,appearance_capability_json,
                        appearance_kind,model_code FROM vehicle_instances WHERE owned_asset_id=?
                    """).params(copy, source).update();
            // Permanent output files are immutable and may be referenced by multiple independent vehicles.
            db.sql("INSERT INTO asset_files(asset_id,uploaded_file_id,file_role) SELECT ?,uploaded_file_id,file_role FROM asset_files WHERE asset_id=?")
                    .params(copy, source).update();
            db.sql("""
                    INSERT INTO vehicle_durability(owned_asset_id,durability,races_since_wear)
                    SELECT ?,durability,races_since_wear FROM vehicle_durability WHERE owned_asset_id=?
                    """).params(copy, source).update();
        }
        return copy;
    }
}
