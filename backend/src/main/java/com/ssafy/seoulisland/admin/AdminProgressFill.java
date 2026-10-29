package com.ssafy.seoulisland.admin;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.racing.league.RacingRewardService;

/**
 * 관리자가 로그인할 때마다 게임 진행을 "다 깬 상태" 로 채운다 (V20261028002427__operator_accounts.sql 을 로그인마다).
 *
 * <ul>
 * <li>메인 스토리 완료 (6단계 완료 화면은 본 것으로) · 공개된 퀘스트 전부 받은 것으로 — 원래 보상 냥은 다시 주지 않는다
 * <li>레이싱 경험치 5단계(200) · 학습 경험치 2000
 * <li>레이싱 승급 보상 전부: 다이아 F1 차(차고에서 고르는 지급 차량) · 다이아 칭호 · 슈트 · 트로피 (냥 없이)
 * <li>쓸 수 있는 성능 모델 전부 (F1 은 지급 차량으로만 타므로 뺀다)
 * </ul>
 * 모두 멱등이라 여러 번 불러도 한 번 채운 것과 같다. 로그인 트랜잭션이 끝난 뒤 따로 돌리고, 실패해도 로그인은 막지 않는다.
 */
@Service
public class AdminProgressFill {

    private static final Logger log = LoggerFactory.getLogger(AdminProgressFill.class);
    static final int RACING_XP = 200;
    static final int DEVELOPMENT_XP = 2000;

    private final JdbcClient db;
    private final AdminGuard admins;
    private final RacingRewardService racingRewards;
    private final TransactionTemplate tx;

    public AdminProgressFill(JdbcClient db, AdminGuard admins, RacingRewardService racingRewards,
            PlatformTransactionManager txManager) {
        this.db = db;
        this.admins = admins;
        this.racingRewards = racingRewards;
        this.tx = new TransactionTemplate(txManager);
    }

    /** 로그인 직후: 활성 관리자면 채운다. 오류는 로그만 남긴다. */
    public void afterLogin(UUID playerId) {
        try {
            if (!admins.isActiveAdminPlayer(playerId)) return;
            tx.executeWithoutResult(status -> fill(playerId));
        } catch (RuntimeException e) {
            log.warn("event=admin_progress_fill_failed player={} error={}", playerId, e.toString());
        }
    }

    void fill(UUID player) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        mainStory(player);
        quests(player);
        db.sql("""
                INSERT INTO development_xp_accounts(player_id,total_xp,updated_at) VALUES (?,?,now())
                ON CONFLICT(player_id) DO UPDATE SET total_xp=GREATEST(development_xp_accounts.total_xp,EXCLUDED.total_xp),updated_at=now()
                """).params(player, DEVELOPMENT_XP).update();
        db.sql("""
                INSERT INTO racing_xp(player_id,xp,races,wins,updated_at) VALUES (?,?,0,0,now())
                ON CONFLICT(player_id) DO UPDATE SET xp=GREATEST(racing_xp.xp,EXCLUDED.xp),updated_at=now()
                """).params(player, RACING_XP).update();
        racingRewards.grantAllPromotions(player);
        vehicleModels(player);
    }

    private void mainStory(UUID player) {
        db.sql("""
                INSERT INTO main_story_progress(player_id,story_version,enrollment_type,status,current_chapter,max_reached_chapter,current_step,completed_at,updated_at)
                VALUES (?,1,'OPT_IN','COMPLETED',6,6,'COMPLETED',now(),now())
                ON CONFLICT(player_id) DO UPDATE SET status='COMPLETED',current_chapter=6,max_reached_chapter=6,current_step='COMPLETED',
                  consecutive_failures=0,assist_level=0,completed_at=COALESCE(main_story_progress.completed_at,now()),updated_at=now()
                 WHERE main_story_progress.status<>'COMPLETED'
                """).param(player).update();
        // 단계 완료 축하 화면이 로그인마다 여섯 번 뜨지 않게
        db.sql("""
                INSERT INTO main_story_completion_acknowledgements(player_id,story_version,chapter)
                SELECT m.player_id,m.story_version,c FROM main_story_progress m CROSS JOIN generate_series(1,6) c
                 WHERE m.player_id=? ON CONFLICT DO NOTHING
                """).param(player).update();
    }

    private void quests(UUID player) {
        db.sql("""
                UPDATE quest_runs SET status='CLAIMED',current_count=target_count,claimed_at=COALESCE(claimed_at,now())
                 WHERE player_id=? AND status IN ('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM')
                """).param(player).update();
        db.sql("""
                INSERT INTO quest_runs(player_id,quest_definition_id,attempt_no,status,current_count,target_count,
                                       reward_coins_snapshot,content_version_id,claimed_at)
                SELECT ?,q.id,
                       COALESCE((SELECT max(x.attempt_no)+1 FROM quest_runs x WHERE x.player_id=? AND x.quest_definition_id=q.id),1),
                       'CLAIMED',GREATEST(COALESCE((q.objective_config->>'targetCount')::integer,1),1),
                       GREATEST(COALESCE((q.objective_config->>'targetCount')::integer,1),1),q.reward_coins,q.content_version_id,now()
                  FROM quest_definitions q
                 WHERE q.status='PUBLISHED'
                   AND NOT EXISTS (SELECT 1 FROM quest_runs x WHERE x.player_id=? AND x.quest_definition_id=q.id AND x.status='CLAIMED')
                """).params(player, player, player).update();
    }

    private void vehicleModels(UUID player) {
        db.sql("""
                INSERT INTO business_operations(id,actor_player_id,operation_type,idempotency_key,request_hash,status,
                                                response_status,response_body_json,completed_at)
                SELECT gen_random_uuid(),?,'OPERATOR_VEHICLE_GRANT','operator-vehicle:'||v.model_code,
                       repeat('0',64),'COMMITTED',200,jsonb_build_object('modelCode',v.model_code),now()
                  FROM vehicle_models v
                 WHERE v.status IN ('ACTIVE','HIDDEN') AND v.model_code<>'racing-f1'
                ON CONFLICT(actor_player_id,operation_type,idempotency_key) DO NOTHING
                """).param(player).update();
        db.sql("""
                INSERT INTO player_vehicle_models(player_id,model_code,price_paid,business_operation_id,purchased_at)
                SELECT b.actor_player_id,substring(b.idempotency_key from length('operator-vehicle:')+1),0,b.id,now()
                  FROM business_operations b
                 WHERE b.actor_player_id=? AND b.operation_type='OPERATOR_VEHICLE_GRANT'
                   AND b.idempotency_key<>'operator-vehicle:racing-f1'
                ON CONFLICT(player_id,model_code) DO NOTHING
                """).param(player).update();
    }
}
