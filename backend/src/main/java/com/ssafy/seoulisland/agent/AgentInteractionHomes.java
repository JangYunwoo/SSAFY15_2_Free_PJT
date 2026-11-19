package com.ssafy.seoulisland.agent;

import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.Island.ConversationResident;
import com.ssafy.seoulisland.property.PropertyService;
import com.ssafy.seoulisland.property.PropertyVisits;
import com.ssafy.seoulisland.property.HomeSiteRules;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Trusted home selection and adapters to the existing permission-checked entry/exit service. */
@Service
public class AgentInteractionHomes {
    private final JdbcClient db;private final Island island;private final PropertyVisits visits;private final PropertyService properties;
    private final JsonNode entrances;private final HomeSiteRules rules;
    public AgentInteractionHomes(JdbcClient db,Island island,PropertyVisits visits,PropertyService properties,HomeSiteRules rules,JsonMapper json)throws java.io.IOException{
        this.db=db;this.island=island;this.visits=visits;this.properties=properties;
        entrances=json.readTree(new ClassPathResource("agent-home-entrances.json").getContentAsString(StandardCharsets.UTF_8));
        this.rules=rules;
    }
    public record Resolution(Map<String,Object> home,String reply,String state,UUID owner) {}
    /** Without spaces and a trailing laugh/punctuation ("우리 집 가자 ㅋㅋ", "우리 집으로 같이 가자!"). */
    private static String compact(String text){return text.strip().replaceAll("\\s+","").replaceAll("[.,!?？~ㅋㅎ^♡♥ㅠㅜ]+$","");}
    static boolean phrase(String text){return compact(text).matches("(?:같이|함께)?(?:내|우리|나의|네|너네|너희|너의)?집(?:으로|에)?(?:같이|함께|빨리|얼른|이제)?(?:가자|갈래|갈까|가요|ㄱ+|들어가자|들어갈래|구경가자|놀러가자|놀러갈래)?");}
    static boolean request(String text){return phrase(text) && compact(text).matches(".*(?:가자|갈래|갈까|가요|ㄱ)$");}
    record Candidate(UUID property,UUID space,UUID owner,String name,String parcel,Double x,Double z,Integer rot,int level,long revision){}
    Resolution resolve(UUID user,UUID agent,String text,UUID hint){
        String t=text.replaceAll("[\\s.!?~]","");UUID owner=hint;
        if(t.matches("(?:같이|함께)?(?:내|우리|나의)집.*"))owner=user;
        else if(t.matches("(?:같이|함께)?(?:네|너네|너희|너의)집.*"))owner=agent;
        if(owner==null)return new Resolution(null,"누구 집으로 갈까요?","NEEDS_CONFIRMATION",null);
        if(!Set.of(user,agent).contains(owner))throw new ApiProblem(400,"INVALID_TARGET","집 주인을 다시 확인해 주세요.");
        var candidates=db.sql("""
            SELECT oa.id,si.id,oa.owner_player_id,pp.name,pp.parcel_code,hp.x,hp.z,hp.rot,COALESCE(si.home_level,1),COALESCE(hp.revision,0)
            FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
            JOIN space_instances si ON si.property_asset_id=oa.id LEFT JOIN home_placements hp ON hp.property_asset_id=oa.id
            WHERE oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL') ORDER BY pp.parcel_code
            """).param(owner).query((rs,i)->new Candidate(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),rs.getString(4),rs.getString(5),
                rs.getObject(6,Double.class),rs.getObject(7,Double.class),rs.getObject(8,Integer.class),rs.getInt(9),rs.getLong(10))).list();
        var choices=new ArrayList<Map<String,Object>>();
        for(var c:candidates){var h=located(c);if(h!=null && visits.allowed(user,c.space()) && visits.allowed(agent,c.space()))choices.add(h);}
        if(hint!=null && !phrase(text))choices.removeIf(h->!h.get("name").toString().replaceAll("\\s+","").contains(t) && !h.get("parcelCode").equals(t));
        if(choices.isEmpty())return new Resolution(null,"지금 찾아갈 수 있는 집 위치를 확인하지 못했어요.","UNAVAILABLE",owner);
        if(choices.size()!=1)return new Resolution(null,"어느 집인가요? "+String.join(", ",choices.stream().limit(3).map(h->h.get("name").toString()).toList()),"NEEDS_CONFIRMATION",owner);
        return new Resolution(choices.getFirst(),null,"UNDERSTOOD",owner);
    }
    /** A presenter already picked this exact house door. Resolve it again on the server; never trust a browser-supplied location. */
    Map<String,Object> resolveSpace(UUID user,UUID agent,UUID space){
        if(space==null)throw new ApiProblem(400,"INVALID_TARGET","집 정보를 다시 확인해 주세요.");
        Candidate candidate=db.sql("""
            SELECT oa.id,si.id,oa.owner_player_id,pp.name,pp.parcel_code,hp.x,hp.z,hp.rot,COALESCE(si.home_level,1),COALESCE(hp.revision,0)
            FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
            JOIN space_instances si ON si.property_asset_id=oa.id LEFT JOIN home_placements hp ON hp.property_asset_id=oa.id
            WHERE si.id=? AND oa.lifecycle_status='ACTIVE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
            """).param(space).query((rs,i)->new Candidate(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),rs.getString(4),rs.getString(5),
                rs.getObject(6,Double.class),rs.getObject(7,Double.class),rs.getObject(8,Integer.class),rs.getInt(9),rs.getLong(10))).optional().orElse(null);
        Map<String,Object> home=candidate==null?null:located(candidate);
        if(home==null || !visits.allowed(user,space) || !visits.allowed(agent,space))
            throw new ApiProblem(409,"HOME_UNAVAILABLE","집 입장 권한을 다시 확인해 주세요.");
        return home;
    }
    private Map<String,Object> located(Candidate c){
        double x,z,yaw;String building=null;
        if(c.x()!=null && c.z()!=null){var door=rules.door(c.x(),c.z(),c.rot()==null?0:c.rot());yaw=door.retYaw();x=door.retX();z=door.retZ();}
        else{
            JsonNode point=null;for(var b:entrances.path("buildings"))if(c.parcel().startsWith(b.path("code").asString()+"-")){point=b;break;}
            if(point==null)return null;x=point.path("x").asDouble();z=point.path("z").asDouble();yaw=point.path("yaw").asDouble();building=point.path("code").asString();
        }
        var room=rules.level(c.level());
        Map<String,Object> h=new LinkedHashMap<>();h.put("propertyId",c.property().toString());h.put("spaceId",c.space().toString());h.put("ownerId",c.owner().toString());
        h.put("name",c.name());h.put("parcelCode",c.parcel());h.put("x",x);h.put("z",z);h.put("yaw",yaw);h.put("halfX",room.halfX());h.put("halfZ",room.halfZ());h.put("placementRevision",c.revision());if(building!=null)h.put("building",building);return h;
    }
    /** 시연: 사용자가 지금 들어가 있는 집 (주인이 누구든). 집이 아니거나 둘 중 하나가 들어갈 수 없으면 null. */
    Map<String,Object> bySpace(UUID user,UUID agent,UUID space){
        var found=db.sql("""
            SELECT oa.id,si.id,oa.owner_player_id,pp.name,pp.parcel_code,hp.x,hp.z,hp.rot,COALESCE(si.home_level,1),COALESCE(hp.revision,0)
            FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
            JOIN space_instances si ON si.property_asset_id=oa.id LEFT JOIN home_placements hp ON hp.property_asset_id=oa.id
            WHERE si.id=? AND oa.lifecycle_status='ACTIVE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
            """).param(space).query((rs,i)->new Candidate(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),rs.getString(4),rs.getString(5),
                rs.getObject(6,Double.class),rs.getObject(7,Double.class),rs.getObject(8,Integer.class),rs.getInt(9),rs.getLong(10))).optional().orElse(null);
        if(found==null || !visits.allowed(user,space) || !visits.allowed(agent,space))return null;
        return located(found);
    }
    Map<String,Object> destination(Map<String,Object> h){return Map.of("code","home:"+h.get("propertyId"),"name",h.get("name"),"x",h.get("x"),"z",h.get("z"),"radius",10,"home",h);}
    boolean valid(UUID user,UUID agent,Map<String,Object> h){
        UUID space=UUID.fromString(h.get("spaceId").toString());
        var fresh=db.sql("""
            SELECT oa.id,si.id,oa.owner_player_id,pp.name,pp.parcel_code,hp.x,hp.z,hp.rot,COALESCE(si.home_level,1),COALESCE(hp.revision,0)
            FROM owned_assets oa JOIN property_instances pi ON pi.owned_asset_id=oa.id AND pi.released_at IS NULL
            JOIN property_parcels pp ON pp.id=pi.parcel_id AND pp.development_stage='BUILT'
            JOIN space_instances si ON si.property_asset_id=oa.id LEFT JOIN home_placements hp ON hp.property_asset_id=oa.id
            WHERE oa.id=? AND si.id=? AND oa.owner_player_id=? AND oa.lifecycle_status='ACTIVE' AND pp.property_class IN ('HOME','APARTMENT','OFFICETEL')
            """).params(UUID.fromString(h.get("propertyId").toString()),space,UUID.fromString(h.get("ownerId").toString()))
            .query((rs,i)->new Candidate(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class),rs.getObject(3,UUID.class),rs.getString(4),rs.getString(5),rs.getObject(6,Double.class),rs.getObject(7,Double.class),rs.getObject(8,Integer.class),rs.getInt(9),rs.getLong(10))).optional().orElse(null);
        if(fresh==null)return false;var current=located(fresh);if(current==null)return false;
        for(String key:List.of("x","z","yaw","halfX","halfZ","placementRevision"))if(!(h.get(key) instanceof Number n) || Double.compare(n.doubleValue(),((Number)current.get(key)).doubleValue())!=0)return false;
        return visits.allowed(user,space) && visits.allowed(agent,space);
    }
    @SuppressWarnings("unchecked") static Map<String,Object> home(Map<String,Object> meta){return (Map<String,Object>)meta.get("home");}
    private String registration(UUID agent,UUID space){return db.sql("SELECT entered_at FROM player_space_presence WHERE player_id=? AND space_id=?").params(agent,space).query((rs,i)->rs.getTimestamp(1).toInstant().toString()).optional().orElse(null);}
    private UUID presence(UUID agent){return db.sql("SELECT space_id FROM player_space_presence WHERE player_id=?").param(agent).query(UUID.class).optional().orElse(null);}
    private boolean ownRegistration(UUID agent,Map<String,Object> meta){var h=home(meta);return meta.get("homeEnteredAt")!=null && meta.get("homeEnteredAt").equals(registration(agent,UUID.fromString(h.get("spaceId").toString())));}
    Map<String,Object> state(UUID user,UUID agent,Map<String,Object> meta){
        var h=home(meta);UUID space=UUID.fromString(h.get("spaceId").toString());String place="space:"+space;
        var live=island.conversationResidents();var u=live.stream().filter(r->r.playerId().equals(user)).findFirst().orElse(null);var a=live.stream().filter(r->r.playerId().equals(agent)).findFirst().orElse(null);
        boolean userInside=u!=null && place.equals(u.place()) && visits.present(user,space),registered=ownRegistration(agent,meta);
        boolean agentInside=a!=null && place.equals(a.place()) && registered && visits.present(agent,space);
        var actor=island.conversationVehicle(agent);
        return Map.of("userInside",userInside,"agentInside",agentInside,"agentRegistered",registered,"inside",userInside&&agentInside,
                "agentHasPresence",presence(agent)!=null,"agentWorld",actor==null || "world".equals(actor.place()));
    }
    String invalid(UUID user,UUID agent,Map<String,Object> meta,ConversationResident u,ConversationResident a,Instant now){
        var h=home(meta);if(!valid(user,agent,h))return "PERMISSION_CHANGED";String room="space:"+h.get("spaceId");
        // Normal housing.exit briefly publishes shop:home before its corridor/world transition.
        // Once entry committed, leaving this room ends companionship; it never follows into another space.
        if(meta.get("homeEnteredAt")!=null && !room.equals(u.place()))return "USER_LEFT";
        boolean corridor=h.get("building")!=null && u.place().matches("shop:residence:"+java.util.regex.Pattern.quote(h.get("building").toString())+"-[1-9][0-9]*");
        if(corridor){
            if(meta.get("homeEnteredAt")!=null)return "USER_LEFT";
            if(!"world".equals(a.place()))return "SPACE_CHANGED";
            return transitionExpired(meta,now)?"ENTRY_FAILED":null;
        }
        if((!u.place().equals("world")&&!u.place().equals(room)) || (!a.place().equals("world")&&!a.place().equals(room)))return "SPACE_CHANGED";
        // Both outside: no distance limit (a far resident walks to the user first, like following).
        if(u.place().equals("world") && a.place().equals("world")){meta.remove("homeTransitionAt");return null;}
        if(u.place().equals(room) && a.place().equals(room))return visits.present(user,UUID.fromString(h.get("spaceId").toString())) && ownRegistration(agent,meta)?null:"PERMISSION_CHANGED";
        if(u.place().equals(room) && a.place().equals("world") && !Boolean.TRUE.equals(meta.get("homeEntered"))){
            return transitionExpired(meta,now)?"ENTRY_FAILED":null;
        }
        return "SPACE_CHANGED";
    }
    private boolean transitionExpired(Map<String,Object> meta,Instant now){meta.putIfAbsent("homeTransitionAt",now.toString());return Instant.parse(meta.get("homeTransitionAt").toString()).plusSeconds(120).isBefore(now);}
    static boolean atDoor(ConversationResident a,Map<String,Object> h,double radius){return "world".equals(a.place()) && Math.hypot(a.x()-((Number)h.get("x")).doubleValue(),a.z()-((Number)h.get("z")).doubleValue())<=radius;}
    void enter(UUID user,UUID agent,Map<String,Object> meta){
        if(ownRegistration(agent,meta))return;
        var h=home(meta);if(!valid(user,agent,h))throw new ApiProblem(409,"HOME_UNAVAILABLE","집 권한을 다시 확인해 주세요.");
        var a=island.conversationResidents().stream().filter(r->r.playerId().equals(agent)).findFirst().orElse(null);
        if(a==null || !atDoor(a,h,2) || !Boolean.TRUE.equals(state(user,agent,meta).get("userInside")) || presence(agent)!=null)
            throw new ApiProblem(409,"HOME_ENTRY_NOT_READY","집 앞과 입장을 확인하고 있어요.");
        UUID space=UUID.fromString(h.get("spaceId").toString());properties.enter(account(agent),space,Map.of("x",((Number)h.get("x")).doubleValue(),"z",((Number)h.get("z")).doubleValue(),"ry",((Number)h.get("yaw")).doubleValue()));
        if(!valid(user,agent,h))throw new ApiProblem(409,"HOME_UNAVAILABLE","집 정보가 바뀌어 다시 확인해 주세요.");
        meta.put("homeEnteredAt",registration(agent,space));
    }
    @SuppressWarnings("unchecked")
    Map<String,Object> exit(UUID agent,Map<String,Object> meta){
        var h=home(meta);UUID space=UUID.fromString(h.get("spaceId").toString()),current=presence(agent);
        if(current!=null && (!current.equals(space) || !ownRegistration(agent,meta)))throw new ApiProblem(409,"HOME_ENTRY_CHANGED","현재 입장을 다시 확인해 주세요.");
        if(current==null && meta.get("homeReturn") instanceof Map<?,?> previous)return (Map<String,Object>)previous;
        var result=properties.exit(account(agent),space);return (Map<String,Object>)new JsonMapper().convertValue(result.get("returnPosition"),Map.class);
    }
    boolean stopped(UUID agent,Map<String,Object> meta){var live=island.conversationVehicle(agent);return presence(agent)==null && (live==null || "world".equals(live.place()));}
    boolean available(UUID agent){return presence(agent)==null;}
    private UUID account(UUID agent){return db.sql("SELECT account_id FROM players WHERE id=?").param(agent).query(UUID.class).single();}
}
