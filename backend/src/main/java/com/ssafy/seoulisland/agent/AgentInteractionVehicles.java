package com.ssafy.seoulisland.agent;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationVehicle;
import com.ssafy.seoulisland.island.IslandVehicles;
import com.ssafy.seoulisland.drawnvehicle.DrawnVehicleService;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** Fresh ownership/seat facts for the existing ride protocol; no movement or seat mutations. */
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
    private boolean friends(UUID a,UUID b){
        return db.sql("SELECT EXISTS(SELECT 1 FROM friendships WHERE LEAST(requester_id,addressee_id)=LEAST(?,?) AND GREATEST(requester_id,addressee_id)=GREATEST(?,?) AND status='ACCEPTED')")
                .params(a,b,a,b).query(Boolean.class).single();
    }
    private boolean owns(ConversationVehicle driver){
        if(driver==null || !driver.playerId().equals(driver.owner()) || driver.rental() || driver.driver()!=null || !"world".equals(driver.place()))return false;
        boolean licensed=db.sql("SELECT EXISTS(SELECT 1 FROM player_driving_licenses WHERE player_id=?)").param(driver.playerId()).query(Boolean.class).single();
        if(!licensed)return false;
        if(driver.drawnId()!=null)return drawn.shared(driver.playerId()).map(v->v.id().equals(driver.drawnId())).orElse(false);
        return driver.vehicleId()!=null && vehicles.verify(driver.playerId(),driver.vehicleId()).isPresent();
    }
    Map<String,Object> proposal(UUID user,UUID agent,String role){
        boolean aiDrives="user_passenger".equals(role);
        if(!aiDrives && !"agent_passenger".equals(role))throw new ApiProblem(409,"VEHICLE_ROLE_REQUIRED","누가 운전할지 알려 주세요.");
        UUID driverId=aiDrives?agent:user;var pair=island.conversationVehicles(user,agent);var driver=pair.get(driverId);var passenger=pair.get(aiDrives?user:agent);
        if(!friends(user,agent))throw new ApiProblem(409,"FRIEND_REQUIRED","먼저 친구로 등록해 주세요.");
        if(!owns(driver) || passenger==null || passenger.driver()!=null || passenger.on() && passenger.driving() || !passenger.riders().isEmpty()
                || !driver.riders().isEmpty() || (!aiDrives && (!driver.on() || !driver.driving())))
            throw new ApiProblem(409,"VEHICLE_UNAVAILABLE","지금은 그 차에 함께 타기 어려워요.");
        Map<String,Object> out=new LinkedHashMap<>();out.put("mode",aiDrives?"ride_agent_driver":"ride_user_driver");out.put("driverId",driverId.toString());
        out.put("vehicleId",driver.vehicleId()==null?null:driver.vehicleId().toString());out.put("drawnId",driver.drawnId()==null?null:driver.drawnId().toString());return out;
    }
    String invalid(UUID user,UUID agent,Map<String,Object> meta){
        UUID driverId=UUID.fromString(meta.get("driverId").toString());var pair=island.conversationVehicles(user,agent);var d=pair.get(driverId);
        if(!friends(user,agent))return "PERMISSION_CHANGED";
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
