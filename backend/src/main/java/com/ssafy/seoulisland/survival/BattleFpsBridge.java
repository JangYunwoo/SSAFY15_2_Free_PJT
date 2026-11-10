package com.ssafy.seoulisland.survival;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Java owns admission and persistence. Only the private FPS worker supplies combat results. */
final class BattleFpsBridge {
    static final class Match {
        final String mapId;
        final String key = UUID.randomUUID().toString();
        final String loadingId = UUID.randomUUID().toString();
        CompletableFuture<?> cleanup = CompletableFuture.completedFuture(null);
        Match predecessor;
        long loadingDeadline;
        boolean loadingFailed;
        int loadedCount;
        CompletableFuture<JsonNode> provision;
        long nextPoll, lastContact;
        boolean polling;
        Match(String mapId) {
            BattleMatch.require(Set.of("garden","aurora","classic").contains(mapId),"FPS 경기장을 선택해 주세요");
            this.mapId=mapId;
        }
    }

    static String mapChoice(JsonNode body) {
        String engine=body.path("combatEngine").asText("fps");
        BattleMatch.require("fps".equals(engine),"알 수 없는 전투 모드예요");
        String map=body.path("mapId").asText("garden");
        BattleMatch.require(Set.of("garden","aurora","classic").contains(map),"FPS 경기장을 선택해 주세요");
        return map;
    }

    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final String base, secret;
    private final JsonMapper mapper;

    BattleFpsBridge(String base,String secret,JsonMapper mapper) {
        this.base=base.replaceAll("/+$","");this.secret=secret;this.mapper=mapper;
    }

