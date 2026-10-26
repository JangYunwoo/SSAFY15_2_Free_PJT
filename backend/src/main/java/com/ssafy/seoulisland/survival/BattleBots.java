package com.ssafy.seoulisland.survival;

import java.util.*;

/** Practice-only controllers. Bots submit the same input/actions and spend the same resources as people. */
final class BattleBots {
    final BattleMatch match;
    final Map<UUID,Brain> brains=new HashMap<>();
    static final class Brain {
        long thinkAt,pathAt,seenAt,upgradeAt,roamAt;
        UUID enemy;
        double goalX,goalZ,pathX=Double.NaN,pathZ=Double.NaN,aimError;
        int side;
        final ArrayDeque<double[]> route=new ArrayDeque<>();
    }
    BattleBots(BattleMatch match){this.match=match;}
    void update(long now){
        for(var p:match.players.values())if(p.bot&&p.alive&&!p.left){
            Brain b=brains.computeIfAbsent(p.id,id->{Brain fresh=new Brain();fresh.goalX=p.x;fresh.goalZ=p.z;fresh.side=brains.size()%2==0?1:-1;return fresh;});
            if(now>=b.thinkAt){b.thinkAt=now+300;decide(p,b,now);}
            drive(p,b,now);p.events.clear();
        }
    }
    void act(BattleMatch.Fighter p,String action,int target,long now){match.action(p.id,action,target,"","",now);}
    boolean useful(BattleMatch.Fighter p,BattleMatch.Item item){
        return switch(item.type){
            case "gun" -> p.gun()==null || p.guns[1]==null || p.gun().magazine==0&&p.ammo.get(p.gun().category)==0;
            case "ammo" -> p.gun()!=null&&item.category.equals(p.gun().category)&&p.ammo.get(item.category)<BattleRules.stat(item.category,"maxAmmo");
            case "heal" -> p.heals<2;
            case "chip" -> p.chips<2&&p.gun()!=null&&p.gun().mods.values().stream().mapToInt(Integer::intValue).sum()<4;
            default -> false;
        };
    }
    void decide(BattleMatch.Fighter p,Brain b,long now){
        double[] center=match.zoneCenter(),zone=BattleRules.zone(match.elapsed,match.scale);
        boolean danger=Math.hypot(p.x-center[0],p.z-center[1])>zone[0]-Math.min(8,zone[0]*.2);
        var enemy=match.players.values().stream().filter(e->e.alive&&!e.left&&!e.id.equals(p.id)&&Math.hypot(e.x-p.x,e.z-p.z)<65&&BattleMatch.visible(p.x,p.z,e.x,e.z)).min(Comparator.comparingDouble(e->Math.hypot(e.x-p.x,e.z-p.z))).orElse(null);
        if(enemy==null){b.enemy=null;}else if(!enemy.id.equals(b.enemy)){b.enemy=enemy.id;b.seenAt=now;}
        b.aimError=(match.random.nextDouble()-.5)*.10;
        for(var item:new ArrayList<>(match.loot))if(useful(p,item)&&Math.hypot(item.x-p.x,item.z-p.z)<=2.6&&BattleMatch.visible(p.x,p.z,item.x,item.z)){act(p,"pickup",item.id,now);break;}
        var gun=p.gun();
        if(gun!=null&&gun.magazine==0&&p.ammo.get(gun.category)>0)act(p,"reload",-1,now);
        if(!danger&&p.hp<60&&p.heals>0&&(enemy==null||Math.hypot(enemy.x-p.x,enemy.z-p.z)>25)){
            if(p.healUntil==0){BattleMatch.stop(p);act(p,"heal",-1,now);}b.goalX=p.x;b.goalZ=p.z;return;
        }
        if(p.upgradeUntil>0){if(now>=b.upgradeAt)match.choose(p,p.upgradeToken,p.choices.getFirst(),now);}
        else if(!danger&&gun!=null&&p.chips>0&&enemy==null&&gun.mods.values().stream().mapToInt(Integer::intValue).sum()<4){match.openUpgrade(p,now);b.upgradeAt=now+600;}
        if(danger){
            b.goalX=center[0];b.goalZ=center[1];
            if(match.nextZone() instanceof Map<?,?> next){b.goalX=((Number)next.get("x")).doubleValue();b.goalZ=((Number)next.get("z")).doubleValue();}
            return;
        }
        var loot=match.loot.stream().filter(i->useful(p,i)&&Math.hypot(i.x-p.x,i.z-p.z)<45&&BattleMatch.visible(p.x,p.z,i.x,i.z)).min(Comparator.comparingDouble(i->Math.hypot(i.x-p.x,i.z-p.z)+(i.type.equals("gun")&&gun==null?-100:0))).orElse(null);
        if(gun==null&&loot!=null || enemy==null&&loot!=null){b.goalX=loot.x;b.goalZ=loot.z;return;}
        if(enemy!=null&&gun!=null){
            double distance=Math.hypot(enemy.x-p.x,enemy.z-p.z),preferred=Math.min(26,BattleRules.stat(gun.category,"effectiveRange")*.65);
            if(distance>preferred){b.goalX=enemy.x;b.goalZ=enemy.z;}
            else {b.goalX=p.x+Math.cos(p.yaw)*b.side*3;b.goalZ=p.z+Math.sin(p.yaw)*b.side*3;if(!BattleRules.walkable(b.goalX,b.goalZ)){b.goalX=p.x;b.goalZ=p.z;}}
            return;
        }
        if(Math.hypot(b.goalX-p.x,b.goalZ-p.z)<2||now>=b.roamAt){
            for(int i=0;i<20;i++){double angle=match.random.nextDouble()*Math.PI*2,r=Math.min(28,zone[0]*.45)*match.random.nextDouble(),x=center[0]+Math.cos(angle)*r,z=center[1]+Math.sin(angle)*r;if(BattleRules.walkable(x,z)){b.goalX=x;b.goalZ=z;break;}}
            b.roamAt=now+5000;
        }
    }
    void drive(BattleMatch.Fighter p,Brain b,long now){
        var enemy=b.enemy==null?null:match.players.get(b.enemy);var gun=p.gun();
        boolean sees=enemy!=null&&enemy.alive&&BattleMatch.visible(p.x,p.z,enemy.x,enemy.z)&&Math.hypot(enemy.x-p.x,enemy.z-p.z)<65;
        boolean healing=p.healUntil>now;
        double dx=0,dz=0;
        if(!healing){
            if(BattleNavigation.clear(p.x,p.z,b.goalX,b.goalZ)){dx=b.goalX-p.x;dz=b.goalZ-p.z;b.route.clear();}
            else {
                if(b.pathAt==0||now-b.pathAt>2000||Math.hypot(b.goalX-b.pathX,b.goalZ-b.pathZ)>4){
                    b.route.clear();b.route.addAll(BattleNavigation.path(p.x,p.z,b.goalX,b.goalZ));b.pathAt=now;b.pathX=b.goalX;b.pathZ=b.goalZ;
                }
                while(!b.route.isEmpty()&&Math.hypot(b.route.getFirst()[0]-p.x,b.route.getFirst()[1]-p.z)<.65)b.route.removeFirst();
                if(!b.route.isEmpty()){dx=b.route.getFirst()[0]-p.x;dz=b.route.getFirst()[1]-p.z;}
            }
        }
        double length=Math.hypot(dx,dz);if(length>.1){dx/=length;dz/=length;}else{dx=0;dz=0;}
        double yaw=sees?Math.atan2(enemy.x-p.x,p.z-enemy.z)+b.aimError:length>.1?Math.atan2(dx,-dz):p.yaw;
        long reacting=now-b.seenAt-800;
        boolean fire=sees&&gun!=null&&!healing&&p.upgradeUntil==0&&reacting>=0&&reacting%2400<650&&Math.hypot(enemy.x-p.x,enemy.z-p.z)<BattleRules.stat(gun.category,"range")*.9;
        match.input(p.id,p.lastSeq+1,dx*Math.cos(yaw)+dz*Math.sin(yaw),-dx*Math.sin(yaw)+dz*Math.cos(yaw),yaw,gun!=null?-BattleRules.stat(gun.category,"recoilPitch"):0,fire,now);
    }
}
