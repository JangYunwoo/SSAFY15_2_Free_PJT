package com.ssafy.seoulisland.survival;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 보스 패턴과 공유 밸런스. 판정은 방의 서버 전투 루프에서 실행한다. */
final class SurvivalBoss {
    static final JsonNode RULES;
    static {
        try(var input=SurvivalBoss.class.getResourceAsStream("/survival-boss.json")) {
            if(input==null)throw new IllegalStateException("보스 설정이 없어요");
            RULES=JsonMapper.builder().build().readTree(input);
        }catch(Exception ex){throw new ExceptionInInitializerError(ex);}
    }
    static double rule(String key){return RULES.path(key).asDouble();}
    static JsonNode profile(int round){var profiles=RULES.path("profiles");return profiles.get((Math.max(1,round)-1)%profiles.size());}
    static boolean isBoss(SurvivalMatch.Mob m){return m.type.equals("boss");}
    static double radius(SurvivalMatch.Mob m){return isBoss(m)?rule("radius"):.46;}
    static double height(SurvivalMatch.Mob m){return isBoss(m)?1.2:.65;}
    static double specialDamage(SurvivalMatch.Fighter p){return 1+.08*p.pierce+.04*p.ricochet+.06*p.blast;}
    static double blastRadius(int rank){return Math.min(3.2,1.8+.2*(rank-1));}
    static double blastPower(int rank){return Math.min(1,.4+.1*rank);}
    static void spawn(SurvivalMatch r){
        double edge=SurvivalArena.BOSS_SPAWN_RADIUS;
        double[][] positions={{0,-edge},{edge,0},{0,edge},{-edge,0}};double best=-1,x=0,z=-edge;
        for(double[] at:positions){double distance=r.players.values().stream().filter(p->!p.left).mapToDouble(p->Math.hypot(p.x-at[0],p.z-at[1])).min().orElse(100);if(distance>best){best=distance;x=at[0];z=at[1];}}
        r.mobs.clear();r.bullets.removeIf(b->b.enemy);r.bossRound++;
        var m=new SurvivalMatch.Mob();m.id=r.nextId++;m.type="boss";m.round=r.bossRound;m.x=x;m.z=z;m.phase="approach";m.until=r.elapsed+rule("approach");
        m.hp=m.maxHp=rule("health")*Math.pow(rule("healthGrowth"),m.round-1)*(1+rule("playerHealthScale")*(r.startingPlayers-1));
        r.mobs.add(m);r.nextBossAt=Double.POSITIVE_INFINITY;r.spawnAt=r.elapsed+3;
        r.players.values().forEach(p->p.event("bossStart",m.x,m.z));
    }
    static void tick(SurvivalMatch r,SurvivalMatch.Mob m,SurvivalMatch.Fighter target,double dt,long now){
        var profile=profile(m.round);
        if(r.elapsed>=m.until){
            switch(m.phase){
                case "approach"->{m.phase=profile.path("patterns").get(m.attack%profile.path("patterns").size()).asText();m.until=r.elapsed+rule("warning");m.aimX=target.x;m.aimZ=target.z;double d=Math.max(.001,Math.hypot(target.x-m.x,target.z-m.z));m.dx=(target.x-m.x)/d;m.dz=(target.z-m.z)/d;}
                case "chargeWarn"->{m.phase="charge";m.until=r.elapsed+rule("chargeDuration");}
                case "novaWarn"->{for(int i=0;i<profile.path("volley").asInt();i++){double a=i/(double)profile.path("volley").asInt()*Math.PI*2;var b=new SurvivalMatch.Bullet();b.id=r.nextId++;b.enemy=true;b.x=b.sx=m.x;b.z=b.sz=m.z;b.y=.95;b.vx=Math.sin(a)*profile.path("bulletSpeed").asDouble();b.vz=Math.cos(a)*profile.path("bulletSpeed").asDouble();b.life=4;r.bullets.add(b);}m.phase="recover";m.until=r.elapsed+rule("recovery");}
                case "quakeWarn"->{for(var p:r.players.values())if(Math.hypot(p.x-m.aimX,p.z-m.aimZ)<=rule("quakeRadius")*profile.path("quake").asDouble()+.36)r.hurt(p,m.aimX,m.aimZ,now);m.phase="quake";m.until=r.elapsed+.3;}
                case "charge","quake"->{m.phase="recover";m.until=r.elapsed+rule("recovery");}
                case "recover"->{m.attack++;m.phase="approach";m.until=r.elapsed+rule("approach");}
                default->{}
            }
        }
        if(m.phase.equals("charge"))r.moveMob(m,m.dx*rule("chargeSpeed")*profile.path("charge").asDouble()*dt,m.dz*rule("chargeSpeed")*profile.path("charge").asDouble()*dt,true);
        if(m.phase.equals("approach")){double dx=target.x-m.x,dz=target.z-m.z,d=Math.hypot(dx,dz);if(d>4)r.moveMob(m,dx/d*1.8*dt,dz/d*1.8*dt);}
        for(var p:r.players.values())if(Math.hypot(p.x-m.x,p.z-m.z)<rule("radius")+.36)r.hurt(p,m.x,m.z,now);
    }
}
