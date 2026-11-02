package com.ssafy.seoulisland.duckboat;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 오리배 레이스 계산 — frontend/src/game/minigames/duckboatRace.js · duckboatPedal.js 를 줄 단위로 옮김.
 * 같은 seed·같은 입력이면 화면과 같은 결과여야 해서 (duckboat-race-golden.json 으로 검사)
 * 난수는 rng.js 의 mulberry32 를 그대로, sin·exp 는 V8 과 같은 fdlibm 인 StrictMath 로 계산한다.
 */
final class DuckboatRace {
    static final JsonNode RULES;
    static {try(var in=DuckboatRace.class.getResourceAsStream("/duckboat-race.json")){RULES=JsonMapper.builder().build().readTree(in);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static final JsonNode COURSE=RULES.path("course"), BOT=RULES.path("bot"), ITEMS=RULES.path("items"), BUMP=RULES.path("bump"), BOOST=RULES.path("boost"), STEER=RULES.path("steer"), RHYTHM=RULES.path("rhythm"), WHIRL=RULES.path("whirl"), CANNON=RULES.path("cannon");
    static final double L=COURSE.path("length").asDouble(), HW=COURSE.path("halfWidth").asDouble(), MARGIN=COURSE.path("boatMargin").asDouble();
    static final double SPEED=RULES.path("speed").asDouble(), USER_POWER=RULES.path("userPower").asDouble(), BOT_POWER=RULES.path("botPower").asDouble();
    static final double MAX_V=RULES.path("maxSpeed").asDouble()*SPEED*USER_POWER, KICK=RULES.path("kick").asDouble()*SPEED, KICK_OVER=RULES.path("kickOver").asDouble()*SPEED;
    static final double DRAG=RULES.path("drag").asDouble(), FINISHED_DRAG=RULES.path("finishedDrag").asDouble(), ACCEL=RULES.path("accel").asDouble()*SPEED;
    static final double TAP_WINDOW=RULES.path("tapWindow").asDouble(), TAP_GRACE=RULES.path("tapGrace").asDouble(), DURATION=RULES.path("duration").asDouble();
    static final double STEP=1.0/60;
    static final int MAX_BOATS=RULES.path("maxBoats").asInt();
    static final double[][] CURVE;
    static {JsonNode c=RULES.path("tapCurve");CURVE=new double[c.size()][];for(int i=0;i<c.size();i++)CURVE[i]=new double[]{c.get(i).get(0).asDouble(),c.get(i).get(1).asDouble()*SPEED*USER_POWER};}

    record Item(String kind,String look,double x,double z,double r,double rot) {}
    static final class Boat {
        final int i; boolean human,done,whirl; double x,z=2,v,steer,finishT,bump,boost,skill,wob,aim,itemT,rhythmLast=-1,rhythmGap; int rank,item,rhythmFoot,combo;
        final ArrayDeque<Double> taps=new ArrayDeque<>();
        Boat(int i,boolean human,double x){this.i=i;this.human=human;this.x=x;this.aim=x;}
    }
    record Event(String type,int boat,int rank) {}

    final int seed; final List<Item> items; final List<Boat> boats=new ArrayList<>(); final List<Event> events=new ArrayList<>();
    final Rng rand; double t,acc; int finished;

    DuckboatRace(int seed,int boatCount,int humans){
        this.seed=seed;rand=new Rng(seed^0x5bd1e995);items=itemLayout(seed);double[] xs=startLanes(boatCount);
        for(int i=0;i<boatCount;i++){Boat b=new Boat(i,i<humans,xs[i]);b.skill=botSkill(rand.next(),i==humans);b.wob=rand.next()*6;boats.add(b);}
    }

    // ---------- 페달 (duckboatPedal.js) ----------
    static double pedalTarget(double rate){
        if(rate<=0)return 0;
        for(int i=1;i<CURVE.length;i++){double r1=CURVE[i][0],v1=CURVE[i][1];if(rate<=r1){double r0=CURVE[i-1][0],v0=CURVE[i-1][1];return v0+(v1-v0)*(rate-r0)/(r1-r0);}}
        return MAX_V;
    }
    static double tapRate(ArrayDeque<Double> taps,double now){
        while(!taps.isEmpty()&&now-taps.peekFirst()>TAP_WINDOW)taps.pollFirst();
        if(taps.isEmpty())return 0;
        double since=Math.max(1e-3,now-taps.peekLast());
        double rate=taps.size()<2?1:(taps.size()-1)/Math.max(1e-3,taps.peekLast()-taps.peekFirst());
        return Math.min(rate,TAP_GRACE/since);
    }
    static double tapKick(double v,ArrayDeque<Double> taps,double now){return Math.max(v,Math.min(Math.min(MAX_V,v+KICK),pedalTarget(tapRate(taps,now))+KICK_OVER));}
    static double approach(double v,double target,double dt){return v<target?Math.min(target,v+ACCEL*dt):v;}
    static double botSkill(double rand,boolean strongest){return (BOT.path("skillBase").asDouble()+rand*BOT.path("skillRange").asDouble()+(strongest?BOT.path("strongestBonus").asDouble():0))*SPEED*BOT_POWER;}
    static double aiTarget(double skill,double wob,double t,double gap,boolean sprint){
        double target=skill+StrictMath.sin(t*BOT.path("wobbleRate").asDouble()+wob)*BOT.path("wobble").asDouble()*SPEED*BOT_POWER;
        if(gap<BOT.path("aheadGap").asDouble())target*=BOT.path("aheadMul").asDouble();else if(gap>BOT.path("behindGap").asDouble())target*=BOT.path("behindMul").asDouble();
        if(sprint)target*=BOT.path("sprintMul").asDouble();
        return target;
    }
    static boolean botMisses(double itemZ,int boat){double v=StrictMath.sin(itemZ*12.9898+boat*78.233)*43758.5453;return v-Math.floor(v)<=BOT.path("missBuoy").asDouble();}
    static List<Item> itemLayout(int seed){
        Rng r=new Rng(seed);List<Item> out=new ArrayList<>();
        for(double z=ITEMS.path("start").asDouble();z>-L+ITEMS.path("endMargin").asDouble();z-=ITEMS.path("gapMin").asDouble()+r.next()*ITEMS.path("gapRange").asDouble()){
            double k=r.next(),x=(r.next()*2-1)*(HW-ITEMS.path("xMargin").asDouble());
            if(k<ITEMS.path("obstacleChance").asDouble()){boolean log=r.next()>=1-ITEMS.path("logChance").asDouble();out.add(new Item("buoy",log?"log":"buoy",x,z,ITEMS.path("buoyRadius").asDouble(),log?r.next()-0.5:0));}
            else out.add(new Item("boost","boost",x,z,ITEMS.path("boostRadius").asDouble(),0));
        }
        out.addAll(extraLayout(seed));
        return out;
    }
    /** duckboatPedal.js extraLayout: 소용돌이 · 물대포 상자 (따로 굴리는 난수). */
    static List<Item> extraLayout(int seed){
        Rng r=new Rng(seed^0x2545f491);List<Item> out=new ArrayList<>();
        spread(r,WHIRL,"whirl",out);spread(r,CANNON,"cannon",out);
        return out;
    }
    static void spread(Rng r,JsonNode S,String kind,List<Item> out){
        int n=S.path("count").asInt();double from=S.path("from").asDouble(),to=S.path("to").asDouble();
        for(int k=0;k<n;k++){
            double f=n>1?from+(to-from)*k/(n-1):from;
            double z=-L*f+(r.next()*2-1)*S.path("jitter").asDouble(),x=(r.next()*2-1)*(HW-S.path("xMargin").asDouble());
            out.add(new Item(kind,kind,x,z,S.path("radius").asDouble(),0));
        }
    }
    /** duckboatPedal.js rhythmStep: 왼발(1) · 오른발(2)을 고른 박자로 번갈아 → 콤보, 다 차면 true (부스트). */
    static boolean rhythmStep(Boat b,int foot,double now){
        if(foot==0){b.rhythmFoot=0;b.rhythmLast=now;b.rhythmGap=0;b.combo=0;return false;}
        double gap=now-b.rhythmLast,min=RHYTHM.path("minGap").asDouble(),max=RHYTHM.path("maxGap").asDouble();
        boolean steady=foot!=b.rhythmFoot&&b.rhythmFoot!=0&&gap>=min&&gap<=max&&(b.rhythmGap<=0||Math.abs(gap-b.rhythmGap)<=RHYTHM.path("tolerance").asDouble()*b.rhythmGap);
        int combo=steady?b.combo+1:1;boolean boost=combo>=RHYTHM.path("combo").asInt();
        b.rhythmFoot=foot;b.rhythmLast=now;b.rhythmGap=gap>=min&&gap<=max?gap:0;b.combo=boost?0:combo;
        return boost;
    }
    static double[] startLanes(int n){
        double[] lanes=new double[n];for(int i=0;i<n;i++)lanes[i]=-((n-1)*1.1)+i*2.2;
        int mid=(n-1)/2;double[] out=new double[n];out[0]=lanes[mid];int k=1;for(int i=0;i<n;i++)if(i!=mid)out[k++]=lanes[i];
        return out;
    }

    // ---------- 조종 ----------
    boolean tap(int i){return tap(i,0);}
    /** foot: 0 = 한 키, 1 = 왼발, 2 = 오른발 (그 밖은 0). */
    boolean tap(int i,int foot){
        Boat b=boat(i);if(b==null||!b.human||b.done)return false;b.taps.addLast(t);b.v=tapKick(b.v,b.taps,t);
        if(rhythmStep(b,foot==1||foot==2?foot:0,t)){b.boost=Math.max(b.boost,RHYTHM.path("boostSeconds").asDouble());events.add(new Event("rhythm",b.i,0));}
        return true;
    }
    /** 물대포 (duckboatRace.js useItem): 앞쪽 가장 가까운 배를 느리게 · 옆으로. 이벤트의 rank 칸 = 맞은 배 (-1 = 헛방). */
    boolean useItem(int i){
        Boat b=boat(i);if(b==null||b.done||b.item==0)return false;
        b.item=0;b.itemT=0;Boat c=cannonTarget(b);
        if(c!=null){c.v*=CANNON.path("speedMul").asDouble();c.bump=Math.max(c.bump,CANNON.path("bump").asDouble());c.x+=sign1(c.x-b.x)*CANNON.path("push").asDouble();c.x=Math.min(HW-MARGIN,Math.max(-HW+MARGIN,c.x));}
        events.add(new Event("splash",b.i,c==null?-1:c.i));return true;
    }
    Boat cannonTarget(Boat b){
        Boat best=null;double bestGap=Double.POSITIVE_INFINITY;
        for(Boat c:boats){
            if(c==b||c.done)continue;double gap=b.z-c.z;
            if(gap<0.5||gap>CANNON.path("range").asDouble()||Math.abs(c.x-b.x)>CANNON.path("width").asDouble())continue;
            if(gap<bestGap){bestGap=gap;best=c;}
        }
        return best;
    }
    void steer(int i,int dir){Boat b=boat(i);if(b!=null&&b.human)b.steer=Integer.signum(dir);}
    void toBot(int i){Boat b=boat(i);if(b!=null){b.human=false;b.aim=b.x;b.taps.clear();}}
    Boat boat(int i){return i>=0&&i<boats.size()?boats.get(i):null;}
    int advance(double dt){return advance(dt,8);}
    /** 쌓인 시간만큼 STEP 씩 (maxSteps 까지만 — 화면은 8, 서버 틱은 넉넉히). */
    int advance(double dt,int maxSteps){acc=Math.min(acc+dt,STEP*maxSteps);int n=0;while(acc>=STEP-1e-9){acc-=STEP;step(STEP);n++;}return n;}
    boolean allDone(){return boats.stream().allMatch(b->b.done);}

    // ---------- 한 STEP ----------
    void step(double dt){
        t+=dt;
        boolean sprint=t>DURATION*0.75;
        List<Boat> humans=boats.stream().filter(b->b.human).toList();
        for(Boat b:boats){
            if(b.human){if(!b.done)b.v=approach(b.v,pedalTarget(tapRate(b.taps,t)),dt);}
            else botStep(b,dt,humans,sprint);
            b.v*=StrictMath.exp(-(b.done?FINISHED_DRAG:DRAG)*dt);
            if(b.boost>0){b.boost-=dt;b.v=Math.min(MAX_V+BOOST.path("extra").asDouble()*SPEED,b.v+BOOST.path("accel").asDouble()*SPEED*dt);}
            if(b.bump>0)b.bump-=dt;
            if(b.item!=0)b.itemT+=dt;
            b.x+=b.steer*(STEER.path("base").asDouble()+b.v*STEER.path("perSpeed").asDouble())*dt;
            b.x=Math.min(HW-MARGIN,Math.max(-HW+MARGIN,b.x));
            b.z-=b.v*dt;
            boolean inWhirl=false;
            for(Item it:items){
                if(it.kind().equals("whirl")){
                    if(Math.abs(b.z-it.z())>it.r()||Math.abs(b.x-it.x())>it.r())continue;
                    inWhirl=true;b.x+=(it.x()-b.x)*WHIRL.path("pull").asDouble()*dt;b.v*=StrictMath.exp(-WHIRL.path("drag").asDouble()*dt);continue;
                }
                if(Math.abs(b.z-it.z())>ITEMS.path("hitDepth").asDouble()||Math.abs(b.x-it.x())>it.r()+ITEMS.path("hitPad").asDouble())continue;
                if(it.kind().equals("cannon")){if(b.item==0&&!b.done){b.item=1;b.itemT=0;events.add(new Event("pickup",b.i,0));}}
                else if(it.kind().equals("buoy")&&b.bump<=0){b.v*=BUMP.path("speedMul").asDouble();b.bump=BUMP.path("seconds").asDouble();b.x+=sign1(b.x-it.x())*BUMP.path("push").asDouble();events.add(new Event("bump",b.i,0));}
                else if(it.kind().equals("boost")&&b.boost<=0){b.boost=BOOST.path("seconds").asDouble();events.add(new Event("boost",b.i,0));}
            }
            if(inWhirl&&!b.whirl)events.add(new Event("whirl",b.i,0));
            b.whirl=inWhirl;
            if(!b.done&&b.z<=-L){b.done=true;b.rank=++finished;b.finishT=t;b.steer=0;events.add(new Event("finish",b.i,b.rank));}
        }
        for(int i=0;i<boats.size();i++)for(int j=i+1;j<boats.size();j++){
            Boat a=boats.get(i),c=boats.get(j);double dx=c.x-a.x,dz=c.z-a.z;
            if(Math.abs(dx)<1.35&&Math.abs(dz)<1.9){double push=(1.35-Math.abs(dx))/2*sign1(dx);a.x-=push;c.x+=push;if(Math.abs(dz)<1.5){Boat back=dz>0?c:a;back.v*=0.97;}}
        }
    }
    void botStep(Boat b,double dt,List<Boat> humans,boolean sprint){
        if(b.done){b.steer=0;return;}
        double gap=0,best=Double.POSITIVE_INFINITY;
        for(Boat h:humans){double d=b.z-h.z;if(Math.abs(d)<best){best=Math.abs(d);gap=d;}}
        b.v=approach(b.v,aiTarget(b.skill,b.wob,t,gap,sprint),dt);
        double aim=b.aim;
        for(Item it:items){
            double ahead=b.z-it.z();
            if(ahead<0.5||ahead>9)continue;
            if((it.kind().equals("buoy")||it.kind().equals("whirl"))&&Math.abs(it.x()-b.x)<it.r()+0.9&&!botMisses(it.z(),b.i)){aim=it.x()+(b.x>=it.x()?1:-1)*(it.r()+1.4);if(Math.abs(aim)>HW-1)aim=it.x()-Math.signum(aim)*(it.r()+1.4);break;}
            if(it.kind().equals("boost")&&Math.abs(it.x()-b.x)<3&&rand.next()<0.5){aim=it.x();break;}
        }
        if(b.item!=0&&b.itemT>=CANNON.path("botDelay").asDouble()){Boat c=cannonTarget(b);if(c!=null&&b.z-c.z>=CANNON.path("botMinGap").asDouble())useItem(b.i);}
        if(rand.next()<dt*0.3)b.aim=(rand.next()*2-1)*(HW-2);
        double d=aim-b.x;
        b.steer=Math.abs(d)<0.25?0:Math.signum(d)*Math.min(1,Math.abs(d));
    }
    // JS 의 Math.sign(x || 1): 0 이면 1
    static double sign1(double x){return x==0?1:Math.signum(x);}

    /** 지금 순위 (결승한 배는 그 순위, 나머지는 앞에 있는 순서) — 0번 배부터. */
    int[] liveRanks(){
        List<Boat> order=new ArrayList<>(boats);
        order.sort((a,b)->a.done!=b.done?(a.done?-1:1):a.done?Integer.compare(a.rank,b.rank):Double.compare(a.z,b.z));
        int[] out=new int[boats.size()];for(int k=0;k<order.size();k++)out[order.get(k).i]=k+1;return out;
    }

    /** rng.js 의 mulberry32 그대로 (int 연산 = JS 의 |0 · Math.imul · >>>). */
    static final class Rng {
        int a;
        Rng(int seed){a=seed;}
        double next(){
            a=a+0x6d2b79f5;
            int t=(a^(a>>>15))*(1|a);
            t=(t+((t^(t>>>7))*(61|t)))^t;
            return Integer.toUnsignedLong(t^(t>>>14))/4294967296.0;
        }
    }
}
