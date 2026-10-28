package com.ssafy.seoulisland.survival;

import java.util.*;

/** Practice bots use sightings, approximate sounds and their own damage, not hidden live targets. */
final class BattleBots {
    enum Mode {
        LOOT("파밍"), PATROL("이동"), INVESTIGATE("소리 수색"), ENGAGE("교전"),
        SEEK_COVER("엄폐 이동"), HOLD_COVER("엄폐"), PEEK("내다보기"), RETREAT("후퇴"), ROTATE("안전지대 이동"), HEAL("회복"), RELOAD("장전"), REARM("탄약 확보");
        final String label; Mode(String label){this.label=label;}
    }
    record Point(double x,double z) {}
    record Circle(double x,double z,double radius) {
        double outside(double px,double pz,double margin){return Math.max(0,Math.hypot(px-x,pz-z)-Math.max(0,radius-margin));}
        boolean safe(double px,double pz,double margin){return outside(px,pz,margin)<.01;}
    }
    record Threat(double x,double z) {}
    record Scored(Point point,double score) {}
    static final List<Point> COVER=points("coverPoints"),ROAM=points("roamPoints");
    static List<Point> points(String field){
        List<Point> out=new ArrayList<>();for(var p:BattleRules.DATA.path("map").path("environment").path(field))out.add(new Point(p.path("x").asDouble(),p.path("z").asDouble()));return List.copyOf(out);
    }
    static final class Brain {
        long thinkAt,pathAt,seenAt,acquiredAt,upgradeAt,roamAt,coverUntil,holdUntil,peekUntil,peekAt,coverAt;
        long heardAt,heardUntil,hurtAt,retreatUntil,progressAt;
        UUID enemy,target;
        double lastX,lastZ,heardX,heardZ,hurtX,hurtZ,pressure,pressureAt;
        double goalX,goalZ,pathX=Double.NaN,pathZ=Double.NaN,aimError,progressX,progressZ,zoneDamage;
        int side,heardCount,hurtCount,stuckRecoveries;
        Mode mode=Mode.PATROL;
        Point cover,peek;
        Random random;
        final EnumMap<Mode,Integer> transitions=new EnumMap<>(Mode.class);
        final ArrayDeque<double[]> route=new ArrayDeque<>();
    }
    final BattleMatch match;
    final Map<UUID,Brain> brains=new HashMap<>();
    BattleBots(BattleMatch match){this.match=match;}
    tools.jackson.databind.JsonNode profile(){return BattleLocomotion.RULES.path("difficulty").path(match.difficulty);}
    Brain brain(BattleMatch.Fighter p){
        return brains.computeIfAbsent(p.id,id->{Brain b=new Brain();b.goalX=b.progressX=p.x;b.goalZ=b.progressZ=p.z;b.progressAt=match.lastStep;b.side=brains.size()%2==0?1:-1;b.random=new Random(match.random.nextLong());return b;});
    }
    String intent(BattleMatch.Fighter p){Brain b=brains.get(p.id);return b==null?Mode.LOOT.label:b.mode.label;}
    void goal(Brain b,Mode mode,double x,double z){
        if(b.mode!=mode){b.transitions.merge(mode,1,Integer::sum);b.mode=mode;}
        b.goalX=x;b.goalZ=z;
    }
    void update(long now){
        for(var p:match.players.values())if(p.bot&&p.alive&&!p.left){
            Brain b=brain(p);
            if(now>=b.thinkAt){b.thinkAt=now+300;decide(p,b,now);}
            drive(p,b,now);p.events.clear();
        }
    }
    /** Only actual ammunition-consuming shots generate sounds. Walls attenuate hearing. */
    void onShot(BattleMatch.Fighter shooter){
        onSound(shooter,"shot");
    }
    void onSound(BattleMatch.Fighter shooter,String kind){
        long now=match.lastStep;
        for(var p:match.players.values())if(p.bot&&p.alive&&!p.left&&p!=shooter){
            var heard=BattleAcoustics.hear(p.x,p.z,shooter.x,shooter.z,kind,kind.equals("shot")?shooter.gun().category:"",shooter.prone||shooter.crouched?"crouch":BattleLocomotion.sprint(shooter)?"sprint":"walk");if(heard==null)continue;
            boolean open=!heard.occluded();
            Brain b=brain(p);if(now-b.heardAt<500)continue;
            // A search area: no target identity or exact wall-hidden aim point is granted.
            double error=open?3:6,angle=b.random.nextDouble()*Math.PI*2;
            b.heardX=Math.rint(shooter.x/4)*4+Math.cos(angle)*error;b.heardZ=Math.rint(shooter.z/4)*4+Math.sin(angle)*error;
            b.heardAt=now;b.heardUntil=now+10000;b.heardCount++;
        }
    }
    void onHurt(BattleMatch.Fighter p,double damage,BattleMatch.Fighter source){
        if(!p.bot||damage<=0)return;Brain b=brain(p);long now=match.lastStep;
        if(source==null){b.zoneDamage+=damage;return;}
        b.pressure=now-b.pressureAt<2000?b.pressure+damage:damage;b.pressureAt=now;b.hurtAt=now;b.hurtCount++;
        double bearing=Math.round(Math.atan2(source.x-p.x,-(source.z-p.z))/(Math.PI/4))*(Math.PI/4);
        b.hurtX=p.x+Math.sin(bearing)*18;b.hurtZ=p.z-Math.cos(bearing)*18;
        if(p.hp<65||b.pressure>=18)b.retreatUntil=now+2600;
        b.thinkAt=Math.min(b.thinkAt,now+150);
    }
    void act(BattleMatch.Fighter p,String action,int target,long now){match.action(p.id,action,target,"","",now);}
    boolean useful(BattleMatch.Fighter p,BattleMatch.Item item){
        return switch(item.type){
            case "gun" -> p.gun()==null||p.guns[1]==null||p.gun().magazine==0&&p.ammo.get(p.gun().category)==0;
            case "ammo" -> Arrays.stream(p.guns).anyMatch(g->g!=null&&item.category.equals(g.category))&&p.ammo.get(item.category)<BattleRules.stat(item.category,"maxAmmo");
            case "heal" -> p.heals<2;
            case "chip" -> p.chips<2&&p.gun()!=null&&p.gun().mods.values().stream().mapToInt(Integer::intValue).sum()<4;
            default -> false;
        };
    }
    Circle currentCircle(){double[] c=match.zoneCenter();return new Circle(c[0],c[1],BattleRules.zone(match.elapsed,match.scale)[0]);}
    /** Predict only the publicly announced next circle, never subsequent precomputed centers. */
    Circle forecast(double ahead){
        Circle current=currentCircle();if(!(match.nextZone() instanceof Map<?,?> n))return current;
        double delay=((Number)n.get("in")).doubleValue(),end=0;
        for(var row:BattleRules.DATA.path("zone"))if(row.path("end").asDouble()*match.scale>=match.elapsed&&row.path("to").asDouble()<row.path("from").asDouble()){end=row.path("end").asDouble()*match.scale-match.elapsed;break;}
        double t=Math.clamp((ahead-delay)/Math.max(.05,end-delay),0,1);
        return new Circle(current.x+(((Number)n.get("x")).doubleValue()-current.x)*t,current.z+(((Number)n.get("z")).doubleValue()-current.z)*t,current.radius+(((Number)n.get("radius")).doubleValue()-current.radius)*t);
    }
    Circle destinationCircle(){
        if(match.nextZone() instanceof Map<?,?> n)return new Circle(((Number)n.get("x")).doubleValue(),((Number)n.get("z")).doubleValue(),((Number)n.get("radius")).doubleValue());return currentCircle();
    }
    boolean needsRotation(BattleMatch.Fighter p,Brain b){
        Circle current=currentCircle(),next=destinationCircle();double margin=Math.min(6,current.radius*.18);
        double needed=Math.max(0,Math.hypot(p.x-next.x,p.z-next.z)-next.radius*.65),travel=needed/5.2*1.65+7;
        if(b.mode==Mode.ROTATE)travel=Math.max(travel,remainingRoute(p,b)/5.2+4);
        return !current.safe(p.x,p.z,Math.min(3,margin))||!forecast(travel).safe(p.x,p.z,margin);
    }
    double remainingRoute(BattleMatch.Fighter p,Brain b){double distance=0,x=p.x,z=p.z;for(var point:b.route){distance+=Math.hypot(point[0]-x,point[1]-z);x=point[0];z=point[1];}return distance;}
    boolean safeGoal(double x,double z,double ahead){Circle c=forecast(ahead);return BattleRules.walkable(x,z)&&c.safe(x,z,Math.min(3,c.radius*.15));}
    Point walkableNear(double x,double z,double ahead){
        if(safeGoal(x,z,ahead))return new Point(x,z);
        for(double r:new double[]{1.5,3,5,8})for(int i=0;i<12;i++){double a=i*Math.PI/6,px=x+Math.cos(a)*r,pz=z+Math.sin(a)*r;if(safeGoal(px,pz,ahead))return new Point(px,pz);}
        return null;
    }
    Point rotationGoal(BattleMatch.Fighter p){
        Circle c=destinationCircle();double dx=p.x-c.x,dz=p.z-c.z,d=Math.hypot(dx,dz),r=Math.min(d,c.radius*.55);
        Point preferred=walkableNear(c.x+dx/Math.max(.01,d)*r,c.z+dz/Math.max(.01,d)*r,12);
        if(preferred!=null&&c.safe(preferred.x,preferred.z,Math.min(2,c.radius*.15)))return preferred;
        for(double ring:new double[]{.35,.6,0})for(int i=0;i<16;i++){double a=i*Math.PI/8,x=c.x+Math.cos(a)*c.radius*ring,z=c.z+Math.sin(a)*c.radius*ring;if(BattleRules.walkable(x,z))return new Point(x,z);}
        return new Point(c.x,c.z);
    }
    boolean canSee(BattleMatch.Fighter p,BattleMatch.Fighter enemy){
        return aimPoint(p,enemy)!=null;
    }
    double[] aimPoint(BattleMatch.Fighter p,BattleMatch.Fighter enemy){
        if(enemy==null||!enemy.alive||enemy.left||p==enemy)return null;
        double distance=Math.hypot(enemy.x-p.x,enemy.z-p.z);if(distance>65)return null;
        double bearing=Math.atan2(enemy.x-p.x,p.z-enemy.z)-p.yaw;
        return distance<12||Math.abs(Math.atan2(Math.sin(bearing),Math.cos(bearing)))<Math.toRadians(85)?BattleHitboxes.visiblePoint(p,enemy):null;
    }
    void perceive(BattleMatch.Fighter p,Brain b,long now){
        var enemy=match.players.values().stream().filter(e->canSee(p,e)).min(Comparator.comparingDouble(e->Math.hypot(e.x-p.x,e.z-p.z)-(e.id.equals(b.target)?8:0))).orElse(null);
        b.enemy=enemy==null?null:enemy.id;
        if(enemy!=null){if(!enemy.id.equals(b.target)||now-b.seenAt>6000)b.acquiredAt=now;b.target=enemy.id;b.lastX=enemy.x;b.lastZ=enemy.z;b.seenAt=now;}
        b.aimError=(b.random.nextDouble()-.5)*profile().path("aimError").asDouble();
    }
    Threat threat(Brain b,long now){
        if(b.enemy!=null||b.target!=null&&now-b.seenAt<6000)return new Threat(b.lastX,b.lastZ);
        if(b.hurtAt>0&&now-b.hurtAt<4000)return new Threat(b.hurtX,b.hurtZ);
        if(b.heardUntil>now)return new Threat(b.heardX,b.heardZ);return null;
    }
    void decide(BattleMatch.Fighter p,Brain b,long now){
        perceive(p,b,now);boolean rotate=needsRotation(p,b);Threat threat=threat(b,now);
        for(var item:new ArrayList<>(match.loot))if(useful(p,item)&&Math.hypot(item.x-p.x,item.z-p.z)<=2.6&&BattleMatch.canReachLoot(p,item)){act(p,"pickup",item.id,now);break;}
        var gun=p.gun();
        if(gun!=null&&gun.magazine==0&&p.ammo.get(gun.category)==0){int other=1-p.slot;var spare=p.guns[other];if(spare!=null&&(spare.magazine>0||p.ammo.get(spare.category)>0)){act(p,"slot",other,now);gun=p.gun();}}
        if(gun!=null&&gun.magazine==0&&p.ammo.get(gun.category)>0)act(p,"reload",-1,now);
        if(rotate){if(p.upgradeUntil>0)match.cancelUpgrade(p);p.healUntil=0;b.cover=null;Point point=rotationGoal(p);goal(b,Mode.ROTATE,point.x,point.z);return;}
        if(gun!=null&&(BattleTelemetry.dry(p)||gun.magazine<BattleRules.stat(gun.category,"magazine")*.5&&p.ammo.get(gun.category)<BattleRules.stat(gun.category,"magazine")*.25)){
            var ammo=match.loot.stream().filter(i->i.type.equals("ammo")&&useful(p,i)&&Math.hypot(i.x-p.x,i.z-p.z)<18&&safeGoal(i.x,i.z,8)&&BattleMatch.visible(p.x,p.z,i.x,i.z)).min(Comparator.comparingDouble(i->Math.hypot(i.x-p.x,i.z-p.z))).orElse(null);
            if(ammo!=null){b.cover=null;goal(b,Mode.REARM,ammo.x,ammo.z);return;}
        }
        boolean recentHit=b.hurtAt>0&&now-b.hurtAt<2600;
        if(p.upgradeUntil>0){if(threat!=null||recentHit)match.cancelUpgrade(p);else if(now>=b.upgradeAt)match.choose(p,p.upgradeToken,p.choices.getFirst(),now);}
        else if(threat==null&&gun!=null&&p.chips>0&&gun.mods.values().stream().mapToInt(Integer::intValue).sum()<4){match.openUpgrade(p,now);b.upgradeAt=now+600;}
        if(p.healUntil>now){goal(b,Mode.HEAL,p.x,p.z);return;}
        boolean retreat=threat!=null&&(now<b.retreatUntil||p.hp<38||gun!=null&&gun.magazine==0||gun==null&&(recentHit||b.enemy!=null&&Math.hypot(threat.x-p.x,threat.z-p.z)<14));
        boolean combat=b.enemy!=null||recentHit||b.cover!=null&&b.target!=null&&now-b.seenAt<6000;
        if(threat!=null&&gun!=null&&combat){
            boolean coverValid=b.cover!=null&&now<b.coverUntil&&safeGoal(b.cover.x,b.cover.z,8)&&!BattleMatch.visible(b.cover.x,b.cover.z,threat.x,threat.z);
            if(!coverValid&&now>=b.coverAt){b.cover=chooseCover(p,b,threat,retreat);b.coverAt=now+1200;b.coverUntil=now+6500;b.holdUntil=0;b.peekUntil=0;if(b.cover!=null)b.peek=peekPoint(b.cover,threat,b.side);}
            if(b.cover!=null&&safeGoal(b.cover.x,b.cover.z,8)&&!BattleMatch.visible(b.cover.x,b.cover.z,threat.x,threat.z)){
                if(!retreat&&b.mode==Mode.PEEK&&now<b.peekUntil&&b.peek!=null){goal(b,Mode.PEEK,b.peek.x,b.peek.z);return;}
                if(b.mode==Mode.PEEK){b.holdUntil=now+900+b.random.nextInt(500);b.side=-b.side;b.peek=peekPoint(b.cover,threat,b.side);}
                if(Math.hypot(p.x-b.cover.x,p.z-b.cover.z)>.85){goal(b,retreat?Mode.RETREAT:Mode.SEEK_COVER,b.cover.x,b.cover.z);return;}
                if(p.hp<70&&p.heals>0&&!recentHit){BattleMatch.stop(p);act(p,"heal",-1,now);b.holdUntil=Math.max(b.holdUntil,p.healUntil+600);goal(b,Mode.HEAL,p.x,p.z);return;}
                if(gun.magazine<Math.ceil(BattleRules.stat(gun.category,"magazine")*.65)&&p.ammo.get(gun.category)>0)act(p,"reload",-1,now);
                if(p.reloadUntil>now){b.holdUntil=Math.max(b.holdUntil,p.reloadUntil+500);goal(b,Mode.RELOAD,p.x,p.z);return;}
                if(b.holdUntil==0)b.holdUntil=now+800+b.random.nextInt(500);
                if(!retreat&&now>=b.holdUntil&&b.peek!=null){b.peekAt=now;b.peekUntil=now+1600;goal(b,Mode.PEEK,b.peek.x,b.peek.z);return;}
                if(now<b.holdUntil||retreat){goal(b,Mode.HOLD_COVER,p.x,p.z);return;}b.cover=null;
            }else b.cover=null;
        }
        if(retreat){double dx=p.x-threat.x,dz=p.z-threat.z,d=Math.max(.1,Math.hypot(dx,dz));Point point=walkableNear(p.x+dx/d*8+dz/d*b.side*3,p.z+dz/d*8-dx/d*b.side*3,6);if(point!=null){goal(b,Mode.RETREAT,point.x,point.z);return;}}
        if(threat==null&&p.hp<70&&p.heals>0){BattleMatch.stop(p);act(p,"heal",-1,now);goal(b,Mode.HEAL,p.x,p.z);return;}
        if(gun!=null&&threat==null&&gun.magazine<Math.ceil(BattleRules.stat(gun.category,"magazine")*.5)&&p.ammo.get(gun.category)>0)act(p,"reload",-1,now);
        final var held=gun;
        var loot=match.loot.stream().filter(i->useful(p,i)&&Math.hypot(i.x-p.x,i.z-p.z)<40&&safeGoal(i.x,i.z,12)&&BattleMatch.visible(p.x,p.z,i.x,i.z)).min(Comparator.comparingDouble(i->Math.hypot(i.x-p.x,i.z-p.z)+(i.type.equals("gun")&&held==null?-100:0))).orElse(null);
        if(loot!=null&&(gun==null||threat==null)){goal(b,Mode.LOOT,loot.x,loot.z);return;}
        if(b.enemy!=null&&gun!=null){
            double distance=Math.hypot(threat.x-p.x,threat.z-p.z),preferred=Math.min(28,BattleRules.stat(gun.category,"effectiveRange")*.65),dx=threat.x-p.x,dz=threat.z-p.z,d=Math.max(.1,distance);
            Point point=walkableNear(distance>preferred?threat.x-dx/d*preferred*.8:p.x+dz/d*b.side*3,distance>preferred?threat.z-dz/d*preferred*.8:p.z-dx/d*b.side*3,5);
            if(point!=null){goal(b,Mode.ENGAGE,point.x,point.z);return;}
        }
        if(threat!=null&&gun!=null){double d=Math.hypot(threat.x-p.x,threat.z-p.z);if(d<4){b.heardUntil=0;b.target=null;b.hurtAt=0;}else {Point point=walkableNear(threat.x,threat.z,8);if(point!=null){goal(b,Mode.INVESTIGATE,point.x,point.z);return;}}}
        if(Math.hypot(b.goalX-p.x,b.goalZ-p.z)<2||now>=b.roamAt||!safeGoal(b.goalX,b.goalZ,10)||b.mode!=Mode.PATROL){
            Point selected=null;double best=Double.POSITIVE_INFINITY;
            for(int i=0;i<40&&!ROAM.isEmpty();i++){Point point=ROAM.get(b.random.nextInt(ROAM.size()));double distance=Math.hypot(point.x-p.x,point.z-p.z),score=distance+b.random.nextDouble()*15;if(distance>8&&distance<45&&score<best&&safeGoal(point.x,point.z,12)){best=score;selected=point;}}
            if(selected==null)selected=rotationGoal(p);goal(b,Mode.PATROL,selected.x,selected.z);b.roamAt=now+9000;
        }
    }
    Point chooseCover(BattleMatch.Fighter p,Brain b,Threat threat,boolean retreat){
        var candidates=COVER.stream().filter(c->Math.hypot(c.x-p.x,c.z-p.z)<24&&safeGoal(c.x,c.z,10)&&!BattleMatch.visible(c.x,c.z,threat.x,threat.z))
            .map(c->new Scored(c,Math.hypot(c.x-p.x,c.z-p.z)+(retreat?Math.max(0,12-Math.hypot(c.x-threat.x,c.z-threat.z))*2:peekPoint(c,threat,b.side)==null?9:0))).sorted(Comparator.comparingDouble(Scored::score)).limit(4).toList();
        for(var candidate:candidates){Point c=candidate.point;var route=BattleNavigation.path(p.x,p.z,c.x,c.z,risk());double length=0,x=p.x,z=p.z;for(var point:route){length+=Math.hypot(point[0]-x,point[1]-z);x=point[0];z=point[1];}if(!route.isEmpty()&&length<36)return c;}return null;
    }
    Point peekPoint(Point cover,Threat threat,int side){
        double dx=threat.x-cover.x,dz=threat.z-cover.z,d=Math.max(.1,Math.hypot(dx,dz));
        for(double offset:new double[]{2.2,3.5,5})for(int turn:new int[]{side,-side}){double x=cover.x+dz/d*offset*turn,z=cover.z-dx/d*offset*turn;if(safeGoal(x,z,8)&&BattleNavigation.clear(cover.x,cover.z,x,z)&&BattleMatch.visible(x,z,threat.x,threat.z))return new Point(x,z);}return null;
    }
    BattleNavigation.Risk risk(){Circle c=forecast(10);return (x,z)->1+c.outside(x,z,Math.min(2,c.radius*.1))*.9;}
    void drive(BattleMatch.Fighter p,Brain b,long now){
        var enemy=b.enemy==null?null:match.players.get(b.enemy);var gun=p.gun();double[] aim=aimPoint(p,enemy);boolean sees=aim!=null,healing=p.healUntil>now;
        double dx=0,dz=0;
        if(!healing){
            if(BattleNavigation.clear(p.x,p.z,b.goalX,b.goalZ)&&forecast(10).safe(b.goalX,b.goalZ,1)){dx=b.goalX-p.x;dz=b.goalZ-p.z;b.route.clear();}
            else {
                if(b.pathAt==0||now-b.pathAt>1600||Math.hypot(b.goalX-b.pathX,b.goalZ-b.pathZ)>3){b.route.clear();b.route.addAll(BattleNavigation.path(p.x,p.z,b.goalX,b.goalZ,risk()));b.pathAt=now;b.pathX=b.goalX;b.pathZ=b.goalZ;}
                while(!b.route.isEmpty()&&Math.hypot(b.route.getFirst()[0]-p.x,b.route.getFirst()[1]-p.z)<.65)b.route.removeFirst();
                if(!b.route.isEmpty()){dx=b.route.getFirst()[0]-p.x;dz=b.route.getFirst()[1]-p.z;}
            }
        }
        if(now-b.progressAt>=1800){
            if(!healing&&Math.hypot(b.goalX-p.x,b.goalZ-p.z)>2&&Math.hypot(p.x-b.progressX,p.z-b.progressZ)<.35){
                b.route.clear();b.pathAt=0;b.cover=null;b.coverAt=now+1500;b.roamAt=0;b.stuckRecoveries++;b.side=-b.side;
                Point step=walkableNear(p.x+Math.cos(p.yaw)*b.side*3,p.z+Math.sin(p.yaw)*b.side*3,4);
                if(step!=null&&BattleNavigation.clear(p.x,p.z,step.x,step.z)){goal(b,b.mode,step.x,step.z);b.thinkAt=now+500;dx=step.x-p.x;dz=step.z-p.z;}
            }b.progressAt=now;b.progressX=p.x;b.progressZ=p.z;
        }
        double length=Math.hypot(dx,dz);if(length>.1){dx/=length;dz/=length;}else{dx=0;dz=0;}
        Threat memory=threat(b,now);
        double yaw=sees?Math.atan2(aim[0]-p.x,p.z-aim[2])+b.aimError:memory!=null?Math.atan2(memory.x-p.x,p.z-memory.z):length>.1?Math.atan2(dx,-dz):p.yaw;
        long reacting=now-b.acquiredAt-profile().path("reactionMs").asLong();
        boolean exposed=b.mode==Mode.PEEK||b.mode==Mode.ENGAGE||b.mode==Mode.ROTATE,burst=b.mode==Mode.PEEK?now-b.peekAt<profile().path("burstMs").asLong():reacting>=0&&reacting%profile().path("burstPeriodMs").asLong()<profile().path("burstMs").asLong();
        boolean fire=exposed&&burst&&sees&&gun!=null&&!healing&&p.upgradeUntil==0&&reacting>=0&&Math.hypot(enemy.x-p.x,enemy.z-p.z)<BattleRules.stat(gun.category,"range")*.9;
        double pitch=sees?Math.atan2(aim[1]-BattleLocomotion.eye(p),Math.max(.1,Math.hypot(aim[0]-p.x,aim[2]-p.z))):0;
        match.input(p.id,p.lastSeq+1,dx*Math.cos(yaw)+dz*Math.sin(yaw),-dx*Math.sin(yaw)+dz*Math.cos(yaw),yaw,pitch-(gun!=null?BattleRules.stat(gun.category,"recoilPitch"):0),fire,now);
    }
}
