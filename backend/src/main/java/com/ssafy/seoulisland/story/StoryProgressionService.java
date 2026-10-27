package com.ssafy.seoulisland.story;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.customization.CustomizationStore;

@Service
public class StoryProgressionService {
    private static final String HASH = "0000000000000000000000000000000000000000000000000000000000000000";
    private final JdbcClient db;
    private final IslandPositions positions;
    private final StoryFeatureProperties features;
    private final CustomizationStore customization;

    public StoryProgressionService(JdbcClient db, IslandPositions positions, StoryFeatureProperties features,
            CustomizationStore customization) {
        this.db = db; this.positions = positions; this.features = features; this.customization = customization;
    }

    @Transactional
    public void metKimssafy(UUID playerId) {
        requireActive(playerId);
        if (!features.kimssafyTutorial()) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "김싸피 튜토리얼이 비활성화되어 있습니다.");
        requireNear(playerId, 0.5, -3, 14, "김싸피 근처에서 대화해야 합니다.");
        completeStep(playerId, 1, "MEET_KIMSSAFY", Map.of("npc", "rangi"));
        setStep(playerId, 1, "LEARN_CONTROLS");
    }

    @Transactional
    public void completedTutorial(UUID playerId) {
        requireActive(playerId);
        if (!features.kimssafyTutorial()) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "김싸피 튜토리얼이 비활성화되어 있습니다.");
        completeStep(playerId, 1, "LEARN_CONTROLS", Map.of("movement", true, "dialog", true, "map", true));
        setStep(playerId, 1, "DISCOVER_FIRST_PLACE");
        reconcile(playerId);
    }

    @Transactional
    public void issueLicense(UUID playerId) {
        requireActive(playerId);
        reconcile(playerId);
        int chapter = chapter(playerId);
        if (chapter != 3) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "운전면허 단계가 아닙니다.");
        requireNear(playerId, 54, -120, 12, "운전면허시험장을 방문해야 합니다.");
        db.sql("INSERT INTO player_driving_licenses(player_id) VALUES (?) ON CONFLICT(player_id) DO NOTHING")
                .param(playerId).update();
        completeStep(playerId, 3, "GET_DRIVING_LICENSE", Map.of("licenseType", "SEOUL_BASIC"));
        setStep(playerId, 3, "COMPLETE_FIRST_RACE");
    }

    @Transactional
    public void recordFailure(UUID playerId) {
        requireActive(playerId);
        incrementFailure(playerId);
    }

    public void recordFailureIfActive(UUID playerId) {
        if (!features.mainStory()) return;
        Boolean active = db.sql("SELECT EXISTS(SELECT 1 FROM main_story_progress WHERE player_id=? AND status='ACTIVE')")
                .param(playerId).query(Boolean.class).single();
        if (active) incrementFailure(playerId);
    }

    private void incrementFailure(UUID playerId) {
        db.sql("""
                UPDATE main_story_progress SET consecutive_failures=LEAST(32767,consecutive_failures+1),
                  assist_level=CASE WHEN consecutive_failures+1>=3 THEN 2 WHEN consecutive_failures+1>=2 THEN 1 ELSE 0 END,
                  updated_at=now() WHERE player_id=? AND status='ACTIVE'
                """).param(playerId).update();
    }

    /** Called only after the racing service has persisted a server-validated non-DNF result. */
    @Transactional
    public void completedValidatedRace(UUID playerId, UUID raceId) {
        if (!features.mainStory()) return;
        Boolean eligible = db.sql("""
                SELECT EXISTS(SELECT 1 FROM main_story_progress p JOIN player_driving_licenses l USING(player_id)
                  WHERE p.player_id=? AND p.status='ACTIVE' AND p.current_chapter=3)
                """).param(playerId).query(Boolean.class).single();
        if (!eligible) return;
        completeStep(playerId, 3, "COMPLETE_FIRST_RACE", Map.of("raceId", raceId.toString()));
        UUID vehicle = features.firstVehicleReward() ? grantStarterVehicle(playerId) : null;
        rewardTreasure(playerId, 3, "SEOUL_TREASURE_3");
        completeStep(playerId, 3, "RECEIVE_FIRST_VEHICLE", vehicle == null
                ? Map.of("rewardDisabled", true) : Map.of("ownedAssetId", vehicle.toString()));
        db.sql("""
                UPDATE main_story_progress SET current_chapter=4,current_step='BUY_FIRST_HOME',
                  consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter=3
                """).param(playerId).update();
    }

    @Transactional
    public void reconcile(UUID playerId) {
        if (!features.mainStory()) return;
        Progress p = progress(playerId);
        if (p == null || !"ACTIVE".equals(p.status())) return;
        if (p.chapter() == 1 && hasStep(playerId, "MEET_KIMSSAFY") && hasStep(playerId, "LEARN_CONTROLS")
                && discoveredBeyondStart(playerId)) {
            completeStep(playerId, 1, "DISCOVER_FIRST_PLACE", Map.of("source", "VISIT"));
            rewardTreasure(playerId, 1, "SEOUL_TREASURE_1");
            db.sql("UPDATE main_story_progress SET current_chapter=2,current_step='EARN_FIRST_BELL',updated_at=now() WHERE player_id=? AND current_chapter=1")
                    .param(playerId).update();
            p = progress(playerId);
        }
        if (p != null && p.chapter() == 2 && earnedBell(playerId, p.startedAt()) && discoveryCount(playerId) >= 3) {
            completeStep(playerId, 2, "EARN_FIRST_BELL", Map.of("verifiedBy", "coin_transactions"));
            rewardTreasure(playerId, 2, "SEOUL_TREASURE_2");
            db.sql("UPDATE main_story_progress SET current_chapter=3,current_step='GET_DRIVING_LICENSE',updated_at=now() WHERE player_id=? AND current_chapter=2")
                    .param(playerId).update();
        }
    }

    private UUID grantStarterVehicle(UUID playerId) {
        UUID existing = db.sql("SELECT owned_asset_id FROM main_story_reward_claims WHERE player_id=? AND reward_code='FIRST_USED_CAR'")
                .param(playerId).query(UUID.class).optional().orElse(null);
        if (existing != null) return existing;
        UUID operation = operation(playerId, "FIRST_USED_CAR");
        UUID asset = UUID.randomUUID();
        UUID item = db.sql("SELECT id FROM item_definitions WHERE code='VEHICLE_TEMPLATE_SEOUL_CAR'").query(UUID.class).single();
        UUID template = db.sql("SELECT id FROM vehicle_templates WHERE code='seoul-car' AND status='ACTIVE' ORDER BY version DESC LIMIT 1")
                .query(UUID.class).single();
        db.sql("INSERT INTO owned_assets(id,asset_type,template_item_id,creator_player_id,owner_player_id,lifecycle_status,tradable) VALUES (?,'VEHICLE',?,?,?,'ACTIVE',false)")
                .params(asset, item, playerId, playerId).update();
        db.sql("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id,appearance_config_json,appearance_kind) VALUES (?,?,CAST(? AS jsonb),'PROCEDURAL')")
                .params(asset, template, "{\"condition\":\"USED\",\"storyReward\":true}").update();
        UUID preset = customization.insertDefaultPreset(asset, playerId, "seoul-car", 1);
        customization.setActive(asset, preset);
        db.sql("INSERT INTO asset_transfers(asset_id,to_player_id,transfer_type,business_operation_id) VALUES (?,?,'CREATE',?)")
                .params(asset, playerId, operation).update();
        db.sql("INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,owned_asset_id,business_operation_id) VALUES (?,'FIRST_USED_CAR','VEHICLE',?,?)")
                .params(playerId, asset, operation).update();
        commit(operation, Map.of("ownedAssetId", asset.toString()));
        return asset;
    }

    private void rewardTreasure(UUID playerId, int chapter, String code) {
        if (!features.treasureCollection()) return;
        if (db.sql("SELECT EXISTS(SELECT 1 FROM player_treasures WHERE player_id=? AND treasure_code=?)")
                .params(playerId, code).query(Boolean.class).single()) return;
        UUID operation = operation(playerId, code);
        db.sql("INSERT INTO player_treasures(player_id,treasure_code,story_chapter,business_operation_id) VALUES (?,?,?,?) ON CONFLICT DO NOTHING")
                .params(playerId, code, chapter, operation).update();
        db.sql("INSERT INTO main_story_reward_claims(player_id,reward_code,reward_type,business_operation_id) VALUES (?,?,'TREASURE',?) ON CONFLICT(player_id,reward_code) DO NOTHING")
                .params(playerId, code, operation).update();
        commit(operation, Map.of("treasureCode", code));
    }

    private UUID operation(UUID playerId, String key) {
        UUID existing = db.sql("SELECT id FROM business_operations WHERE actor_player_id=? AND operation_type='MAIN_STORY_REWARD' AND idempotency_key=?")
                .params(playerId, key).query(UUID.class).optional().orElse(null);
        if (existing != null) return existing;
        UUID id = UUID.randomUUID();
        db.sql("INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash) VALUES (?,?,'MAIN_STORY_REWARD',?,?)")
                .params(id, playerId, key, HASH).update();
        return id;
    }

    private void commit(UUID operation, Map<String, ?> body) {
        String json = body.entrySet().stream().map(e -> "\"" + e.getKey() + "\":\"" + e.getValue() + "\"")
                .reduce((a, b) -> a + "," + b).map(s -> "{" + s + "}").orElse("{}");
        db.sql("UPDATE business_operations SET status='COMMITTED',response_status=200,response_body_json=CAST(? AS jsonb),completed_at=now() WHERE id=?")
                .params(json, operation).update();
    }

    private void completeStep(UUID playerId, int chapter, String code, Map<String, ?> evidence) {
        String json = evidence.entrySet().stream().map(e -> "\"" + e.getKey() + "\":\"" + e.getValue() + "\"")
                .reduce((a, b) -> a + "," + b).map(s -> "{" + s + "}").orElse("{}");
        db.sql("""
                INSERT INTO main_story_step_completions(player_id,story_version,chapter,step_code,evidence_json)
                VALUES (?,1,?,?,CAST(? AS jsonb)) ON CONFLICT(player_id,story_version,step_code) DO NOTHING
                """).params(playerId, chapter, code, json).update();
    }

    private void setStep(UUID playerId, int chapter, String step) {
        db.sql("UPDATE main_story_progress SET current_chapter=?,current_step=?,consecutive_failures=0,assist_level=0,updated_at=now() WHERE player_id=? AND current_chapter<=?")
                .params(chapter, step, playerId, chapter).update();
    }
    private boolean hasStep(UUID id, String step) { return db.sql("SELECT EXISTS(SELECT 1 FROM main_story_step_completions WHERE player_id=? AND step_code=?)").params(id, step).query(Boolean.class).single(); }
    private boolean discoveredBeyondStart(UUID id) { return db.sql("SELECT EXISTS(SELECT 1 FROM player_place_discoveries WHERE player_id=? AND place_code<>'gwanghwamun')").param(id).query(Boolean.class).single(); }
    private long discoveryCount(UUID id) { return db.sql("SELECT count(*) FROM player_place_discoveries WHERE player_id=?").param(id).query(Long.class).single(); }
    private boolean earnedBell(UUID id, Instant since) { return db.sql("SELECT EXISTS(SELECT 1 FROM coin_transactions WHERE player_id=? AND amount>0 AND created_at>=? AND reason_type IN ('QUEST_REWARD','GAME_REWARD','FISH_SALE','PROPERTY_INCOME','CREATOR_ROYALTY'))").params(id, since).query(Boolean.class).single(); }
    private int chapter(UUID id) { return db.sql("SELECT current_chapter FROM main_story_progress WHERE player_id=?").param(id).query(Integer.class).single(); }
    private Progress progress(UUID id) { return db.sql("SELECT current_chapter,status,started_at FROM main_story_progress WHERE player_id=? FOR UPDATE").param(id).query((rs,n)->new Progress(rs.getInt(1),rs.getString(2),rs.getTimestamp(3).toInstant())).optional().orElse(null); }
    private void requireActive(UUID id) { if (!features.mainStory() || progress(id) == null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "활성 메인 스토리가 없습니다."); }
    private void requireNear(UUID id, double x, double z, double radius, String message) { double[] at=positions.outdoorPositionOf(id); if(at==null||Math.hypot(at[0]-x,at[1]-z)>radius) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION,message); }
    private record Progress(int chapter, String status, Instant startedAt) {}
}
