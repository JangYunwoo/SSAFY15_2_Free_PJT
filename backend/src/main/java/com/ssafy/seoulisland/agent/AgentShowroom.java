package com.ssafy.seoulisland.agent;

import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.simple.JdbcClient;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.vehiclemodel.VehicleModelService;
import com.ssafy.seoulisland.vehiclemodel.VehicleGradeLimits;

/** Factory cars sold at the dealership, distinct from model-only entitlements and user-made listings. */
@Service
public class AgentShowroom {
    private final JdbcClient db;private final AgentAccounts agents;private final IslandPositions positions;
    private final VehicleModelService models;private final VehicleGradeLimits limits;private final BusinessOperations operations;
    private final org.springframework.context.ApplicationEventPublisher events;
    public AgentShowroom(JdbcClient db,AgentAccounts agents,IslandPositions positions,VehicleModelService models,VehicleGradeLimits limits,BusinessOperations operations,org.springframework.context.ApplicationEventPublisher events){this.db=db;this.agents=agents;this.positions=positions;this.models=models;this.limits=limits;this.operations=operations;this.events=events;}
    @Transactional(readOnly = true)
    public Map<String,Object> offers(PlayerPrincipal me) {
        if(!agents.isAgent(me.playerId()))throw new ApiProblem(403,"AGENT_REQUIRED","에이전트 계정이 필요해요.");
        var catalog=new LinkedHashMap<String,Object>(models.catalog(me.accountId()));
        Set<String> unavailable=new HashSet<>(db.sql("SELECT s.model_code FROM agent_showroom_purchases s JOIN owned_assets a ON a.id=s.vehicle_asset_id WHERE s.player_id=? AND (a.owner_player_id<>? OR a.lifecycle_status<>'ACTIVE')").params(me.playerId(),me.playerId()).query(String.class).list());
        @SuppressWarnings("unchecked") var entries=(List<Map<String,Object>>)catalog.get("models");
        // 차 한 종류는 에이전트 한 명만 (2026-11-16): 다른 에이전트가 이미 산 차는 목록에서 뺀다. 남은 차가 없으면 걸어 다닌다
        Set<String> taken=new HashSet<>(takenByOtherAgents(me.playerId()));
        catalog.put("models",entries.stream().filter(m->"ACTIVE".equals(m.get("status"))&&!Boolean.TRUE.equals(m.get("starter"))&&!VehicleModelService.REWARD_F1.equals(m.get("modelCode"))&&!unavailable.contains(m.get("modelCode"))&&!taken.contains(m.get("modelCode"))).toList());
        return catalog;
    }
    @Transactional
    public BusinessOperations.Result buy(PlayerPrincipal me,String code,String key){
        UUID player=me.playerId();if(!agents.isAgent(player))throw new ApiProblem(403,"AGENT_REQUIRED","에이전트 계정이 필요해요.");
        double[] at=positions.outdoorPositionOf(player);
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        var result=operations.execute(player,"AGENT_SHOWROOM_BUY",key,"showroom:"+code,201,op->{
            if(!db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(player).query(Boolean.class).single())throw new ApiProblem(403,"LICENSE_REQUIRED","운전면허를 먼저 취득해 주세요.");
            if(at==null||Math.hypot(at[0]-57.5775,at[1]+87.8)>6)throw new ApiProblem(409,"SHOWROOM_REQUIRED","자동차 매장에 방문해 주세요.");
            var model=models.find(code).filter(m->"ACTIVE".equals(m.status())&&!m.starter()&&!VehicleModelService.REWARD_F1.equals(m.code())).orElseThrow(()->new ApiProblem(404,"VEHICLE_MODEL_NOT_FOUND","구매할 차종이 없어요."));
            UUID existing=db.sql("SELECT p.vehicle_asset_id FROM agent_showroom_purchases p JOIN owned_assets a ON a.id=p.vehicle_asset_id WHERE p.player_id=? AND p.model_code=? AND a.owner_player_id=? AND a.lifecycle_status='ACTIVE'").params(player,code,player).query(UUID.class).optional().orElse(null);
            UUID asset=existing;
            if(asset==null){
                // 같은 차를 두 에이전트가 동시에 사지 못하게 차 코드마다 잠근 뒤 다시 본다
                db.sql("SELECT pg_advisory_xact_lock(hashtextextended(?,0))").param("agent-showroom:"+code).query((rs,i)->1).list();
                if(takenByOtherAgents(player).contains(code))throw new ApiProblem(409,"SHOWROOM_TAKEN","다른 주민이 이미 산 차예요.");
                if(db.sql("SELECT EXISTS(SELECT 1 FROM agent_showroom_purchases WHERE player_id=? AND model_code=?)").params(player,code).query(Boolean.class).single())throw new ApiProblem(409,"SHOWROOM_ALREADY_PURCHASED","이미 구매한 차종이에요.");
                var full=limits.check(player,model.gradeCode(),null,null);if(full!=null)throw new ApiProblem(409,"VEHICLE_GRADE_LIMIT",full.message(),full.details());
                com.ssafy.seoulisland.loan.LoanPurchaseGuard.requireRepaid(db,player);
                if(!models.owns(player,code))models.purchase(me.accountId(),code,"showroom-model:"+code);
                UUID[] tpl=db.sql("SELECT id,template_item_id FROM vehicle_templates WHERE code='seoul-car' AND status='ACTIVE' ORDER BY version DESC LIMIT 1").query((rs,i)->new UUID[]{rs.getObject(1,UUID.class),rs.getObject(2,UUID.class)}).single();
                asset=UUID.randomUUID();
                db.sql("INSERT INTO owned_assets(id,asset_type,template_item_id,creator_player_id,owner_player_id,lifecycle_status,tradable) VALUES (?,'VEHICLE',?,?,?,'ACTIVE',TRUE)").params(asset,tpl[1],player,player).update();
                String[] colors={"#4B83C4","#DBB84D","#65A477","#D35D4A","#E7E7E7","#555F71"};String color=colors[Math.floorMod(player.hashCode()+code.hashCode(),colors.length)];
                db.sql("INSERT INTO vehicle_instances(owned_asset_id,vehicle_template_id,appearance_kind,model_code,appearance_config_json) VALUES (?,?,'PROCEDURAL',?,?::jsonb)").params(asset,tpl[0],code,"{\"schemaVersion\":1,\"paint\":{\"primary\":\""+color+"\"},\"wheels\":\"default\"}").update();
                db.sql("INSERT INTO asset_transfers(id,asset_id,from_player_id,to_player_id,transfer_type,business_operation_id) VALUES (?,?,NULL,?,'CREATE',?)").params(UUID.randomUUID(),asset,player,op).update();
                db.sql("INSERT INTO agent_showroom_purchases(player_id,model_code,vehicle_asset_id) VALUES (?,?,?)").params(player,code,asset).update();
            }
            return Map.of("vehicleAssetId",asset,"modelCode",code,"active",true);
        });
        UUID asset=UUID.fromString(result.body().path("vehicleAssetId").asText());
        if(!db.sql("SELECT EXISTS(SELECT 1 FROM owned_assets WHERE id=? AND owner_player_id=? AND lifecycle_status='ACTIVE')").params(asset,player).query(Boolean.class).single())
            throw new ApiProblem(409,"SHOWROOM_VEHICLE_UNAVAILABLE","The purchased vehicle is no longer available");
        UUID world=db.sql("SELECT id FROM worlds WHERE code='seoul-island'").query(UUID.class).single();
        db.sql("INSERT INTO player_vehicle_selections(player_id,world_id,vehicle_asset_id) VALUES (?,?,?) ON CONFLICT(player_id,world_id) DO UPDATE SET vehicle_asset_id=EXCLUDED.vehicle_asset_id,updated_at=now()").params(player,world,asset).update();
        db.sql("DELETE FROM player_drawn_vehicle_selections WHERE player_id=?").param(player).update();
        events.publishEvent(new com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService.SelectionChanged(player));
        return result;
    }

    /** 다른 에이전트(켜진 카드)가 이미 가진 차 코드 — 매장 차는 에이전트 한 명만 산다 */
    private List<String> takenByOtherAgents(UUID me){
        return db.sql("""
                SELECT DISTINCT pvm.model_code FROM player_vehicle_models pvm
                JOIN players p ON p.id=pvm.player_id
                JOIN auth_identities ai ON ai.account_id=p.account_id AND ai.provider='LOCAL'
                JOIN agent_cards c ON c.login_id=ai.provider_subject AND c.enabled
                WHERE pvm.player_id<>?
                """).param(me).query(String.class).list();
    }
}
