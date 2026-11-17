package com.ssafy.seoulisland.soccer;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Authoritative arcade 3v3. Clients submit controls, never positions, goals or ball state. */
final class SoccerMatch {
    static final JsonNode RULES;
    static {try(var in=SoccerMatch.class.getResourceAsStream("/soccer-multiplayer.json")){RULES=JsonMapper.builder().build().readTree(in);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static final double FX=RULES.path("pitch").path("halfLength").asDouble(), FZ=RULES.path("pitch").path("halfWidth").asDouble();
    static final double MOUTH=RULES.path("pitch").path("goalHalfWidth").asDouble(), HEIGHT=RULES.path("pitch").path("goalHeight").asDouble(), R=RULES.path("ballRadius").asDouble();
    static final String[] ROLES={"fw","df","gk"};
    /** 이보다 적게 조작한 참가자는 잠수 (공통 경험치 0) */
    static final int MIN_INPUTS=20;
    final UUID id=UUID.randomUUID(); final String name; final int capacity; final long created; final Random random;
    final Map<UUID,Player> players=new LinkedHashMap<>(); final List<Actor> actors=new ArrayList<>(); final List<Companion> companions=new ArrayList<>();
    /** 방 채팅 (대기실 · 경기 · 결과 모두 같은 방 사람에게) */
    final com.ssafy.seoulisland.game.room.RoomChat chat=new com.ssafy.seoulisland.game.room.RoomChat();
    /** 결과 저장을 넘겼는가 (한 판 한 번) */
    boolean settled;
    UUID host; String phase="waiting",goalTeam=""; int blue,red,rosterVersion,eventId;
    long startsAt,endsAt,finishedAt,lastTick,pauseUntil; Actor owner,lastTouch;
    double bx,bz,by,bvx,bvz,bvy;
    static final class Player {
        final UUID id; final String name; final JsonNode look;
        String team,slot,socket; boolean ready,left,sprint; double mx,mz; String action="";
        long detachedAt,inputAt,seq=-1; int goals,tackles,inputs;
        Player(UUID id,String name,JsonNode look,long now){this.id=id;this.name=name;this.look=look;detachedAt=now;}
    }
    static final class Actor {
        final String id,team,role; double x,z,vx,vz,yaw,cd,tackleCD,tackleT,tx,tz,think; Player human;
        UUID companionId; String companionName;
        Actor(String team,String role){this.team=team;this.role=role;id=team+"-"+role;}
    }
    record Companion(UUID id,String name,String team,String slot) {}
    SoccerMatch(String name,int capacity,long now,Random random){this.name=name;this.capacity=capacity;created=lastTick=now;this.random=random;for(String team:List.of("B","R"))for(String role:ROLES)actors.add(new Actor(team,role));kickoff("B",now);}
    static void require(boolean yes,String message){if(!yes)throw new IllegalArgumentException(message);}
    Player member(UUID id){Player p=players.get(id);require(p!=null&&!p.left,"먼저 축구 게임방에 참가해 주세요");return p;}
    long teamCount(String team){return players.values().stream().filter(p->!p.left&&team.equals(p.team)).count()+companions.stream().filter(p->team.equals(p.team)).count();}
    void roster(){rosterVersion++;for(Player p:players.values())p.ready=false;}
    synchronized void join(UUID id,String name,JsonNode look,long now){
        require(phase.equals("waiting"),"이미 시작한 경기에는 참가할 수 없어요");require(players.values().stream().filter(p->!p.left).count()+companions.size()<capacity,"게임방이 가득 찼어요");
        Player p=new Player(id,name,look,now);players.put(id,p);assign(p,teamCount("B")<=teamCount("R")?"B":"R");if(host==null)host=id;roster();
    }
    void assign(Player p,String team){
        Actor free=actors.stream().filter(a->a.team.equals(team)&&(a.human==null||a.human.left)&&a.companionId==null).findFirst().orElseThrow(()->new IllegalArgumentException("한 팀에는 최대 3명까지 참가할 수 있어요"));
        for(Actor a:actors)if(a.human==p)a.human=null;free.human=p;p.team=team;p.slot=free.id;
    }
    /** A following resident is an AI-controlled teammate, so it never blocks room readiness or a human slot. */
    void companion(UUID id,String name){
        Actor slot=actors.stream().filter(a->a.human==null&&a.companionId==null).min(Comparator.comparingLong(a->teamCount(a.team))).orElse(null);
        if(slot!=null){slot.companionId=id;slot.companionName=name;companions.add(new Companion(id,name,slot.team,slot.id));}
    }
    synchronized void team(UUID id,String team){Player p=member(id);require(phase.equals("waiting"),"경기 중에는 팀을 바꿀 수 없어요");require(Set.of("B","R").contains(team),"팀을 확인해 주세요");if(p.team.equals(team))return;assign(p,team);roster();}
    synchronized void ready(UUID id,boolean ready){require(phase.equals("waiting"),"이미 시작한 경기예요");Player p=member(id);require(p.socket!=null,"서버 연결 후 준비해 주세요");p.ready=ready;}
    synchronized void start(UUID id,long now){
        require(id.equals(host),"방장만 시작할 수 있어요");require(phase.equals("waiting"),"이미 시작한 경기예요");
        List<Player> active=players.values().stream().filter(p->!p.left).toList();require(active.size()+companions.size()>=2,"두 명 이상 모여야 시작할 수 있어요");require(active.stream().allMatch(p->p.ready&&p.socket!=null),"모두 연결하고 준비를 완료해 주세요");
        phase="countdown";startsAt=now+(long)(RULES.path("countdown").asDouble()*1000);endsAt=startsAt+RULES.path("duration").asLong()*1000;lastTick=now;kickoff("B",startsAt);pauseUntil=startsAt;eventId++;
    }
    synchronized String attach(UUID id,String socket,long now){Player p=member(id);String old=p.socket;p.socket=socket;p.detachedAt=0;p.seq=-1;p.inputAt=now;p.mx=p.mz=0;p.action="";return old;}
    synchronized void detach(UUID id,String socket,long now){Player p=players.get(id);if(p!=null&&Objects.equals(p.socket,socket)){p.socket=null;p.detachedAt=now;p.ready=false;p.mx=p.mz=0;p.action="";}}
    synchronized void input(UUID id,double x,double z,boolean sprint,String action,long seq,long now){
        Player p=member(id);if(p.socket==null||!phase.equals("playing")||now<pauseUntil||seq<=p.seq)return;
        if(!Double.isFinite(x)||!Double.isFinite(z))return;double len=Math.max(1,Math.hypot(x,z));p.mx=x/len;p.mz=z/len;p.sprint=sprint;p.seq=seq;p.inputAt=now;p.inputs++;
        if(p.action.isEmpty()&&Set.of("shoot","pass","tackle").contains(action))p.action=action;
    }
    synchronized void leave(UUID id,long now){Player p=players.get(id);if(p==null||p.left)return;p.left=true;p.socket=null;p.mx=p.mz=0;p.action="";for(Actor a:actors)if(a.human==p)a.human=null;
        if(id.equals(host))host=players.values().stream().filter(q->!q.left).map(q->q.id).findFirst().orElse(null);roster();if(host==null&&!phase.equals("waiting")){phase="finished";finishedAt=now;}
    }
    /** 끝난 판 결과 (한 번만, 정해진 시간까지 간 판만 — 모두 나가서 끝난 판은 빈 목록). */
    synchronized List<SoccerResults.Row> takeResults(){
        if(settled||!phase.equals("finished"))return List.of();
        settled=true;
        if(finishedAt<endsAt)return List.of();
        int humans=players.size();Double seconds=Math.max(0,(endsAt-startsAt)/1000.0);
        List<SoccerResults.Row> out=new ArrayList<>();
        for(Player p:players.values()){
            int mine=p.team.equals("B")?blue:red,other=p.team.equals("B")?red:blue;
            out.add(new SoccerResults.Row(p.id,p.team,p.goals,p.tackles,p.left,p.inputs,mine,other,humans,seconds));
        }
        return out;
    }
    void kickoff(String team,long now){
        owner=lastTouch=null;bx=bz=by=bvx=bvz=bvy=0;goalTeam="";
        for(Actor a:actors){double side=a.team.equals("B")?-1:1;a.x=side*(a.role.equals("fw")?1.6:a.role.equals("df")?6:FX-.8);a.z=a.role.equals("df")?-side*2.2:0;a.vx=a.vz=a.cd=a.tackleT=a.tackleCD=0;a.think=.35;a.yaw=-side*Math.PI/2;if(a.role.equals("fw")&&a.team.equals(team))a.x=side*.5;if(a.human!=null){a.human.mx=a.human.mz=0;a.human.action="";}}
        pauseUntil=now+600;
    }
    synchronized void tick(long now){
        for(Player p:players.values())if(!p.left&&p.socket==null&&now-p.detachedAt>30_000)leave(p.id,now);
        if(phase.equals("waiting")||phase.equals("finished")){lastTick=now;return;}
        if(now>=endsAt){phase="finished";finishedAt=now;owner=null;for(Player p:players.values()){p.mx=p.mz=0;p.action="";}for(Actor a:actors){a.vx=a.vz=a.tackleT=0;}eventId++;return;}
        if(now<startsAt){lastTick=now;return;}if(phase.equals("countdown")){phase="playing";lastTick=Math.max(lastTick,startsAt);}
        double dt=Math.min(.15,Math.max(0,(now-lastTick)/1000.0));lastTick=now;
        if(now<pauseUntil)return;if(!goalTeam.isEmpty()){String conceding=goalTeam.equals("B")?"R":"B";kickoff(conceding,now);return;}
        int steps=Math.max(1,(int)Math.ceil(dt/(1.0/120)));for(int i=0;i<steps;i++)step(dt/steps,now);
    }
    void step(double dt,long now){
        if(!goalTeam.isEmpty())return;
        for(Actor a:actors){a.cd=Math.max(0,a.cd-dt);a.tackleCD=Math.max(0,a.tackleCD-dt);a.think-=dt;
            Player p=a.human;boolean human=p!=null&&!p.left&&p.socket!=null;
            if(human){if(!p.action.isEmpty()){String action=p.action;p.action="";action(a,action);}double x=now-p.inputAt<300?p.mx:0,z=now-p.inputAt<300?p.mz:0;move(a,x,z,(p.sprint?RULES.path("runSpeed").asDouble():RULES.path("walkSpeed").asDouble())*(owner==a?.9:1),dt);}
            else ai(a,dt);
            if(a.tackleT>0){tryTackle(a);a.tackleT=Math.max(0,a.tackleT-dt);}
        }
        separate();
        if(owner!=null){bx=owner.x+Math.sin(owner.yaw)*.52;bz=clamp(owner.z+Math.cos(owner.yaw)*.52,-FZ+R,FZ-R);by=0;bvy=0;bvx=owner.vx;bvz=owner.vz;}
        else ball(dt);
        if(Math.abs(bx)>FX+R&&Math.abs(bz)<MOUTH-R&&by+2*R<HEIGHT){goal(bx>0?"B":"R",now);return;}
        contest();
    }
    void move(Actor a,double x,double z,double speed,double dt){
        if(a.tackleT>0){x=a.tx;z=a.tz;speed=9;}double len=Math.max(1,Math.hypot(x,z)),k=1-Math.exp(-10*dt);a.vx+=(x/len*speed-a.vx)*k;a.vz+=(z/len*speed-a.vz)*k;
        a.x=clamp(a.x+a.vx*dt,-FX+.3,FX-.3);a.z=clamp(a.z+a.vz*dt,-FZ+.3,FZ-.3);if(Math.hypot(a.vx,a.vz)>.3)a.yaw=Math.atan2(a.vx,a.vz);
    }
    void separate(){for(int i=0;i<actors.size();i++)for(int j=i+1;j<actors.size();j++){Actor a=actors.get(i),b=actors.get(j);double x=b.x-a.x,z=b.z-a.z,d=Math.hypot(x,z);if(d<.6){if(d<.001){x=1;z=0;d=1;}double push=(.6-Math.min(.6,Math.hypot(b.x-a.x,b.z-a.z)))/2;a.x=clamp(a.x-x/d*push,-FX+.3,FX-.3);a.z=clamp(a.z-z/d*push,-FZ+.3,FZ-.3);b.x=clamp(b.x+x/d*push,-FX+.3,FX-.3);b.z=clamp(b.z+z/d*push,-FZ+.3,FZ-.3);}}}
    void action(Actor a,String action){
        if(action.equals("tackle")){if(a.tackleCD>0||owner!=null&&owner.team.equals(a.team))return;a.tackleCD=RULES.path("tackleCooldown").asDouble();a.tackleT=RULES.path("tackleDuration").asDouble();a.tx=Math.sin(a.yaw);a.tz=Math.cos(a.yaw);if(owner!=null&&distance(a,owner)<2.8){double d=Math.max(.001,distance(a,owner));a.tx=(owner.x-a.x)/d;a.tz=(owner.z-a.z)/d;}tryTackle(a);return;}
        if(a.cd>0||a.tackleT>0||owner!=a&&!(owner==null&&by<.6&&Math.hypot(a.x-bx,a.z-bz)<1))return;
        if(action.equals("pass")){Actor target=actors.stream().filter(q->q!=a&&q.team.equals(a.team)).max(Comparator.comparingDouble(q->{double dx=q.x-a.x,dz=q.z-a.z,d=Math.max(.01,Math.hypot(dx,dz));return (dx*Math.sin(a.yaw)+dz*Math.cos(a.yaw))/d*2-d*.08-(q.role.equals("gk")?1.5:0);})).orElse(null);if(target!=null)kick(a,target.x+target.vx*.35-a.x,target.z+target.vz*.35-a.z,clamp(distance(a,target)*1.25+2.5,5.5,9.2),0);}
        else if(action.equals("shoot")){double x=Math.sin(a.yaw),z=Math.cos(a.yaw),gx=(a.team.equals("B")?FX:-FX)-a.x,gz=clamp(a.z*.3,-1,1)-a.z,d=Math.hypot(gx,gz);if(d>.01&&(x*gx+z*gz)/d>.75){x=x*.4+gx/d*.6;z=z*.4+gz/d*.6;}kick(a,x,z,14.5,2.4);}
    }
    void tryTackle(Actor a){if(by>.6||owner!=null&&owner.team.equals(a.team))return;double x=owner==null?bx:owner.x,z=owner==null?bz:owner.z;if(Math.hypot(a.x-x,a.z-z)>RULES.path("tackleReach").asDouble())return;if(owner!=null)owner.cd=1;owner=lastTouch=a;a.cd=0;a.tackleT=0;bvx=bvz=bvy=by=0;if(a.human!=null&&!a.human.left)a.human.tackles++;}
    void kick(Actor a,double dx,double dz,double power,double lift){double d=Math.max(.001,Math.hypot(dx,dz));owner=null;lastTouch=a;a.cd=.4;bvx=dx/d*power;bvz=dz/d*power;bvy=lift;bx=a.x+dx/d*.55;bz=a.z+dz/d*.55;}
    void ball(double dt){
        bx+=bvx*dt;bz+=bvz*dt;by+=bvy*dt;bvy-=RULES.path("gravity").asDouble()*dt;
        if(by<0){by=0;bvy=bvy< -1?-bvy*.45:0;}double drag=Math.exp(-(by<.01?1.5:.8)*dt);bvx*=drag;bvz*=drag;
        if(Math.abs(bz)>FZ-R){bz=Math.copySign(FZ-R,bz);bvz*=-.65;}
        boolean mouth=Math.abs(bz)<MOUTH-R&&by+2*R<HEIGHT;
        if(Math.abs(bx)>FX-R&&!mouth){bx=Math.copySign(FX-R,bx);bvx*=-.7;}
        for(int side:List.of(-1,1))for(int post:List.of(-1,1)){double dx=bx-side*FX,dz=bz-post*MOUTH,d=Math.hypot(dx,dz);if(d<R+.07&&by<HEIGHT&&d>.001){bx=side*FX+dx/d*(R+.07);bz=post*MOUTH+dz/d*(R+.07);double dot=bvx*dx/d+bvz*dz/d;if(dot<0){bvx-=1.7*dot*dx/d;bvz-=1.7*dot*dz/d;}}}
    }
    void contest(){
        if(by>.6)return;
        for(Actor a:actors){if(a.cd>0||a==owner)continue;double d=Math.hypot(a.x-bx,a.z-bz),reach=a.role.equals("gk")?.85:.6;if(d>reach)continue;
            if(owner!=null){continue;} // possession changes through explicit tackles, not latency-dependent randomness
            if(Math.hypot(bvx,bvz)<9.5){owner=lastTouch=a;a.think=.2;return;}
            if(a.role.equals("gk")){a.cd=.35;if(random.nextDouble()<.6){bvx*= -.4;bvz+=(random.nextDouble()-.5)*4;bvy=3;lastTouch=a;return;}continue;}
            if(d>.001){double nx=(bx-a.x)/d,nz=(bz-a.z)/d,dot=bvx*nx+bvz*nz;if(dot<0){bvx-=1.5*dot*nx;bvz-=1.5*dot*nz;}a.cd=.25;}
        }
    }
    void ai(Actor a,double dt){
        double atk=a.team.equals("B")?1:-1,tx,tz,speed=4.4;
        if(owner==a){tx=atk*FX;tz=0;double goalDist=Math.hypot(tx-a.x,a.z);
            Actor blocker=actors.stream().filter(q->!q.team.equals(a.team)&&distance(a,q)<1.9&&(q.x-a.x)*atk>0).findFirst().orElse(null);
            if(blocker!=null)tz=a.z+(a.z>=blocker.z?2.4:-2.4);
            if(a.think<=0){a.think=.3;if(a.role.equals("gk")){action(a,"pass");}else if(goalDist<7.5){kick(a,atk*FX-a.x,clamp(a.z*.2+(random.nextDouble()-.5)*1.4,-1.3,1.3)-a.z,14,2.6);}else {Actor mate=actors.stream().filter(q->q.team.equals(a.team)&&q!=a&&!q.role.equals("gk")&&q.x*atk>a.x*atk+1.5).findFirst().orElse(null);if(mate!=null&&(blocker!=null||random.nextDouble()<.35))kick(a,mate.x-a.x,mate.z-a.z,9,0);}}
        }else if(a.role.equals("gk")){tx=-atk*(FX-.8);tz=clamp(bz*.55,-MOUTH+.3,MOUTH-.3);if(Math.hypot(bx+atk*FX,bz)<3.2&&(owner==null||!owner.team.equals(a.team))){tx=bx;tz=bz;speed=5;}}
        else {Actor nearest=actors.stream().filter(q->q.team.equals(a.team)&&!q.role.equals("gk")).min(Comparator.comparingDouble(q->Math.hypot(q.x-bx,q.z-bz))).orElse(a);
            if((owner==null||!owner.team.equals(a.team))&&nearest==a){tx=bx+bvx*.2;tz=bz+bvz*.2;speed=5.4;if(owner!=null&&distance(a,owner)<1.3)action(a,"tackle");}
            else if(owner!=null&&owner.team.equals(a.team)){tx=clamp(bx+atk*3.5,-FX+2,FX-2);tz=clamp(-bz*.6+(a.role.equals("df")?-atk*2:atk*2),-FZ+1,FZ-1);}
            else{tx=(-atk*FX)*.45+bx*.55;tz=bz*.6;}}
        double dx=tx-a.x,dz=tz-a.z,d=Math.hypot(dx,dz);move(a,d>.15?dx/Math.max(1,d):0,d>.15?dz/Math.max(1,d):0,speed,dt);
    }
    void goal(String team,long now){if(!phase.equals("playing")||!goalTeam.isEmpty())return;goalTeam=team;if(team.equals("B"))blue++;else red++;if(lastTouch!=null&&lastTouch.team.equals(team)&&lastTouch.human!=null&&!lastTouch.human.left)lastTouch.human.goals++;owner=null;bvx=bvz=bvy=0;pauseUntil=now+(long)(RULES.path("goalPause").asDouble()*1000);eventId++;}
    static double clamp(double v,double min,double max){return Math.max(min,Math.min(max,v));}static double distance(Actor a,Actor b){return Math.hypot(a.x-b.x,a.z-b.z);}
    synchronized Map<String,Object> summary(){return Map.of("id",id,"name",name,"capacity",capacity,"count",players.values().stream().filter(p->!p.left).count()+companions.size(),"phase",phase);}
    synchronized Map<String,Object> view(UUID who,long now,boolean full){
        member(who);Map<String,Object> r=new LinkedHashMap<>(summary());r.put("you",who);r.put("host",host);r.put("rosterVersion",rosterVersion);r.put("countdown",Math.max(0,(startsAt-now)/1000.0));r.put("remaining",phase.equals("waiting")?RULES.path("duration").asDouble():Math.max(0,(endsAt-Math.max(startsAt,now))/1000.0));r.put("blue",blue);r.put("red",red);r.put("goalTeam",goalTeam);r.put("eventId",eventId);
        r.put("ball",Map.of("x",bx,"z",bz,"height",by,"vx",bvx,"vz",bvz,"owner",owner==null?"":owner.id));
        r.put("players",players.values().stream().filter(p->!p.left).map(p->{Map<String,Object> row=new LinkedHashMap<>();row.put("id",p.id);row.put("name",p.name);row.put("team",p.team);row.put("slot",p.slot);row.put("ready",p.ready);row.put("connected",p.socket!=null);row.put("goals",p.goals);row.put("tackles",p.tackles);if(full)row.put("look",p.look);return row;}).toList());
        r.put("companions",companions.stream().map(p->Map.of("id",p.id,"name",p.name,"team",p.team,"slot",p.slot,"ready",true,"connected",true,"companion",true)).toList());
        r.put("actors",actors.stream().map(a->{Map<String,Object> row=new LinkedHashMap<>();row.put("id",a.id);row.put("team",a.team);row.put("role",a.role);row.put("x",a.x);row.put("z",a.z);row.put("yaw",a.yaw);row.put("speed",Math.hypot(a.vx,a.vz));row.put("tackling",a.tackleT>0);row.put("tackleCooldown",a.tackleCD);if(a.companionId!=null){row.put("companionId",a.companionId);row.put("companionName",a.companionName);}return row;}).toList());return r;
    }
}
