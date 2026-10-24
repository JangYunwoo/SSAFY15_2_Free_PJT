package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** Authoritative, fixed-step battle simulation. No cosmetic pixel or anchor participates in combat. */
final class BattleMatch {
    final UUID id=UUID.randomUUID();
    final long created;
    final Map<UUID,Fighter> players=new LinkedHashMap<>();
    final List<Item> loot=new ArrayList<>();
    final List<Bullet> bullets=new ArrayList<>();
    final Random random;
    UUID host;
    String phase="waiting";
    long startsAt,finishedAt,lastStep,lastBroadcast;
    double elapsed,scale=1;
    int nextId,rosterVersion;
    final Set<Integer> supplies=new HashSet<>();
    final List<double[]> zoneCenters=new ArrayList<>();
    boolean practice;
    BattleBots bots;

    static final class Gun {
        final String id=UUID.randomUUID().toString(),category;
        int magazine;
        int burst;double lastFired=-10;
        final Map<String,Integer> mods=new LinkedHashMap<>();
        Gun(String category){BattleRules.category(category);this.category=category;magazine=(int)BattleRules.stat(category,"magazine");}
        double damage(){return BattleRules.stat(category,"damage")*(1+.1*mods.getOrDefault("power",0));}
        double reload(){return BattleRules.stat(category,"reload")*(1-.1*mods.getOrDefault("reload",0));}
        double spread(){return BattleRules.stat(category,"spread")*(1-.1*mods.getOrDefault("stable",0));}
        double shotSpread(double now){
            if(!category.equals("rifle"))return spread();
            burst=now-lastFired>BattleRules.stat(category,"burstReset")?1:burst+1;lastFired=now;
            return spread()*Math.min(BattleRules.stat(category,"burstSpreadMax"),1+(burst-1)*BattleRules.stat(category,"burstSpreadGrowth"));
        }
        Object view(){return map("id",id,"category",category,"magazine",magazine,"mods",new LinkedHashMap<>(mods));}
    }
    static final class Fighter {
        final UUID id;final String name;final JsonNode art,look;
        final Gun[] guns=new Gun[2];
        final Map<String,Integer> ammo=new LinkedHashMap<>(Map.of("pistol",0,"rifle",0,"shotgun",0));
        double x,z,yaw,pitch,hp=100,damage,survived,ix,iz,fireAt;
        boolean alive=true,left,fire,bot;
        int slot,heals,chips,kills,placement;
        long detachedAt,inputAt,lastSeq=-1,processedSeq=-1,reloadUntil,healUntil,upgradeUntil;
        String socket,reloadGun,upgradeGun,upgradeToken;
        List<String> choices=List.of();
        final ArrayDeque<Map<String,Object>> events=new ArrayDeque<>();
        Fighter(UUID id,String name,JsonNode art,JsonNode look,long now){this.id=id;this.name=name;this.art=art;this.look=look;detachedAt=now;}
        Gun gun(){return guns[slot];}
        boolean connected(){return bot||socket!=null;}
        void event(String type,String text){if(events.size()<20)events.add(map("type",type,"text",text));}
    }
    static final class Item {
        int id;String type,category;double x,z;int amount;Gun gun;
        Object view(){return map("id",id,"type",type,"category",category==null?"":category,"x",x,"z",z,"amount",amount,"gun",gun==null?null:gun.view());}
    }
    static final class Bullet {
        int id;UUID owner;double x,y,z,vx,vy,vz,life,damage,range,travel;String category;
        Object view(){return map("id",id,"x",x,"y",y,"z",z,"vx",vx,"vy",vy,"vz",vz);}
    }
    BattleMatch(long now,Random random){created=now;lastStep=now;this.random=random;}
    synchronized void join(UUID id,String name,JsonNode art,JsonNode look,long now){
        require(phase.equals("waiting")&&players.size()<8,"참가할 수 없는 방이에요");
        if(players.containsKey(id))return;
        players.put(id,new Fighter(id,name,art,look,now));if(host==null)host=id;rosterVersion++;
    }
    synchronized void addPracticeBots(long now){
        require(phase.equals("waiting")&&players.size()==1,"혼자 시작하는 연습방에서만 봇을 추가할 수 있어요");
        practice=true;
        JsonNode empty=new tools.jackson.databind.json.JsonMapper().readTree("{}");
        for(int i=1;i<=7;i++){UUID botId=UUID.randomUUID();Fighter p=new Fighter(botId,"[BOT] 연습봇 "+i,empty,null,now);p.bot=true;players.put(botId,p);}
        bots=new BattleBots(this);rosterVersion++;
    }
    synchronized void attach(UUID id,String socket,long now){
        Fighter p=member(id);require(!p.left,"이미 퇴장했어요");require(p.connected()||now-p.detachedAt<30_000,"재접속 시간이 끝났어요");
        p.socket=socket;p.detachedAt=0;stop(p);
    }
    synchronized void detach(UUID id,String socket,long now){
        Fighter p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){p.socket=null;p.detachedAt=now;stop(p);}
    }
    synchronized void leave(UUID id,long now){
        Fighter p=players.get(id);if(p==null||p.left)return;
        stop(p);p.left=true;p.socket=null;
        if(phase.equals("waiting")){players.remove(id);host=players.keySet().stream().findFirst().orElse(null);rosterVersion++;}
        else {eliminate(p);resolveDeaths(now);}
    }
    boolean canStart(){return phase.equals("waiting")&&players.size()>=4&&players.values().stream().allMatch(Fighter::connected);}
    synchronized void start(long now){
        require(canStart(),"4명 이상 모두 연결되어야 시작할 수 있어요");
        scale=players.size()==4?.75:1;int i=0,n=players.size();
        planZones();
        for(Fighter p:players.values()){
            double a=i++*Math.PI*2/n;p.x=Math.cos(a)*80*scale;p.z=Math.sin(a)*80*scale;p.yaw=a-Math.PI/2;
            add("gun",p.x+Math.cos(a+Math.PI/2)*5,p.z+Math.sin(a+Math.PI/2)*5,new String[]{"pistol","rifle","shotgun"}[(i-1)%3],1);
        }
        for(int j=0;j<48;j++){
            double a=random.nextDouble()*Math.PI*2,r=10+random.nextDouble()*57*scale,x=Math.cos(a)*r,z=Math.sin(a)*r;
            if(!BattleRules.walkable(x,z))continue;
            String type=j%5==0?"gun":j%5==1?"heal":j%5==2?"chip":"ammo";
            add(type,x,z,new String[]{"pistol","rifle","shotgun"}[j%3],type.equals("ammo")?24:1);
        }
        phase="countdown";startsAt=now+3_000;lastStep=startsAt;rosterVersion++;
    }
    void add(String type,double x,double z,String category,int amount){
        Item it=new Item();it.id=++nextId;it.type=type;it.x=x;it.z=z;it.category=category;it.amount=amount;
        if(type.equals("gun")){it.gun=new Gun(category);it.amount=(int)BattleRules.stat(category,"magazine");}loot.add(it);
    }
    synchronized void input(UUID id,long seq,double x,double z,double yaw,double pitch,boolean fire,long now){
        Fighter p=member(id);if(!phase.equals("playing")||!p.alive||seq<=p.lastSeq)return;
        if(!Double.isFinite(x)||!Double.isFinite(z)||!Double.isFinite(yaw)||!Double.isFinite(pitch))return;
        p.lastSeq=seq;p.ix=Math.clamp(x,-1,1);p.iz=Math.clamp(z,-1,1);p.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));p.pitch=Math.clamp(pitch,-1.1,1.1);
        p.fire=fire;p.inputAt=now;
        if(Math.hypot(x,z)>.01||fire)p.healUntil=0;
    }
    synchronized void action(UUID id,String type,int target,String token,String choice,long now){
        Fighter p=member(id);require(phase.equals("playing")&&p.alive&&!p.left,"지금은 조작할 수 없어요");
        switch(type){
            case "pickup" -> pickup(p,target);
            case "slot" -> {require(target>=0&&target<2,"슬롯이 올바르지 않아요");if(p.slot!=target){p.slot=target;cancelGunAction(p);} }
            case "drop" -> {if(p.gun()!=null){drop(p,p.slot);cancelGunAction(p);} }
            case "reload" -> {Gun g=p.gun();if(g!=null&&p.reloadUntil==0&&g.magazine<BattleRules.stat(g.category,"magazine")&&p.ammo.get(g.category)>0){p.healUntil=0;p.reloadGun=g.id;p.reloadUntil=now+Math.round(g.reload()*1000);} }
            case "heal" -> {if(p.hp<100&&p.heals>0&&p.healUntil==0){p.reloadUntil=0;p.healUntil=now+3_000;p.fire=false;} }
            case "upgradeOpen" -> openUpgrade(p,now);
            case "upgrade" -> choose(p,token,choice,now);
            default -> throw new IllegalArgumentException("알 수 없는 조작이에요");
        }
    }
    void pickup(Fighter p,int id){
        Item it=loot.stream().filter(i->i.id==id).findFirst().orElseThrow(()->new IllegalArgumentException("이미 다른 사람이 주웠어요"));
        require(Math.hypot(it.x-p.x,it.z-p.z)<=2.6&&visible(p.x,p.z,it.x,it.z),"가까이 다가가서 주워 주세요");
        switch(it.type){
            case "gun" -> {int slot=p.guns[0]==null?0:p.guns[1]==null?1:p.slot;if(p.guns[slot]!=null)drop(p,slot);p.guns[slot]=it.gun;p.slot=slot;cancelGunAction(p);
                int cap=(int)BattleRules.stat(it.gun.category,"maxAmmo");p.ammo.compute(it.gun.category,(k,v)->Math.min(cap,v+it.amount));rosterVersion++;}
            case "ammo" -> {int cap=(int)BattleRules.stat(it.category,"maxAmmo"),old=p.ammo.get(it.category);require(old<cap,"이 탄약은 가득 찼어요");p.ammo.put(it.category,Math.min(cap,old+it.amount));}
            case "heal" -> {require(p.heals<2,"회복 슬롯이 가득 찼어요");p.heals++;}
            case "chip" -> {require(p.chips<6,"강화 칩이 가득 찼어요");p.chips++;}
            default -> throw new IllegalArgumentException("알 수 없는 아이템이에요");
        }
        loot.remove(it);p.event("pickup","아이템을 획득했어요");
    }
    void drop(Fighter p,int slot){
        Gun g=p.guns[slot];if(g==null)return;
        Item it=new Item();it.id=++nextId;it.type="gun";it.category=g.category;it.gun=g;it.x=p.x;it.z=p.z;it.amount=0;loot.add(it);p.guns[slot]=null;rosterVersion++;
    }
    void cancelGunAction(Fighter p){p.reloadUntil=0;p.reloadGun=null;p.healUntil=0;p.fire=false;cancelUpgrade(p);}
    void planZones(){
        zoneCenters.clear();double x=0,z=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double allowance=(row.path("from").asDouble()-row.path("to").asDouble())*scale;
            if(allowance>0)for(int attempt=0;attempt<100;attempt++){
                double angle=random.nextDouble()*Math.PI*2,distance=random.nextDouble()*allowance*.7,nx=x+Math.cos(angle)*distance,nz=z+Math.sin(angle)*distance;
                if(BattleRules.walkable(nx,nz)){x=nx;z=nz;break;}
            }
            zoneCenters.add(new double[]{x,z});
        }
    }
    double[] zoneCenter(){
        double[] previous={0,0};int i=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double[] next=zoneCenters.isEmpty()?previous:zoneCenters.get(i++);
            double start=row.path("start").asDouble()*scale,end=row.path("end").asDouble()*scale;
            if(elapsed<=end){double t=Math.clamp((elapsed-start)/Math.max(.001,end-start),0,1);return new double[]{previous[0]+(next[0]-previous[0])*t,previous[1]+(next[1]-previous[1])*t};}
            previous=next;
        }
        return previous;
    }
    Object nextZone(){
        int i=0;
        for(JsonNode row:BattleRules.DATA.path("zone")){
            double[] center=zoneCenters.isEmpty()?new double[]{0,0}:zoneCenters.get(i++);
            if(row.path("end").asDouble()*scale>=elapsed&&row.path("to").asDouble()<row.path("from").asDouble())return map("x",center[0],"z",center[1],"radius",row.path("to").asDouble()*scale,"in",Math.max(0,row.path("start").asDouble()*scale-elapsed));
        }
        return null;
    }
    void cancelUpgrade(Fighter p){p.upgradeUntil=0;p.upgradeToken=null;p.upgradeGun=null;p.choices=List.of();}
    void openUpgrade(Fighter p,long now){
        Gun g=p.gun();require(g!=null&&p.chips>0,"총과 강화 칩이 필요해요");
        if(p.upgradeUntil>0)return;
        p.choices=List.of("power","reload","stable").stream().filter(k->g.mods.getOrDefault(k,0)<2&&(g.mods.containsKey(k)||g.mods.size()<2)).toList();
        require(!p.choices.isEmpty(),"이 총은 강화를 마쳤어요");
        p.upgradeGun=g.id;p.upgradeToken=UUID.randomUUID().toString();p.upgradeUntil=now+8_000;p.fire=false;
    }
    void choose(Fighter p,String token,String choice,long now){
        require(Objects.equals(token,p.upgradeToken)&&p.upgradeUntil>0,"이전 강화 선택은 만료됐어요");
        if(now>=p.upgradeUntil){applyUpgrade(p,p.choices.getFirst());return;}
        require(p.choices.contains(choice),"선택할 수 없는 강화예요");applyUpgrade(p,choice);
    }
    void applyUpgrade(Fighter p,String choice){
        Gun g=p.gun();if(p.alive&&p.chips>0&&g!=null&&g.id.equals(p.upgradeGun)&&p.choices.contains(choice)){
            g.mods.merge(choice,1,Integer::sum);p.chips--;p.event("upgrade","강화를 적용했어요");
        }
        cancelUpgrade(p);
    }
    synchronized void tick(long now){
        for(Fighter p:new ArrayList<>(players.values()))if(!p.left&&!p.connected()&&now-p.detachedAt>=30_000)leave(p.id,now);
        if(phase.equals("countdown")&&players.values().stream().filter(Fighter::connected).count()<4){
            phase="waiting";loot.clear();bullets.clear();players.values().removeIf(p->p.left);host=players.keySet().stream().findFirst().orElse(null);rosterVersion++;for(Fighter p:players.values()){p.alive=true;p.hp=100;}return;
        }
        if(phase.equals("countdown")&&now>=startsAt){phase="playing";lastStep=startsAt;}
        if(!phase.equals("playing"))return;
        int steps=0;while(now-lastStep>=50&&steps++<4){lastStep+=50;step(.05,lastStep);}
        if(steps>4)lastStep=now; // bounded catch-up; never integrate one unbounded jump
    }
    void step(double dt,long now){
        if(!phase.equals("playing"))return;elapsed+=dt;
        if(bots!=null)bots.update(now);
        for(Fighter p:players.values()){
            if(!p.alive||p.left)continue;
            if(!p.connected()||now-p.inputAt>350)stop(p);
            double len=Math.max(1,Math.hypot(p.ix,p.iz)),dx=(p.ix*Math.cos(p.yaw)-p.iz*Math.sin(p.yaw))/len*5.2*dt,dz=(p.ix*Math.sin(p.yaw)+p.iz*Math.cos(p.yaw))/len*5.2*dt;
            if(BattleRules.walkable(p.x+dx,p.z))p.x+=dx;if(BattleRules.walkable(p.x,p.z+dz))p.z+=dz;
            p.processedSeq=p.lastSeq;
            Gun g=p.gun();
            if(p.reloadUntil>0&&now>=p.reloadUntil){if(g!=null&&g.id.equals(p.reloadGun)){int n=Math.min((int)BattleRules.stat(g.category,"magazine")-g.magazine,p.ammo.get(g.category));g.magazine+=n;p.ammo.merge(g.category,-n,Integer::sum);}p.reloadUntil=0;}
            if(p.healUntil>0&&now>=p.healUntil){if(p.heals>0){p.heals--;p.hp=Math.min(100,p.hp+35);}p.healUntil=0;}
            if(p.fire&&p.reloadUntil==0&&p.healUntil==0&&p.upgradeUntil==0&&elapsed>=p.fireAt)shoot(p);
        }
        for(Bullet b:bullets)advance(b,dt);
        bullets.removeIf(b->b.life<=0);
        double[] zone=BattleRules.zone(elapsed,scale);
        double[] center=zoneCenter();
        for(Fighter p:players.values())if(p.alive&&Math.hypot(p.x-center[0],p.z-center[1])>zone[0])hurt(p,zone[1]*dt,null);
        resolveDeaths(now);
        // Death/ownership updates above invalidate an upgrade before automatic application.
        for(Fighter p:players.values())if(p.alive&&p.upgradeUntil>0&&now>=p.upgradeUntil)applyUpgrade(p,p.choices.getFirst());
        for(int at:new int[]{150,270})if(elapsed>=at*scale&&supplies.add(at))for(int i=0;i<6;i++)add(i<3?"chip":i==3?"heal":"ammo",(i-3)*2,8,"rifle",24);
        if(elapsed>=480*scale&&!phase.equals("finished")){phase="finished";finishedAt=now;for(Fighter p:players.values())if(p.alive){p.placement=1;p.survived=elapsed;stop(p);}}
    }
    void shoot(Fighter p){
        Gun g=p.gun();
        if(g==null){p.fireAt=elapsed+.75;players.values().stream().filter(t->t.alive&&!t.id.equals(p.id)&&Math.hypot(t.x-p.x,t.z-p.z)<1.6&&visible(p.x,p.z,t.x,t.z)).findFirst().ifPresent(t->hurt(t,5,p));return;}
        if(g.magazine<=0)return;
        g.magazine--;p.fireAt=elapsed+BattleRules.stat(g.category,"interval");
        int pellets=(int)BattleRules.stat(g.category,"pellets");
        double spread=g.shotSpread(elapsed),recoil=BattleRules.stat(g.category,"recoilPitch");
        for(int i=0;i<pellets&&bullets.size()<512;i++){
            double yaw=p.yaw+(random.nextDouble()-.5)*2*spread,pitch=p.pitch+recoil+(random.nextDouble()-.5)*spread,speed=BattleRules.stat(g.category,"speed");
            Bullet b=new Bullet();b.id=++nextId;b.owner=p.id;b.x=p.x;b.y=1.25;b.z=p.z;b.vx=Math.sin(yaw)*Math.cos(pitch)*speed;b.vy=Math.sin(pitch)*speed;b.vz=-Math.cos(yaw)*Math.cos(pitch)*speed;b.range=BattleRules.stat(g.category,"range");b.life=b.range/speed;b.damage=g.damage();b.category=g.category;bullets.add(b);
        }
        p.event("shot","");
    }
    void advance(Bullet b,double dt){
        if(b.life<=0)return;
        double span=Math.min(dt,b.life),nx=b.x+b.vx*span,ny=b.y+b.vy*span,nz=b.z+b.vz*span;
        double[] a={b.x,b.y,b.z},end={nx,ny,nz};double first=BattleRules.coverHit(a,end);Fighter target=null;
        for(Fighter p:players.values())if(p.alive&&!p.left&&!p.id.equals(b.owner)){
            double hit=BattleRules.hit(a,end,new double[]{p.x-.4,0,p.z-.4},new double[]{p.x+.4,1.7,p.z+.4});
            if(hit<first){first=hit;target=p;}
        }
        if(target!=null){
            double travelled=b.travel+Math.sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz)*span*first;
            double effective=BattleRules.stat(b.category,"effectiveRange"),falloff=travelled<=effective?1:Math.max(.35,1-(travelled-effective)/(b.range-effective)*.65);
            hurt(target,b.damage*falloff,players.get(b.owner));
        }
        if(Double.isFinite(first)||ny<0)b.life=0;
        b.travel+=Math.sqrt(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz)*span;b.x=nx;b.y=ny;b.z=nz;b.life-=span;
    }
    void hurt(Fighter target,double amount,Fighter source){
        if(!target.alive)return;double damage=Math.min(target.hp,amount);target.hp=Math.max(0,target.hp-amount);target.healUntil=0;
        if(source!=null)source.damage+=damage;
        target.event("hurt",source==null?"자기장 밖이에요":"공격받았어요");
        if(target.hp==0){if(source!=null)source.kills++;eliminate(target);}
    }
    void eliminate(Fighter p){if(!p.alive)return;p.alive=false;p.hp=0;p.survived=elapsed;stop(p);cancelGunAction(p);drop(p,0);drop(p,1);}
    void resolveDeaths(long now){
        if(!phase.equals("playing"))return;
        long remaining=players.values().stream().filter(p->p.alive&&!p.left).count();
        for(Fighter p:players.values())if(!p.alive&&p.placement==0)p.placement=(int)remaining+1;
        if(remaining<=1){phase="finished";finishedAt=now;for(Fighter p:players.values())if(p.alive){p.placement=1;p.survived=elapsed;stop(p);}}
    }
    synchronized Object view(UUID you,long now,boolean roster){
        Fighter me=member(you),observer=me;
        if(!me.alive)observer=players.values().stream().filter(p->p.alive&&!p.left).findFirst().orElse(me);
        Fighter eye=observer;List<Object> rows=new ArrayList<>();
        for(Fighter p:players.values()){
            boolean own=p.id.equals(you),seen=own||!phase.equals("playing")||p.id.equals(eye.id)||(p.alive&&Math.hypot(p.x-eye.x,p.z-eye.z)<90&&visible(eye.x,eye.z,p.x,p.z));
            Map<String,Object> row=map("id",p.id,"name",p.name,"alive",p.alive,"bot",p.bot,"connected",p.connected(),"visible",seen&&!p.left,"placement",p.placement);
            if(seen){row.putAll(map("x",p.x,"z",p.z,"yaw",p.yaw,"pitch",p.pitch,"weapon",p.gun()==null?null:p.gun().view()));}
            if(own||p.id.equals(eye.id))row.putAll(map("hp",p.hp,"guns",Arrays.stream(p.guns).map(g->g==null?null:g.view()).toList(),"slot",p.slot,"ammo",new LinkedHashMap<>(p.ammo),"heals",p.heals,"chips",p.chips,"kills",p.kills,"damage",Math.round(p.damage),"ack",p.processedSeq,"reloadMs",Math.max(0,p.reloadUntil-now),"healMs",Math.max(0,p.healUntil-now)));
            if(own)row.putAll(map("choices",p.choices,"upgradeToken",p.upgradeToken,"upgradeMs",Math.max(0,p.upgradeUntil-now)));
            if(roster)row.putAll(map("art",p.art,"look",p.look));rows.add(row);
        }
        List<Map<String,Object>> events=new ArrayList<>(me.events);me.events.clear();
        return map("id",id,"you",you,"observer",eye.id,"host",host,"practice",practice,"phase",phase,"elapsed",elapsed,"duration",480*scale,"countdown",Math.max(0,(startsAt-now)/1000.0),"queueIn",Math.max(0,45-(now-created)/1000.0),"players",rows,"rosterVersion",rosterVersion,"zone",BattleRules.zone(elapsed,scale),"zoneCenter",zoneCenter(),"nextZone",nextZone(),"supplyIn",Arrays.stream(new int[]{150,270}).mapToDouble(at->at*scale-elapsed).filter(v->v>0).min().orElse(-1),"loot",loot.stream().filter(i->Math.hypot(i.x-eye.x,i.z-eye.z)<45).map(Item::view).toList(),"bullets",bullets.stream().filter(b->Math.hypot(b.x-eye.x,b.z-eye.z)<90).map(Bullet::view).toList(),"events",events);
    }
    Object summary(){return map("id",id,"name","그림 총 배틀로얄","count",players.size(),"capacity",8);}
    static boolean visible(double x,double z,double tx,double tz){return !Double.isFinite(BattleRules.coverHit(new double[]{x,1.25,z},new double[]{tx,1.25,tz}));}
    Fighter member(UUID id){Fighter p=players.get(id);require(p!=null,"참가 중인 방이 아니에요");return p;}
    static void stop(Fighter p){p.ix=p.iz=0;p.fire=false;p.inputAt=0;}
    static void require(boolean yes,String message){if(!yes)throw new IllegalArgumentException(message);}
    static Map<String,Object> map(Object... values){Map<String,Object> m=new LinkedHashMap<>();for(int i=0;i<values.length;i+=2)m.put((String)values[i],values[i+1]);return m;}
}
