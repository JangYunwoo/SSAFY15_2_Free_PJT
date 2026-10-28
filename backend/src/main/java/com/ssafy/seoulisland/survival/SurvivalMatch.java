package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** 방 하나의 권위 있는 전투 상태. 모든 호출은 방 잠금 안에서 처리한다. */
final class SurvivalMatch {
    static final double[][] COVER = SurvivalArena.COVER;
    static final double[][] SOLO_COVER = {{-4,3},{4,-3},{-5,-5},{5,5}};
    static final double STEP = .05;
    static double clamp(double value,double low,double high){return Math.max(low,Math.min(high,value));}
    final UUID id = UUID.randomUUID();
    final String name; final int capacity; final long created;
    final boolean solo;
    boolean settled; long resultRetryAt;
    SurvivalResults.Run finalResult;
    double half(){return solo?13:SurvivalArena.HALF;}
    double[][] covers(){return solo?SOLO_COVER:COVER;}
    double bossSpawnRadius(){return solo?10:SurvivalArena.BOSS_SPAWN_RADIUS;}
    final Map<UUID, Fighter> players = new LinkedHashMap<>();
    final List<Mob> mobs = new ArrayList<>(); final List<Bullet> bullets = new ArrayList<>();
    final Random random;
    UUID host; String phase = "waiting"; long startsAt, lastTick, finishedAt; int startingPlayers, nextId=1, rosterVersion;
    double elapsed, spawnAt=.8;
    double nextBossAt=SurvivalBoss.rule("interval");int bossRound,bossKills;