    private CompletableFuture<JsonNode> post(BattleMatch room,String path,Object data) { return post(room,path,data,room.fps); }
    private CompletableFuture<JsonNode> post(BattleMatch room,String path,Object data,Match match) {
        var request=HttpRequest.newBuilder(URI.create(base+"/rooms/"+room.id+path))
            .timeout(Duration.ofSeconds(4)).header("Content-Type","application/json")
            .header("X-Fps-Room-Key",match.key);
        if(!secret.isEmpty())request.header("Authorization","Bearer "+secret);
        return http.sendAsync(request.POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(data))).build(),
            HttpResponse.BodyHandlers.ofString()).thenApply(response->{
                if(response.statusCode()==404&&path.equals("/release"))return mapper.readTree("{}");
                if(response.statusCode()!=200)throw new IllegalStateException("FPS worker returned "+response.statusCode());
                return mapper.readTree(response.body());
            });
    }

    private CompletableFuture<JsonNode> provision(BattleMatch r) {
        synchronized(r) {
            if(r.fps.provision==null||r.fps.provision.isCompletedExceptionally()){
                var roster=r.players.values().stream().map(p->{
                    Map<String,Object> m=new java.util.LinkedHashMap<>();m.put("id",p.id);m.put("name",p.name);m.put("team",p.team);m.put("bot",p.bot);
                    if(p.skill!=null)m.put("skill",p.skill); // 상주 에이전트: 이 에이전트의 숙련도로 두뇌가 움직임
                    return (Object)m;}).toList();
                Match match=r.fps;
                if(match.predecessor!=null&&match.cleanup.isCompletedExceptionally())match.cleanup=release(r,match.predecessor);
                r.fps.provision=match.cleanup.thenCompose(ignored->post(r,"",Map.of("mapId",match.mapId,"gameMode",r.gameMode,"practice",r.practice,
                    "difficulty",r.difficulty,"roster",roster,"zones",BattleRules.DATA.path("zone"),"loadingId",match.loadingId),match));
            }
            return r.fps.provision;
        }
    }

    Object ticket(BattleMatch r,UUID player,String loadingId) {
        Match match=r.fps;
        try {
            JsonNode issued=provision(r).thenCompose(ignored->{
                synchronized(r){BattleMatch.require(r.fps==match&&match.loadingId.equals(loadingId)&&Set.of("loading","countdown","playing").contains(r.phase)&&!r.member(player).left,"종료된 경기예요");}
                return post(r,"/ticket",Map.of("playerId",player),match);
            }).join();
            return Map.of("roomId",r.id,"ticket",issued.required("ticket").asText());
        }catch(CompletionException ex){throw new ApiProblem(503,"FPS_UNAVAILABLE","FPS 경기 서버에 연결하지 못했어요. 잠시 후 다시 입장해 주세요");}
    }

    void poll(BattleMatch r,long now) {
        Match match=r.fps;
        if(match.lastContact==0)match.lastContact=now;
        if(now-match.lastContact>=45_000){
            if(!r.phase.equals("playing")){match.loadingFailed=true;return;}
            r.phase="finished";r.endReason=BattleStore.SERVER_STOP;r.finishedAt=now;
            return;
        }
        if(match.polling||now<match.nextPoll)return;
        match.polling=true;match.nextPoll=now+500;
        var left=r.players.values().stream().filter(p->p.left).map(p->p.id).toList();
        provision(r).thenCompose(ignored->post(r,"/status",Map.of("left",left),match)).whenComplete((report,error)->{
            synchronized(r){
                match.polling=false;
                if(error!=null||r.fps!=match||!Set.of("loading","countdown","playing").contains(r.phase))return;
                long received=System.currentTimeMillis();
                String phase=report.path("phase").asText();
                if(!r.phase.equals("playing")&&Set.of("loading","countdown","cancelled","playing").contains(phase)){
                    if(!match.loadingId.equals(report.path("loadingId").asText()))return;
                    match.loadedCount=report.path("loadedCount").asInt();match.lastContact=received;
                    if(phase.equals("cancelled")){match.loadingFailed=true;return;}
                    r.phase=phase;r.startsAt=received+(long)(report.path("countdown").asDouble()*1000);
                    if(!phase.equals("playing"))return;
                }
                applyReport(r,report,received);
                match.lastContact=received;
            }
        });
    }

    private record Row(UUID id,double hp,int kills,double damage,double survived,int placement,boolean left,boolean engaged) {
        Row(JsonNode row){
            this(UUID.fromString(row.required("id").asText()),row.required("hp").asDouble(),row.required("kills").asInt(),
                row.required("damage").asDouble(),row.required("survived").asDouble(),row.required("placement").asInt(),
                row.required("left").asBoolean(),row.required("engaged").asBoolean());
        }
    }

    static void applyReport(BattleMatch r,JsonNode report,long now) {
        var rows=new LinkedHashMap<UUID,Row>();
        for(var item:report.required("players")){
            var row=new Row(item);
            if(rows.put(row.id,row)!=null)throw new IllegalArgumentException("Duplicate FPS player");
        }
        if(!rows.keySet().equals(r.players.keySet()))throw new IllegalArgumentException("Invalid FPS roster");
        String phase=report.required("phase").asText();
        if(!Set.of("playing","finished").contains(phase))throw new IllegalArgumentException("Invalid FPS phase");
        boolean finished=phase.equals("finished");
        String reason=report.path("endReason").asText("");
        if(finished&&!Set.of("last_standing","time_limit","all_left").contains(reason))throw new IllegalArgumentException("Invalid FPS result");
        r.elapsed=report.required("elapsed").asDouble();
        for(var row:rows.values()){
            var p=r.member(row.id);
            p.hp=row.hp;p.alive=p.hp>0;
            p.kills=row.kills;p.damage=row.damage;
            p.survived=row.survived;p.placement=row.placement;
            if(finished||row.left)p.left=row.left;
            if(row.engaged&&p.telemetry.firstWeaponAt==null)p.telemetry.firstWeaponAt=r.elapsed;
        }
        if(finished){r.phase="finished";r.endReason=reason;r.finishedAt=now;}
    }

    CompletableFuture<?> release(BattleMatch r) {
        return release(r,r.fps);
    }
    private CompletableFuture<?> release(BattleMatch r,Match match) {
        return match.provision==null?CompletableFuture.completedFuture(null):match.provision.handle((ignored,error)->null).thenCompose(ignored->post(r,"/release",Map.of(),match));
    }
    void reset(BattleMatch r) {
        Match old=r.fps,next=new Match(old.mapId);
        next.predecessor=old;next.cleanup=release(r);r.fps=next;
    }
}
