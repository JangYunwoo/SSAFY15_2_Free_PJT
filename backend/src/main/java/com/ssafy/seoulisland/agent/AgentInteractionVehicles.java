package com.ssafy.seoulisland.agent;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationVehicle;
import com.ssafy.seoulisland.island.IslandVehicles;
import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** Fresh ownership/seat facts for the existing ride protocol; no movement or seat mutations. No friendship is needed to ride with a resident. */
@Service
public class AgentInteractionVehicles {
    private final JdbcClient db;
    private final Island island;
    private final IslandVehicles vehicles;
    private final DrawnVehicleService drawn;
    public AgentInteractionVehicles(JdbcClient db,Island island,IslandVehicles vehicles,DrawnVehicleService drawn){
        this.db=db;this.island=island;this.vehicles=vehicles;this.drawn=drawn;
    }
    static boolean ride(String mode){return Set.of("ride_agent_driver","ride_user_driver").contains(mode);}
    /** 차 한 대에 함께 탈 수 있는 사람 수 (운전자 빼고): 차 3 · 그린 탈것 1 — IslandRides 와 같은 값 */
    static int seats(ConversationVehicle driver){return driver.drawnId()!=null?1:3;}
    private boolean licensed(UUID player){return db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(player).query(Boolean.class).single();}
    private boolean hasCar(UUID player){
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM owned_assets WHERE owner_player_id=:p AND asset_type IN ('VEHICLE','DRAWN_VEHICLE') AND lifecycle_status='ACTIVE')
                    OR EXISTS(SELECT 1 FROM drawn_vehicles WHERE owner_player_id=:p AND deleted_at IS NULL)
                """).param("p",player).query(Boolean.class).single();
    }
    private boolean owns(ConversationVehicle driver){
        if(driver==null || !driver.playerId().equals(driver.owner()) || driver.rental() || driver.driver()!=null || !"world".equals(driver.place()))return false;
        if(!licensed(driver.playerId()))return false;
        if(driver.drawnId()!=null)return drawn.shared(driver.playerId()).map(v->v.id().equals(driver.drawnId())).orElse(false);
        return driver.vehicleId()!=null && vehicles.verify(driver.playerId(),driver.vehicleId()).isPresent();
    }
    /**
     * Why the two cannot share a car right now (null when they can). Codes: VEHICLE_NO_LICENSE · VEHICLE_NONE (no car at all)
     * · VEHICLE_NOT_READY (the user has a car but is not driving it yet) · VEHICLE_FULL · VEHICLE_UNAVAILABLE.
     * Friendship is not required (3묶음 7번); a blocked/reported pair never reaches here (the conversation is refused).
     */
    String unavailable(UUID user,UUID agent,boolean aiDrives,ConversationVehicle driver,ConversationVehicle passenger){
        UUID driverId=aiDrives?agent:user;
        if(driver==null || passenger==null || !"world".equals(driver.place()) || !"world".equals(passenger.place()))return "VEHICLE_UNAVAILABLE";
        if(!licensed(driverId))return "VEHICLE_NO_LICENSE";
        if(passenger.driver()!=null || passenger.on() && passenger.driving() || !passenger.riders().isEmpty())return "VEHICLE_UNAVAILABLE";
        if(!aiDrives){
            if(driver.driver()!=null)return "VEHICLE_UNAVAILABLE";
            if(!driver.on() || !driver.driving() || driver.vehicleId()==null && driver.drawnId()==null)return hasCar(user)?"VEHICLE_NOT_READY":"VEHICLE_NONE";
            if(driver.riders().size()>=seats(driver))return "VEHICLE_FULL";
            return owns(driver)?null:"VEHICLE_UNAVAILABLE";
        }
        if(!driver.riders().isEmpty())return "VEHICLE_FULL";
        if(!owns(driver))return hasCar(agent)?"VEHICLE_UNAVAILABLE":"VEHICLE_NONE";
        return null;
    }
    /** A short reason in the resident's own words (who drives decides whose car/license it is). */
    static String reason(String code,boolean aiDrives,boolean polite){
        String casual=switch(code){
            case "VEHICLE_NO_LICENSE"->aiDrives?"나는 아직 면허가 없어서 운전을 못 해.":"면허가 있어야 운전할 수 있어.";
            case "VEHICLE_NONE"->aiDrives?"나는 아직 차가 없어.":"차가 아직 없네.";
            case "VEHICLE_NOT_READY"->"먼저 차에 타서 시동을 걸어 줘. 그럼 옆에 탈게.";
            case "VEHICLE_FULL"->"자리가 꽉 찼어.";
            default->"지금은 그 차에 같이 타기 어려워.";
        };
        if(!polite)return casual;
        return switch(code){
            case "VEHICLE_NO_LICENSE"->aiDrives?"저는 아직 면허가 없어서 운전을 못 해요.":"면허가 있어야 운전할 수 있어요.";
            case "VEHICLE_NONE"->aiDrives?"저는 아직 차가 없어요.":"차가 아직 없네요.";
            case "VEHICLE_NOT_READY"->"먼저 차에 타서 시동을 걸어 주세요. 그럼 옆에 탈게요.";
            case "VEHICLE_FULL"->"자리가 꽉 찼어요.";
            default->"지금은 그 차에 같이 타기 어려워요.";
        };
    }
    static boolean reasonCode(String code){return code!=null && Set.of("VEHICLE_NO_LICENSE","VEHICLE_NONE","VEHICLE_NOT_READY","VEHICLE_FULL","VEHICLE_UNAVAILABLE").contains(code);}
    Map<String,Object> proposal(UUID user,UUID agent,String role){
        boolean aiDrives="user_passenger".equals(role);
        if(!aiDrives && !"agent_passenger".equals(role))throw new ApiProblem(409,"VEHICLE_ROLE_REQUIRED","누가 운전할지 알려 주세요.");
        UUID driverId=aiDrives?agent:user;var pair=island.conversationVehicles(user,agent);var driver=pair.get(driverId);var passenger=pair.get(aiDrives?user:agent);
        String why=unavailable(user,agent,aiDrives,driver,passenger);
        if(why!=null)throw new ApiProblem(409,why,reason(why,aiDrives,true));
        Map<String,Object> out=new LinkedHashMap<>();out.put("mode",aiDrives?"ride_agent_driver":"ride_user_driver");out.put("driverId",driverId.toString());
        out.put("vehicleId",driver.vehicleId()==null?null:driver.vehicleId().toString());out.put("drawnId",driver.drawnId()==null?null:driver.drawnId().toString());return out;
    }
    String invalid(UUID user,UUID agent,Map<String,Object> meta){
        UUID driverId=UUID.fromString(meta.get("driverId").toString());var pair=island.conversationVehicles(user,agent);var d=pair.get(driverId);
        if(!owns(d) || !Objects.equals(meta.get("vehicleId"),d.vehicleId()==null?null:d.vehicleId().toString())
                || !Objects.equals(meta.get("drawnId"),d.drawnId()==null?null:d.drawnId().toString()))return "VEHICLE_CHANGED";
        if("ride_user_driver".equals(meta.get("mode")) && !Boolean.TRUE.equals(meta.get("boarded")) && (!d.on() || !d.driving()))return "VEHICLE_CHANGED";
        var p=pair.get(driverId.equals(user)?agent:user);
        if(p==null || p.driver()!=null && !p.driver().equals(driverId))return "VEHICLE_CHANGED";
        return null;
    }
    Map<String,Object> state(UUID user,UUID agent,Map<String,Object> meta){
        UUID driverId=UUID.fromString(meta.get("driverId").toString());var pair=island.conversationVehicles(user,agent);var d=pair.get(driverId);
        var p=pair.get(driverId.equals(user)?agent:user);
        boolean seated=d!=null && p!=null && driverId.equals(p.driver()) && d.riders().contains(p.playerId());
        Map<String,Object> out=new LinkedHashMap<>();out.put("seated",seated);out.put("driverPublicId",d==null?null:d.publicId());
        out.put("driving",d!=null && d.on() && d.driving());out.put("agentSeated",p!=null && p.playerId().equals(agent) && p.driver()!=null);
        out.put("vehicleId",d==null || d.vehicleId()==null?null:d.vehicleId());out.put("drawnId",d==null || d.drawnId()==null?null:d.drawnId());
        return out;
    }
    boolean stopped(UUID user,UUID agent,Map<String,Object> meta){
        var v=state(user,agent,meta);
        return !Boolean.TRUE.equals(v.get("agentSeated")) && (!"ride_agent_driver".equals(meta.get("mode")) || !Boolean.TRUE.equals(v.get("driving")));
    }
}