    static final class Input {
        double x,z,yaw,pitch; boolean fire,dash,revive; long at;
    }
    static final class Fighter {
        final UUID id; final String name; final JsonNode art,look;
        final Input input = new Input(); final List<Map<String,Object>> events = new ArrayList<>();
        String socket; long detachedAt, upgradeUntil, invincibleUntil;
        boolean ready, left, down; double x,z,yaw,pitch,hp=5,maxHp=5,damage=1,speed=1,rate=1,xp,needXp=72;
        int level=1,pending,burst=1,pellets=1,burstLeft,kills; double fireAt,burstAt,dashCooldown,dashLeft,reviveProgress;
        int pierce,ricochet,blast,crit,range,dash,sustain,sustainKills;
        UUID reviveTarget;
        double activeSeconds, damageDealt; int revives, qualifiedBossKills;
        long contributionAt;
        final Set<Integer> bossContributions = new HashSet<>();
        final Deque<Integer> rewardLevels = new ArrayDeque<>();
        List<SurvivalRewards.Card> offers = List.of();
        Fighter(UUID id,String name,JsonNode art,JsonNode look,long now) { this.id=id;this.name=name;this.art=art;this.look=look;detachedAt=now; }
        boolean connected() { return socket!=null; }
        boolean targetable(long now) { return !left&&!down&&upgradeUntil<=now; }
        void event(String type,double sx,double sz) { if(events.size()<24) events.add(Map.of("type",type,"source",Map.of("x",sx,"z",sz))); }
    }
    static final class Mob {
        int id; String type; double x,z,hp,maxHp,speed,fireAt;
        int round,attack;String phase="";double until,aimX,aimZ,dx,dz;
        final Set<UUID> contributors = new LinkedHashSet<>();
    }
    static final class Bullet {
        int id; UUID owner; double x,y,z,vx,vy,vz,life,damage,sx,sz; boolean enemy;
        int pierceLeft,bouncesLeft,ricochet,blast;final Set<Integer> hits=new HashSet<>();
        final Set<UUID> warned = new HashSet<>();
    }
    SurvivalMatch(String name,int capacity,long now,Random random) { this(name,capacity,now,random,false); }
    SurvivalMatch(String name,int capacity,long now,Random random,boolean solo) { this.name=name;this.capacity=capacity;this.created=now;this.random=random;this.solo=solo;lastTick=now; }
    synchronized Fighter join(UUID id,String name,JsonNode art,JsonNode look,long now) {
        Fighter existing=players.get(id); if(existing!=null&&!existing.left) return existing;
        require(phase.equals("waiting"),"이미 시작한 방에는 들어갈 수 없어요");
        require(players.size()<capacity,"방이 가득 찼어요");
        Fighter p=new Fighter(id,name,art,look,now); players.put(id,p); if(host==null)host=id;rosterVersion++;return p;
    }
    synchronized void attach(UUID id,String socket,long now) {
        Fighter p=member(id); require(!phase.equals("finished"),"종료된 게임이에요");
        require(p.connected()||now-p.detachedAt<=30_000,"재접속 시간이 끝났어요"); p.socket=socket;p.detachedAt=0;p.input.at=0;
    }
    synchronized void detach(UUID id,String socket,long now) { Fighter p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){p.socket=null;p.detachedAt=now;stop(p);} }
    synchronized void leave(UUID id,long now) {
        Fighter p=players.get(id);if(p==null)return;stop(p);p.socket=null;p.left=true;p.down=true;
        if(phase.equals("waiting")){players.remove(id);host=players.keySet().stream().findFirst().orElse(null);rosterVersion++;}
        endIfNeeded(now);
    }
    synchronized void ready(UUID id,boolean ready) { require(phase.equals("waiting"),"대기 중에만 준비할 수 있어요");member(id).ready=ready; }
    synchronized void start(UUID id,long now) {
        require(Objects.equals(id,host),"방장만 시작할 수 있어요");require(phase.equals("waiting"),"이미 시작했어요");
        require(players.size()>=(solo?1:2)&&players.values().stream().allMatch(p->p.ready&&p.connected()),"2명 이상 모두 연결하고 준비해 주세요");
        startingPlayers=players.size();int n=0;for(Fighter p:players.values()){double a=n++*Math.PI*2/startingPlayers;p.x=solo?0:Math.cos(a)*3;p.z=solo?0:Math.sin(a)*3;stop(p);}
        phase="countdown";startsAt=now+3_000;lastTick=startsAt;
    }
    synchronized void input(UUID id,double x,double z,double yaw,double pitch,boolean fire,boolean dash,boolean revive,long now) {
        Fighter p=member(id); if(!phase.equals("playing"))return;
        if(!Double.isFinite(x)||!Double.isFinite(z)||!Double.isFinite(yaw)||!Double.isFinite(pitch))return;
        Input i=p.input;i.x=clamp(x,-1,1);i.z=clamp(z,-1,1);i.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));i.pitch=clamp(pitch,-1.1,1.1);
        i.fire=fire;i.dash|=dash;i.revive=revive;i.at=now;
    }
    synchronized void choose(UUID id,String rewardId,long now) {
        Fighter p=member(id);require(!p.down&&!p.left&&p.pending>0&&p.upgradeUntil>0,"지금은 강화할 수 없어요");
        if(now>=p.upgradeUntil){autoUpgrade(p,now);return;}
        SurvivalRewards.Card card=p.offers.stream().filter(c->c.id().equals(rewardId)).findFirst().orElseThrow(()->new IllegalArgumentException("선택할 수 없는 강화예요"));
        consumeReward(p,card);
    }
    void ensureOffers(Fighter p) {
        if(p.pending>0&&p.offers.isEmpty()){int level=p.rewardLevels.isEmpty()?p.level-p.pending+1:p.rewardLevels.getFirst();p.offers=level<0?SurvivalRewards.boss(p):SurvivalRewards.roll(p,level,random);}
    }
    void consumeReward(Fighter p,SurvivalRewards.Card card) {
        SurvivalRewards.apply(p,card);p.pending--;p.rewardLevels.pollFirst();p.offers=List.of();
        if(p.pending==0)p.upgradeUntil=0;else ensureOffers(p);
    }
    void autoUpgrade(Fighter p,long now){if(!p.down&&p.upgradeUntil>0&&now>=p.upgradeUntil){while(p.pending>0){ensureOffers(p);consumeReward(p,p.offers.stream().max(Comparator.comparingInt(SurvivalRewards::rank)).orElseThrow());}}}
    void openUpgrade(Fighter p,long now){if(!p.down&&!p.left&&p.pending>0){ensureOffers(p);if(p.upgradeUntil==0){p.upgradeUntil=solo?Long.MAX_VALUE:now+8_000;stop(p);}}}
    static void stop(Fighter p){p.input.x=p.input.z=0;p.input.fire=p.input.dash=p.input.revive=false;p.burstLeft=0;p.reviveProgress=0;p.reviveTarget=null;}
    void hurt(Fighter p,double sx,double sz,long now){
        if(!p.targetable(now)||now<p.invincibleUntil||p.dashLeft>0)return;
        p.hp=Math.max(0,p.hp-1);p.invincibleUntil=now+1_100;p.reviveProgress=0;p.reviveTarget=null;p.event("hurt",sx,sz);
        if(p.hp==0){p.down=true;p.upgradeUntil=0;stop(p);}
    }
    /** 한 몬스터의 경험치 12를 피해를 준 고유 플레이어에게 동일하게 분배한다. */
    void award(Mob mob,UUID killer,long now){
        List<Fighter> credited=mob.contributors.stream().map(players::get).filter(Objects::nonNull).filter(p->!p.left).toList();
        if(!credited.isEmpty())for(Fighter p:credited){p.xp+=12.0/credited.size();while(p.xp+1e-8>=p.needXp){p.level++;p.needXp+=72+(p.level-1)*24;p.pending++;p.rewardLevels.addLast(p.level);}openUpgrade(p,now);}
        Fighter k=players.get(killer);if(k!=null){k.kills++;if(k.sustain>0&&!k.down&&++k.sustainKills>=SurvivalRewards.sustainNeed(k)){k.sustainKills=0;k.hp=Math.min(k.maxHp,k.hp+1);}}
    }
    synchronized void tick(long now){
        for(Fighter p:new ArrayList<>(players.values()))if(!p.left&&!p.connected()&&now-p.detachedAt>=30_000)leave(p.id,now);
        if(phase.equals("countdown")&&now>=startsAt){phase="playing";lastTick=now-50;}
        if(!phase.equals("playing")){lastTick=now;return;}
        double dt=Math.min(.1,Math.max(0,(now-lastTick)/1000.0));lastTick=now;
        // Solo choices pause combat and the scoring clock; coop choices pause only that player.
        if(solo&&players.values().stream().anyMatch(p->!p.down&&p.pending>0)){for(Fighter p:players.values())openUpgrade(p,now);return;}
        elapsed+=dt;
        for(Fighter p:players.values()){
            autoUpgrade(p,now);openUpgrade(p,now);p.yaw=p.input.yaw;p.pitch=p.input.pitch;
            p.dashCooldown=Math.max(0,p.dashCooldown-dt);p.dashLeft=Math.max(0,p.dashLeft-dt);
            if(!p.connected()||now-p.input.at>350){stop(p);continue;}
            if(!p.targetable(now))continue;
            Input i=p.input;
            if((i.fire||i.revive||Math.hypot(i.x,i.z)>.05)&&p.contributionAt>0&&now-p.contributionAt<=15_000)p.activeSeconds+=dt;
            double length=Math.max(1,Math.hypot(i.x,i.z));
            if(i.dash&&p.dashCooldown==0&&length>0&&(i.x!=0||i.z!=0)){p.dashLeft=.18;p.dashCooldown=2-SurvivalRewards.extra("dashReduction")*p.dash;}i.dash=false;
            double speed=p.dashLeft>0?18:5.2*p.speed, dx=(i.x*Math.cos(p.yaw)-i.z*Math.sin(p.yaw))/length*speed*dt,dz=(i.x*Math.sin(p.yaw)+i.z*Math.cos(p.yaw))/length*speed*dt;
            movePlayer(p,dx,dz,half(),covers());shoot(p,now);
        }
        double stage=Math.floor(elapsed/30),interval=Math.max(.22,1.6*Math.pow(.85,stage))/(1+.45*(startingPlayers-1));
        int cap=Math.min(80,(18+(int)stage*3)+6*(startingPlayers-1));
        if(elapsed>=nextBossAt&&mobs.stream().noneMatch(m->SurvivalBoss.isBoss(m)&&m.hp>0))SurvivalBoss.spawn(this);
        boolean bossActive=mobs.stream().anyMatch(m->SurvivalBoss.isBoss(m)&&m.hp>0);
        if(!bossActive&&elapsed>=spawnAt&&mobs.size()<cap){spawn(now);spawnAt=elapsed+interval;}
        for(Mob m:mobs){
            Fighter target=players.values().stream().filter(p->p.targetable(now)).min(Comparator.comparingDouble(p->Math.hypot(p.x-m.x,p.z-m.z))).orElse(null);
            if(target==null)continue;double dx=target.x-m.x,dz=target.z-m.z,d=Math.hypot(dx,dz);
            if(SurvivalBoss.isBoss(m)){SurvivalBoss.tick(this,m,target,dt,now);continue;}
            if(!m.type.equals("shooter")||d>6){double step=m.speed*dt;double nx=m.x+dx/Math.max(.001,d)*step,nz=m.z+dz/Math.max(.001,d)*step;if(walkable(nx,m.z,.46,half(),covers()))m.x=nx;if(walkable(m.x,nz,.46,half(),covers()))m.z=nz;}
            if(d<.82)hurt(target,m.x,m.z,now);
            if(m.type.equals("shooter")&&elapsed>=m.fireAt){m.fireAt=elapsed+Math.max(.85,2.6-stage*.1);double speed=Math.min(11.5,6+stage*.25);Bullet b=new Bullet();b.id=nextId++;b.enemy=true;b.x=b.sx=m.x;b.z=b.sz=m.z;b.y=.95;b.vx=dx/Math.max(.001,d)*speed;b.vz=dz/Math.max(.001,d)*speed;b.life=4;bullets.add(b);}
        }
        for(Bullet b:bullets){
            if(b.life<=0)continue;
            if(!b.enemy){playerBullet(b,dt,now);b.life-=dt;continue;}
            if(b.enemy){for(Fighter p:players.values())if(p.targetable(now)&&!b.warned.contains(p.id)){
                double horizon=Math.min(.9,b.life), hit=sphere(b.x,b.y,b.z,b.x+b.vx*horizon,b.y+b.vy*horizon,b.z+b.vz*horizon,p.x,.95,p.z,.48);
                if(hit>=0&&roomCoverHit(b.x,b.y,b.z,b.x+b.vx*horizon,b.y+b.vy*horizon,b.z+b.vz*horizon)>hit){b.warned.add(p.id);p.event("threat",b.sx,b.sz);}
            }}
            double x=b.x+b.vx*dt,y=b.y+b.vy*dt,z=b.z+b.vz*dt,first=roomCoverHit(b.x,b.y,b.z,x,y,z);Fighter player=null;
            for(Fighter p:players.values())if(p.targetable(now)){double hit=sphere(b.x,b.y,b.z,x,y,z,p.x,.95,p.z,.44);if(hit>=0&&hit<first){first=hit;player=p;}}
            if(first<=1){b.life=0;if(player!=null)hurt(player,b.sx,b.sz,now);}
            b.x=x;b.y=y;b.z=z;b.life-=dt;
        }
        bullets.removeIf(b->b.life<=0);mobs.removeIf(m->m.hp<=0);
        for(Fighter p:players.values())revive(p,dt,now);
        endIfNeeded(now);
    }
    void moveMob(Mob m,double dx,double dz){moveMob(m,dx,dz,false);}
    void moveMob(Mob m,double dx,double dz,boolean ignoreCover){
        double radius=SurvivalBoss.radius(m);
        boolean escaping=SurvivalBoss.isBoss(m)&&Arrays.stream(covers()).anyMatch(c->Math.hypot(c[0]-m.x,c[1]-m.z)<1.05+radius);
        if(ignoreCover||escaping){m.x=clamp(m.x+dx,-half()+radius,half()-radius);m.z=clamp(m.z+dz,-half()+radius,half()-radius);return;}
        int steps=Math.max(1,(int)Math.ceil(Math.hypot(dx,dz)/.12));
        for(int i=0;i<steps;i++){if(walkable(m.x+dx/steps,m.z,radius,half(),covers()))m.x+=dx/steps;if(walkable(m.x,m.z+dz/steps,radius,half(),covers()))m.z+=dz/steps;}
    }
    void damageMob(Mob m,double amount,UUID owner,long now){
        if(m.hp<=0)return;
        Fighter attacker=players.get(owner);
        if(attacker!=null&&!attacker.left){attacker.damageDealt+=Math.min(m.hp,amount);attacker.contributionAt=now;if(SurvivalBoss.isBoss(m))attacker.bossContributions.add(m.round);}
        m.hp-=amount*(SurvivalBoss.isBoss(m)?SurvivalBoss.rule(m.phase.equals("recover")?"weakness":"armor"):1);m.contributors.add(owner);
        if(m.hp>0)return;
        if(SurvivalBoss.isBoss(m)){
            for(Fighter p:players.values())if(!p.left&&p.bossContributions.contains(m.round))p.qualifiedBossKills++;
            bossKills++;nextBossAt=elapsed+SurvivalBoss.rule("interval");for(Bullet b:bullets)if(b.enemy)b.life=0;
            for(Fighter p:players.values())if(!p.left){p.pending++;p.rewardLevels.addLast(-m.round);openUpgrade(p,now);p.event("bossDefeated",m.x,m.z);}
        }
        award(m,owner,now);
    }
    boolean clearShot(Mob from,Mob to){return roomCoverHit(from.x,SurvivalCombat.height(from,elapsed),from.z,to.x,SurvivalCombat.height(to,elapsed),to.z)>1;}
    void playerBullet(Bullet b,double dt,long now){
        double left=dt;
        for(int n=0;n<8&&left>1e-6&&b.life>0;n++){
            double x=b.x+b.vx*left,y=b.y+b.vy*left,z=b.z+b.vz*left,first=roomCoverHit(b.x,b.y,b.z,x,y,z);Mob hit=null;
            for(Mob m:mobs)if(m.hp>0&&!b.hits.contains(m.id)){double t=sphere(b.x,b.y,b.z,x,y,z,m.x,SurvivalCombat.height(m,elapsed),m.z,SurvivalBoss.radius(m)+SurvivalCombat.bulletRadius());if(t>=0&&t<first){first=t;hit=m;}}
            if(first>1){b.x=x;b.y=y;b.z=z;break;}
            b.x+=(x-b.x)*first;b.y+=(y-b.y)*first;b.z+=(z-b.z)*first;
            if(hit==null){b.life=0;break;}
            b.hits.add(hit.id);damageMob(hit,b.damage,b.owner,now);
            if(b.blast>0){
                double radius=SurvivalBoss.blastRadius(b.blast);
                for(Mob other:mobs)if(other!=hit&&other.hp>0&&Math.hypot(other.x-hit.x,other.z-hit.z)<=radius&&clearShot(hit,other))damageMob(other,b.damage*SurvivalBoss.blastPower(b.blast),b.owner,now);
                Fighter owner=players.get(b.owner);if(owner!=null&&owner.events.size()<24)owner.events.add(Map.of("type","blast","source",Map.of("x",hit.x,"z",hit.z),"radius",radius));
            }
            left*=1-first;
            if(b.pierceLeft>0){b.pierceLeft--;continue;}
            if(b.bouncesLeft>0){
                Mob next=null;double closest=6;
                for(Mob other:mobs){double d=Math.hypot(other.x-hit.x,other.z-hit.z);if(other.hp>0&&!b.hits.contains(other.id)&&d<=closest&&clearShot(hit,other)){next=other;closest=d;}}
                if(next!=null){double dx=next.x-b.x,dy=SurvivalCombat.height(next,elapsed)-b.y,dz=next.z-b.z,d=Math.max(.001,Math.sqrt(dx*dx+dy*dy+dz*dz)),speed=Math.sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz);b.vx=dx/d*speed;b.vy=dy/d*speed;b.vz=dz/d*speed;b.damage*=Math.min(.95,.65+.05*b.ricochet);b.bouncesLeft--;continue;}
            }
            b.life=0;
        }
    }
    void spawn(long now){
        double a=random.nextDouble()*Math.PI*2,x=Math.cos(a)*(solo?12.5:SurvivalArena.SPAWN_RADIUS),z=Math.sin(a)*(solo?12.5:SurvivalArena.SPAWN_RADIUS);
        if(players.values().stream().filter(p->!p.left).anyMatch(p->Math.hypot(p.x-x,p.z-z)<5))return;
        double stage=Math.floor(elapsed/30),roll=random.nextDouble();Mob m=new Mob();m.id=nextId++;m.x=x;m.z=z;
        m.type=elapsed>25&&roll>.7?"shooter":elapsed>12&&roll<.3?"runner":"chaser";
        m.hp=m.maxHp=(m.type.equals("runner")?1.5:2.5)*Math.pow(1.18,stage)*(1+.25*(startingPlayers-1));
        m.speed=(m.type.equals("runner")?3:m.type.equals("shooter")?1.2:1.7)*Math.min(1.85,1+stage*.035);m.fireAt=elapsed+1.8;mobs.add(m);
    }
    void shoot(Fighter p,long now){
        boolean next=p.burstLeft>0;
        if(next){if(elapsed<p.burstAt)return;p.burstLeft--;p.burstAt=elapsed+.09;}
        else{if(!p.input.fire||elapsed<p.fireAt)return;p.burstLeft=p.burst-1;p.burstAt=elapsed+.09;p.fireAt=elapsed+(p.burst-1)*.09+.28/p.rate;}
        double speed=24*(1+SurvivalRewards.extra("rangeSpeed")*p.range);
        for(int n=0;n<p.pellets;n++){double yaw=p.yaw+(n-(p.pellets-1)/2.0)*.075;Bullet b=new Bullet();b.id=nextId++;b.owner=p.id;b.x=p.x;b.z=p.z;b.y=1.25;b.vx=Math.sin(yaw)*Math.cos(p.pitch)*speed;b.vy=Math.sin(p.pitch)*speed;b.vz=-Math.cos(yaw)*Math.cos(p.pitch)*speed;b.life=1.8*(1+SurvivalRewards.extra("rangeLife")*p.range);b.damage=1.5*p.damage*SurvivalBoss.specialDamage(p)*(p.crit>0&&random.nextDouble()<p.crit*SurvivalRewards.extra("critChance")?2:1);b.pierceLeft=Math.min(4,p.pierce);b.bouncesLeft=Math.min(3,p.ricochet);b.ricochet=p.ricochet;b.blast=p.blast;bullets.add(b);}
        p.event("shot",p.x,p.z);
    }
    void revive(Fighter p,double dt,long now){
        if(!p.connected()||!p.targetable(now)||!p.input.revive||p.input.fire||Math.hypot(p.input.x,p.input.z)>.05||now-p.input.at>350){p.reviveProgress=0;p.reviveTarget=null;return;}
        Fighter target=players.values().stream().filter(t->t.down&&!t.left&&Math.hypot(p.x-t.x,p.z-t.z)<=2).min(Comparator.comparingDouble(t->Math.hypot(p.x-t.x,p.z-t.z))).orElse(null);
        if(target==null){p.reviveProgress=0;p.reviveTarget=null;return;}
        if(!target.id.equals(p.reviveTarget))p.reviveProgress=0;p.reviveTarget=target.id;p.reviveProgress+=dt;
        if(p.reviveProgress>=3){p.revives++;p.contributionAt=now;
            if(mobs.stream().anyMatch(m->SurvivalBoss.isBoss(m)&&m.hp>0))p.bossContributions.add(bossRound);
            target.down=false;target.hp=Math.min(2,target.maxHp);target.invincibleUntil=now+2_000;p.reviveProgress=0;p.reviveTarget=null;openUpgrade(target,now);}
    }
    void endIfNeeded(long now){if((phase.equals("playing")||phase.equals("countdown"))&&players.values().stream().noneMatch(p->!p.left&&!p.down)){phase="finished";finishedAt=now;finalResult=SurvivalResults.snapshot(this);players.values().forEach(SurvivalMatch::stop);}}
    double roomCoverHit(double ax,double ay,double az,double bx,double by,double bz){return coverHit(ax,ay,az,bx,by,bz,covers());}
    static void movePlayer(Fighter p,double dx,double dz){movePlayer(p,dx,dz,SurvivalArena.HALF,COVER);}
    static void movePlayer(Fighter p,double dx,double dz,double half,double[][] covers){int steps=Math.max(1,(int)Math.ceil(Math.hypot(dx,dz)/.15));for(int n=0;n<steps;n++){if(walkable(p.x+dx/steps,p.z,.36,half,covers))p.x+=dx/steps;if(walkable(p.x,p.z+dz/steps,.36,half,covers))p.z+=dz/steps;}}
    static boolean walkable(double x,double z,double r){return walkable(x,z,r,SurvivalArena.HALF,COVER);}
    static boolean walkable(double x,double z,double r,double half,double[][] covers){if(Math.abs(x)>half-r||Math.abs(z)>half-r)return false;for(double[]c:covers)if(Math.hypot(x-c[0],z-c[1])<1.05+r)return false;return true;}
    static double sphere(double ax,double ay,double az,double bx,double by,double bz,double x,double y,double z,double r){double dx=bx-ax,dy=by-ay,dz=bz-az,ox=ax-x,oy=ay-y,oz=az-z,c=ox*ox+oy*oy+oz*oz-r*r;if(c<=0)return 0;double len=dx*dx+dy*dy+dz*dz;if(len==0)return-1;double dot=ox*dx+oy*dy+oz*dz,disc=dot*dot-len*c;if(disc<0)return-1;double t=(-dot-Math.sqrt(disc))/len;return t>=0&&t<=1?t:-1;}
    static double coverHit(double ax,double ay,double az,double bx,double by,double bz){return coverHit(ax,ay,az,bx,by,bz,COVER);}
    static double coverHit(double ax,double ay,double az,double bx,double by,double bz,double[][] covers){double first=2;for(double[]c:covers){double near=0,far=1;double[]a={ax,ay,az},b={bx,by,bz},low={c[0]-.79-SurvivalCombat.bulletRadius(),-SurvivalCombat.bulletRadius(),c[1]-.79-SurvivalCombat.bulletRadius()},high={c[0]+.79+SurvivalCombat.bulletRadius(),1.3+SurvivalCombat.bulletRadius(),c[1]+.79+SurvivalCombat.bulletRadius()};for(int n=0;n<3;n++){double d=b[n]-a[n];if(Math.abs(d)<1e-9){if(a[n]<low[n]||a[n]>high[n]){near=2;break;}}else{double t0=(low[n]-a[n])/d,t1=(high[n]-a[n])/d;near=Math.max(near,Math.min(t0,t1));far=Math.min(far,Math.max(t0,t1));}}if(near<=far)first=Math.min(first,near);}return first;}
    Fighter member(UUID id){Fighter p=players.get(id);require(p!=null&&!p.left,"방 참가자가 아니에요");return p;}
    static void require(boolean ok,String message){if(!ok)throw new IllegalArgumentException(message);}
    synchronized Map<String,Object> view(UUID you,long now,boolean roster){
        Map<String,Object> r=new LinkedHashMap<>();r.put("id",id);r.put("name",name);r.put("capacity",capacity);r.put("mode",solo?"solo":"coop");r.put("host",host==null?"":host);r.put("phase",phase);r.put("elapsed",elapsed);r.put("stage",(int)(elapsed/30)+1);r.put("countdown",Math.max(0,(startsAt-now)/1000.0));r.put("rosterVersion",rosterVersion);
        List<Map<String,Object>> ps=new ArrayList<>();
        for(Fighter p:players.values()){if(p.left)continue;Map<String,Object> v=new LinkedHashMap<>();v.put("id",p.id);v.put("name",p.name);v.put("connected",p.connected());v.put("ready",p.ready);v.put("x",p.x);v.put("z",p.z);v.put("yaw",p.yaw);v.put("pitch",p.pitch);v.put("hp",p.hp);v.put("maxHp",p.maxHp);v.put("state",p.down?"down":p.upgradeUntil>now?"upgrading":"alive");v.put("level",p.level);v.put("xp",p.xp);v.put("needXp",p.needXp);v.put("pending",p.pending);v.put("upgradeMs",Math.max(0,p.upgradeUntil-now));v.put("choices",p.id.equals(you)?p.offers:List.of());v.put("crit",p.crit);v.put("range",p.range);v.put("dash",p.dash);v.put("sustain",p.sustain);v.put("pierce",p.pierce);v.put("ricochet",p.ricochet);v.put("blast",p.blast);v.put("damage",p.damage);v.put("burstCount",p.burst);v.put("pellets",p.pellets);v.put("fireRate",p.rate);v.put("speed",p.speed);v.put("kills",p.kills);v.put("dashCooldown",p.dashCooldown);v.put("reviveProgress",p.reviveProgress/3);v.put("reviveTarget",p.reviveTarget==null?"":p.reviveTarget);
            if(roster){v.put("art",p.art);v.put("look",p.look);}ps.add(v);
        }r.put("players",ps);r.put("you",you);
        r.put("score",SurvivalResults.score((int)elapsed,players.values().stream().mapToInt(p->p.kills).sum(),bossKills));
        r.put("bossKills",bossKills);r.put("nextBossIn",Double.isFinite(nextBossAt)?Math.max(0,nextBossAt-elapsed):0);
        r.put("enemies",mobs.stream().map(m->{Map<String,Object>v=new LinkedHashMap<>();v.put("id",m.id);v.put("x",m.x);v.put("z",m.z);v.put("hp",m.hp);v.put("maxHp",m.maxHp);v.put("type",m.type);v.put("round",m.round);v.put("phase",m.phase);v.put("aimX",m.aimX);v.put("aimZ",m.aimZ);return v;}).toList());
        r.put("bullets",bullets.stream().map(b->{Map<String,Object>v=new LinkedHashMap<>();v.put("id",b.id);v.put("x",b.x);v.put("y",b.y);v.put("z",b.z);v.put("vx",b.vx);v.put("vz",b.vz);v.put("enemy",b.enemy);v.put("effect",b.blast>0?"blast":b.ricochet>0?"ricochet":b.pierceLeft>0?"pierce":"normal");return v;}).toList());
        Fighter me=players.get(you);r.put("events",me==null?List.of():List.copyOf(me.events));if(me!=null)me.events.clear();return r;
    }
    synchronized Map<String,Object> summary(){return Map.of("id",id,"name",name,"count",players.values().stream().filter(p->!p.left).count(),"capacity",capacity,"phase",phase);}
}
