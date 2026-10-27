package com.ssafy.seoulisland.onboarding;

import static com.ssafy.seoulisland.onboarding.OnboardingDtos.Status.*;
import static com.ssafy.seoulisland.onboarding.OnboardingDtos.Step.*;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Action;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Evidence;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Snapshot;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Status;
import com.ssafy.seoulisland.onboarding.OnboardingDtos.Step;

@Service
public class OnboardingService {
    private static final List<String> ACTIVE_JOBS = List.of("QUEUED", "PREPROCESSING", "GENERATING", "STYLING", "OPTIMIZING", "VALIDATING");
    private final JdbcClient db;
    public OnboardingService(JdbcClient db) { this.db = db; }

    record Row(String control, Instant started, Instant completed, UUID race, UUID completedAsset) {}
    record Job(UUID id, String status, int progress, UUID asset, boolean validated) {}
    record Equipped(UUID asset, UUID world, Instant at) {}

    @Transactional
    public Snapshot get(UUID playerId) {
        ensure(playerId);
        return snapshot(playerId, row(playerId, false));
    }

    @Transactional
    public Snapshot start(UUID playerId) {
        ensure(playerId);
        Row r = row(playerId, true);
        if (r.completed() != null) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "완료한 안내는 다시 시작을 이용해 주세요.");
        if (!"ACTIVE".equals(r.control())) db.sql("UPDATE player_onboarding SET control_state='ACTIVE', started_at=now(), completed_at=NULL, completed_race_id=NULL, completed_vehicle_asset_id=NULL, updated_at=now() WHERE player_id=?").param(playerId).update();
        return snapshot(playerId, row(playerId, false));
    }

    @Transactional
    public Snapshot skip(UUID playerId) {
        ensure(playerId); row(playerId, true);
        db.sql("UPDATE player_onboarding SET control_state='SKIPPED', started_at=COALESCE(started_at,now()), updated_at=now() WHERE player_id=? AND completed_at IS NULL").param(playerId).update();
        return snapshot(playerId, row(playerId, false));
    }

    @Transactional
    public Snapshot restart(UUID playerId) {
        ensure(playerId); row(playerId, true);
        db.sql("UPDATE player_onboarding SET control_state='ACTIVE', started_at=now(), completed_at=NULL, completed_race_id=NULL, completed_vehicle_asset_id=NULL, updated_at=now() WHERE player_id=?").param(playerId).update();
        return snapshot(playerId, row(playerId, false));
    }

    /** Called only after RacingLeagueService has inserted a validated result, in its transaction. */
    public void completeAfterValidatedRace(UUID playerId, UUID raceId, Instant raceCreatedAt) {
        Row r = rowOptional(playerId, true);
        if (r == null || !"ACTIVE".equals(r.control()) || r.completed() != null) return;
        var result = db.sql("SELECT dnf, mode, created_at FROM racing_results WHERE player_id=? AND race_id=?")
                .params(playerId, raceId).query((rs, n) -> new Object[] { rs.getBoolean(1), rs.getString(2), rs.getTimestamp(3).toInstant() }).optional();
        if (result.isEmpty() || (boolean) result.get()[0] || !List.of("record", "ranked").contains(result.get()[1])) return;
        Equipped equipped = equipped(playerId, r.started());
        if (equipped == null || raceCreatedAt.isBefore(equipped.at())) return;
        db.sql("UPDATE player_onboarding SET completed_at=?, completed_race_id=?, completed_vehicle_asset_id=?, updated_at=now() WHERE player_id=? AND control_state='ACTIVE' AND completed_at IS NULL")
                .params(Timestamp.from(raceCreatedAt), raceId, equipped.asset(), playerId).update();
    }

    private void ensure(UUID playerId) {
        db.sql("INSERT INTO player_onboarding(player_id,version,control_state) VALUES (?,1,'NOT_STARTED') ON CONFLICT(player_id) DO NOTHING").param(playerId).update();
    }
    private Row row(UUID id, boolean lock) { return db.sql("SELECT control_state,started_at,completed_at,completed_race_id,completed_vehicle_asset_id FROM player_onboarding WHERE player_id=?" + (lock ? " FOR UPDATE" : ""))
            .param(id).query((rs,n) -> new Row(rs.getString(1), instant(rs.getTimestamp(2)), instant(rs.getTimestamp(3)), rs.getObject(4,UUID.class), rs.getObject(5,UUID.class))).single(); }
    private Row rowOptional(UUID id, boolean lock) { return db.sql("SELECT control_state,started_at,completed_at,completed_race_id,completed_vehicle_asset_id FROM player_onboarding WHERE player_id=?" + (lock ? " FOR UPDATE" : ""))
            .param(id).query((rs,n) -> new Row(rs.getString(1), instant(rs.getTimestamp(2)), instant(rs.getTimestamp(3)), rs.getObject(4,UUID.class), rs.getObject(5,UUID.class))).optional().orElse(null); }

    private Snapshot snapshot(UUID playerId, Row r) {
        if (r.completed() != null) return new Snapshot(1, Status.COMPLETED, OnboardingDtos.Step.COMPLETED, r.started(), r.completed(), new Evidence(null,null,null,r.completedAsset(),null,null,r.race()), List.of(Action.RESTART));
        Status status = Status.valueOf(r.control());
        if (status == NOT_STARTED) return new Snapshot(1,status,MEET_KIMSSAFY,null,null,empty(),List.of(Action.START,Action.SKIP));
        if (status == SKIPPED) return new Snapshot(1,status,MEET_KIMSSAFY,r.started(),null,empty(),List.of(Action.RESTART));
        Job job = job(playerId, r.started());
        if (job == null) return active(r, CREATE_VEHICLE, empty(), Action.OPEN_GARAGE, Action.SKIP);
        Evidence base = new Evidence(job.id(),job.status(),job.progress(),job.asset(),null,null,null);
        if (ACTIVE_JOBS.contains(job.status())) return active(r,WAIT_GENERATION,base,Action.OPEN_GARAGE,Action.SKIP);
        if (List.of("FAILED","TIMEOUT","CANCELLED").contains(job.status())) return active(r,OnboardingDtos.Step.RETRY_GENERATION,base,Action.RETRY_GENERATION,Action.OPEN_GARAGE,Action.SKIP);
        if ("SUCCEEDED".equals(job.status()) && !job.validated()) return active(r,OnboardingDtos.Step.RETRY_GENERATION,base,Action.RETRY_GENERATION,Action.OPEN_GARAGE,Action.SKIP);
        if (job.asset() == null) return active(r,OnboardingDtos.Step.SAVE_VEHICLE,base,Action.SAVE_VEHICLE,Action.SKIP);
        Equipped e = equippedAsset(playerId, job.asset(), r.started());
        if (e == null) return active(r,OnboardingDtos.Step.EQUIP_VEHICLE,base,Action.EQUIP_VEHICLE,Action.SKIP);
        return active(r,COMPLETE_RACE,new Evidence(job.id(),job.status(),job.progress(),job.asset(),e.world(),e.at(),null),Action.OPEN_RACING_CENTER,Action.SKIP);
    }
    private Snapshot active(Row r, Step step, Evidence e, Action... actions) { return new Snapshot(1,ACTIVE,step,r.started(),null,e,List.of(actions)); }
    private Evidence empty() { return new Evidence(null,null,null,null,null,null,null); }

    private Job job(UUID playerId, Instant since) {
        return db.sql("""
            SELECT j.id,j.status,j.progress_percent,oa.id,(a.id IS NOT NULL)
            FROM generation_jobs j
            LEFT JOIN generation_artifacts a ON a.generation_job_id=j.id AND a.validation_status='PASSED'
            LEFT JOIN generated_assets ga ON ga.generation_job_id=j.id
            LEFT JOIN owned_assets oa ON oa.id=ga.owned_asset_id AND oa.owner_player_id=j.requester_player_id AND oa.asset_type='VEHICLE' AND oa.lifecycle_status='ACTIVE'
            WHERE j.requester_player_id=? AND j.job_type='IMAGE_TO_VEHICLE' AND j.created_at>=?
            ORDER BY (oa.id IS NOT NULL) DESC, (j.status='SUCCEEDED' AND a.id IS NOT NULL) DESC,
              (j.status IN ('QUEUED','PREPROCESSING','GENERATING','STYLING','OPTIMIZING','VALIDATING')) DESC, j.created_at DESC,j.id DESC LIMIT 1
            """).params(playerId, Timestamp.from(since)).query((rs,n) -> new Job(rs.getObject(1,UUID.class),rs.getString(2),rs.getInt(3),rs.getObject(4,UUID.class),rs.getBoolean(5))).optional().orElse(null);
    }
    private Equipped equipped(UUID playerId, Instant since) {
        return db.sql("""
            SELECT s.vehicle_asset_id,s.world_id,s.updated_at FROM player_vehicle_selections s
            JOIN worlds w ON w.id=s.world_id AND w.code='seoul-island'
            JOIN generated_assets ga ON ga.owned_asset_id=s.vehicle_asset_id
            JOIN generation_jobs j ON j.id=ga.generation_job_id AND j.requester_player_id=? AND j.created_at>=? AND j.status='SUCCEEDED'
            JOIN generation_artifacts a ON a.id=ga.generation_artifact_id AND a.generation_job_id=j.id AND a.validation_status='PASSED'
            JOIN owned_assets oa ON oa.id=s.vehicle_asset_id AND oa.owner_player_id=? AND oa.asset_type='VEHICLE' AND oa.lifecycle_status='ACTIVE'
            WHERE s.player_id=? AND s.updated_at>=? ORDER BY j.created_at DESC LIMIT 1
            """).params(playerId,Timestamp.from(since),playerId,playerId,Timestamp.from(since)).query((rs,n)->new Equipped(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getTimestamp(3).toInstant())).optional().orElse(null);
    }
    private Equipped equippedAsset(UUID playerId, UUID asset, Instant since) {
        return db.sql("SELECT s.vehicle_asset_id,s.world_id,s.updated_at FROM player_vehicle_selections s JOIN worlds w ON w.id=s.world_id AND w.code='seoul-island' WHERE s.player_id=? AND s.vehicle_asset_id=? AND s.updated_at>=?")
                .params(playerId,asset,Timestamp.from(since)).query((rs,n)->new Equipped(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getTimestamp(3).toInstant())).optional().orElse(null);
    }
    private static Instant instant(Timestamp value) { return value == null ? null : value.toInstant(); }
}
