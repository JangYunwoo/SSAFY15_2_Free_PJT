package com.ssafy.seoulisland.survival;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Server-owned posture, speed and swept low-obstacle traversal. */
final class BattleLocomotion {
    static final JsonNode RULES;
    static {try(var stream=BattleLocomotion.class.getResourceAsStream("/battle-player-rules.json")){RULES=new JsonMapper().readTree(stream);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static double height(BattleMatch.Fighter p){return RULES.path(p.prone?"proneHeight":p.crouched?"crouchHeight":"standingHeight").asDouble();}
    static double eye(BattleMatch.Fighter p){return BattleTerrain.height(p.x,p.z)+p.lift+RULES.path(p.prone?"proneEye":p.crouched?"crouchEye":"standingEye").asDouble();}
    static boolean blocked(double x,double z,double lift,double height){
        double floor=BattleTerrain.height(x,z)+lift;
        for(var s:BattleObstacles.GRID.getOrDefault(BattleObstacles.key(BattleObstacles.cell(x),BattleObstacles.cell(z)),java.util.List.of()))
            if(s.y<floor+height&&s.y+s.h>floor+.05&&s.contains(x,z,.4))return true;
        return false;
    }
    static boolean postureBlocked(BattleMatch.Fighter p,double x,double z,double yaw,boolean prone,boolean crouch){
        if(!prone)return Math.abs(x)>109.5||Math.abs(z)>109.5||blocked(x,z,p.lift,RULES.path(crouch?"crouchHeight":"standingHeight").asDouble());
        var foot=BattleHitboxes.footprint(x,z,yaw,"prone");double minX=Double.POSITIVE_INFINITY,minZ=minX,maxX=Double.NEGATIVE_INFINITY,maxZ=maxX;
        for(var point:foot){if(Math.abs(point[0])>109.5||Math.abs(point[1])>109.5)return true;minX=Math.min(minX,point[0]);maxX=Math.max(maxX,point[0]);minZ=Math.min(minZ,point[1]);maxZ=Math.max(maxZ,point[1]);}
        double floor=BattleTerrain.height(x,z)+p.lift;
        for(var solid:BattleObstacles.candidates(minX,minZ,maxX,maxZ))if(solid.y<floor+RULES.path("proneHeight").asDouble()&&solid.y+solid.h>floor+.05&&BattleHitboxes.overlaps(foot,solid))return true;
        return false;
    }
    static void posture(BattleMatch.Fighter p,boolean prone,boolean crouch,double yaw){
        if(p.vault!=null){p.yaw=yaw;return;}
        if(prone){if(!postureBlocked(p,p.x,p.z,yaw,true,false)){p.prone=true;p.crouched=false;p.yaw=yaw;}else if(!p.prone)p.yaw=yaw;return;}
        if(!postureBlocked(p,p.x,p.z,yaw,false,crouch)){p.prone=false;p.crouched=crouch;p.yaw=yaw;}
        else if(!postureBlocked(p,p.x,p.z,yaw,false,true)){p.prone=false;p.crouched=true;p.yaw=yaw;}
        else if(!p.prone||!postureBlocked(p,p.x,p.z,yaw,true,false))p.yaw=yaw;
    }
    static boolean sprint(BattleMatch.Fighter p){return p.sprintWanted&&!p.prone&&!p.crouched&&!p.aim&&!p.fire&&p.reloadUntil==0&&p.healUntil==0&&p.vault==null&&p.iz<-.1;}
    static double speed(BattleMatch.Fighter p){return RULES.path(p.prone?"proneSpeed":p.crouched?"crouchSpeed":sprint(p)?"sprintSpeed":"walkSpeed").asDouble();}
    static final class Vault {
        final double x,z,tx,tz,rise;double elapsed;
        Vault(double x,double z,double tx,double tz,double rise){this.x=x;this.z=z;this.tx=tx;this.tz=tz;this.rise=rise;}
        Object view(){return BattleMatch.map("x",x,"z",z,"tx",tx,"tz",tz,"rise",rise,"elapsed",elapsed);}
    }
    static double horizontal(double t){return Math.clamp((t-.22)/.56,0,1);}
    static double lift(double t){double v=Math.clamp(Math.min(t/.22,(1-t)/.22),0,1);return v*v*(3-2*v);}
    static Vault plan(BattleMatch.Fighter p){
        if(p.prone)return null;
        double dx=Math.sin(p.yaw),dz=-Math.cos(p.yaw),max=RULES.path("vault").path("maxDistance").asDouble();
        BattleObstacles.Solid first=null;double near=Double.POSITIVE_INFINITY;
        for(var s:BattleObstacles.candidates(p.x,p.z,p.x+dx*max,p.z+dz*max))if(s.vertical(BattleTerrain.height(p.x,p.z))){double hit=s.walkHit(p.x,p.z,p.x+dx*max,p.z+dz*max);if(hit<near){near=hit;first=s;}}
        if(first==null||near*max>RULES.path("vault").path("reach").asDouble())return null;
        double top=first.y+first.h-BattleTerrain.height(p.x,p.z);
        if(top<.25||top>RULES.path("vault").path("maxHeight").asDouble())return null;
        for(double distance=near*max+.1;distance<=max;distance+=.05){
            double tx=p.x+dx*distance,tz=p.z+dz*distance;
            if(!BattleRules.walkable(tx,tz)||first.contains(tx,tz,.48))continue;
            if(Math.abs(BattleTerrain.height(tx,tz)-BattleTerrain.height(p.x,p.z))>.65)return null;
            var v=new Vault(p.x,p.z,tx,tz,top+.15);boolean clear=true;
            for(int i=0;i<=40;i++){double t=i/40.0,h=horizontal(t),x=v.x+(v.tx-v.x)*h,z=v.z+(v.tz-v.z)*h;
                if(blocked(x,z,lift(t)*v.rise,RULES.path("standingHeight").asDouble())){clear=false;break;}}
            return clear?v:null;
        }
        return null;
    }
    static void start(BattleMatch.Fighter p,double now){
        BattleMatch.require(!p.prone,"엎드리기를 해제한 뒤 장애물을 넘어 주세요");
        BattleMatch.require(p.vault==null&&now>=p.vaultReady,"잠시 후 다시 넘을 수 있어요");
        Vault v=plan(p);BattleMatch.require(v!=null,"가까운 낮은 장애물을 바라보고 착지 공간을 확인해 주세요");
        p.vault=v;p.vaultReady=now+RULES.path("vault").path("cooldown").asDouble();p.crouched=false;p.fire=false;p.reloadUntil=0;p.healUntil=0;
    }
    static void move(BattleMatch.Fighter p,double dt){
        if(p.vault!=null){var v=p.vault;v.elapsed+=dt;double t=Math.min(1,v.elapsed/RULES.path("vault").path("duration").asDouble()),h=horizontal(t);p.x=v.x+(v.tx-v.x)*h;p.z=v.z+(v.tz-v.z)*h;p.lift=lift(t)*v.rise;if(t>=1){p.vault=null;p.lift=0;}return;}
        double len=Math.max(1,Math.hypot(p.ix,p.iz)),step=speed(p)*dt,dx=(p.ix*Math.cos(p.yaw)-p.iz*Math.sin(p.yaw))/len*step,dz=(p.ix*Math.sin(p.yaw)+p.iz*Math.cos(p.yaw))/len*step;
        double nx=p.x+dx,nz=p.z+dz;
        if(!postureBlocked(p,nx,p.z,p.yaw,p.prone,p.crouched))p.x=nx;
        if(!postureBlocked(p,p.x,nz,p.yaw,p.prone,p.crouched))p.z=nz;
    }
}
