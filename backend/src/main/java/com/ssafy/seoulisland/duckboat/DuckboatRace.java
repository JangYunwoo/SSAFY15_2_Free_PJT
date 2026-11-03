package com.ssafy.seoulisland.duckboat;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 오리배 레이스 계산 — frontend/src/game/minigames/duckboatRace.js · duckboatPedal.js · duckboatCourse.js 를 줄 단위로 옮김.
 * 같은 seed·같은 입력이면 화면과 같은 결과여야 해서 (duckboat-race-golden.json 으로 검사)
 * 난수는 rng.js 의 mulberry32 를 그대로, sin·exp 는 V8 과 같은 fdlibm 인 StrictMath 로 계산한다.
 * 코스: 굽은 물길(바깥으로 밀림) · 물살 구간 · 유람선 · 떠다니는 통나무 · 아이템 상자(랜덤 아이템) · 막판 한강 구조대(TOW).
 */
final class DuckboatRace {
    static final JsonNode RULES;
    static {try(var in=DuckboatRace.class.getResourceAsStream("/duckboat-race.json")){RULES=JsonMapper.builder().build().readTree(in);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static final JsonNode COURSE=RULES.path("course"), BOT=RULES.path("bot"), ITEMS=RULES.path("items"), BUMP=RULES.path("bump"), BOOST=RULES.path("boost"), STEER=RULES.path("steer"), RHYTHM=RULES.path("rhythm"), WHIRL=RULES.path("whirl"), CANNON=RULES.path("cannon");
    static final JsonNode SHIP=RULES.path("cruise"), BOX=RULES.path("box"), LOOT=RULES.path("loot"), TOW=RULES.path("tow"), BANANA=RULES.path("banana"), GIANT=RULES.path("giant");
    static final double L=COURSE.path("length").asDouble(), HW=COURSE.path("halfWidth").asDouble(), MARGIN=COURSE.path("boatMargin").asDouble(), DRIFT=COURSE.path("drift").asDouble(), EDGE_DRAG=COURSE.path("edgeDrag").asDouble();
    static final double SPEED=RULES.path("speed").asDouble(), USER_POWER=RULES.path("userPower").asDouble(), BOT_POWER=RULES.path("botPower").asDouble();
    static final double MAX_V=RULES.path("maxSpeed").asDouble()*SPEED*USER_POWER, KICK=RULES.path("kick").asDouble()*SPEED, KICK_OVER=RULES.path("kickOver").asDouble()*SPEED;
    static final double DRAG=RULES.path("drag").asDouble(), FINISHED_DRAG=RULES.path("finishedDrag").asDouble(), ACCEL=RULES.path("accel").asDouble()*SPEED;
    static final double TAP_WINDOW=RULES.path("tapWindow").asDouble(), TAP_GRACE=RULES.path("tapGrace").asDouble(), DURATION=RULES.path("duration").asDouble();
    static final double STEP=1.0/60;
    static final int MAX_BOATS=RULES.path("maxBoats").asInt();
    static final double[][] CURVE, BENDS;
    static {JsonNode c=RULES.path("tapCurve");CURVE=new double[c.size()][];for(int i=0;i<c.size();i++)CURVE[i]=new double[]{c.get(i).get(0).asDouble(),c.get(i).get(1).asDouble()*SPEED*USER_POWER};}
    static {JsonNode c=COURSE.path("bends");BENDS=new double[c.size()][];for(int i=0;i<c.size();i++)BENDS[i]=new double[]{c.get(i).get(0).asDouble(),c.get(i).get(1).asDouble()};}
    /** 아이템 이름 (b.item = 번호 + 1, 0 = 없음) — duckboatCourse.ITEM_NAMES. */
    static final List<String> ITEM_NAMES;
    static {List<String> n=new ArrayList<>();for(JsonNode x:LOOT.path("names"))n.add(x.asText());ITEM_NAMES=List.copyOf(n);}
    static final int CURSE=ITEM_NAMES.indexOf("curse")+1;

    record Item(String kind,String look,double x,double z,double r,double rot) {}
    record Current(double z0,double z1,double push,double calm,int side) {}
    record Ship(double z,double phase,int dir) {}
    /** 바나나 껍질 (by = 떨군 배). */
    record Drop(double x,double z,double t,int by) {}
    static final class Boat {
        final int i; boolean human,done,whirl,tow,edge,wake; double x,z=2,v,steer,finishT,bump,boost,skill,wob,aim,itemT,rhythmLast=-1,rhythmGap,dive,giant,curse,spin,peck,lastTap=-1e9; int rank,item,rhythmFoot,combo,cur=-1;
        final ArrayDeque<Double> taps=new ArrayDeque<>();
        Boat(int i,boolean human,double x){this.i=i;this.human=human;this.x=x;this.aim=x;}
    }
    /** value: finish = 순위, pickup = 아이템 번호, splash · pigeon · squash = 맞은 배 (-1 = 헛방), current = 1(거슬러)/0(순풍). */
    record Event(String type,int boat,int value) {}

    final int seed; final List<Item> items; final List<Current> currents; final List<Ship> ships; final List<Drop> drops=new ArrayList<>();
    final List<Boat> boats=new ArrayList<>(); final List<Event> events=new ArrayList<>();
    final Rng rand,loot; double t,acc; int finished;

    DuckboatRace(int seed,int boatCount,int humans){
        this.seed=seed;rand=new Rng(seed^0x5bd1e995);items=itemLayout(seed);double[] xs=startLanes(boatCount);
        for(int i=0;i<boatCount;i++){Boat b=new Boat(i,i<humans,xs[i]);b.skill=botSkill(rand.next(),i==humans);b.wob=rand.next()*6;boats.add(b);}
        Rng r=new Rng(seed^0x68e31da4);List<Current> cs=new ArrayList<>();List<Ship> ss=new ArrayList<>();
        for(JsonNode c:RULES.path("currents"))cs.add(new Current(-L*c.path("from").asDouble(),-L*c.path("to").asDouble(),c.path("push").asDouble(),c.path("calm").asDouble(),r.next()<0.5?-1:1));
        for(JsonNode f:SHIP.path("at")){double phase=r.next()*SHIP.path("period").asDouble();ss.add(new Ship(-L*f.asDouble(),phase,r.next()<0.5?-1:1));}
        currents=List.copyOf(cs);ships=List.copyOf(ss);loot=new Rng(seed^0x1b873593);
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
    /** duckboatPedal.js extraLayout: 소용돌이 · 아이템 상자 줄 (줄마다 하나쯤 가짜 상자) — 따로 굴리는 난수. */
    static List<Item> extraLayout(int seed){
        Rng r=new Rng(seed^0x2545f491);List<Item> out=new ArrayList<>();
        int n=WHIRL.path("count").asInt();double from=WHIRL.path("from").asDouble(),to=WHIRL.path("to").asDouble();
        for(int k=0;k<n;k++){
            double f=n>1?from+(to-from)*k/(n-1):from;
            double z=-L*f+(r.next()*2-1)*WHIRL.path("jitter").asDouble(),x=(r.next()*2-1)*(HW-WHIRL.path("xMargin").asDouble());
            out.add(new Item("whirl","whirl",x,z,WHIRL.path("radius").asDouble(),0));
        }
        int rows=BOX.path("rows").asInt(),per=BOX.path("perRow").asInt();double bf=BOX.path("from").asDouble(),bt=BOX.path("to").asDouble();
        for(int k=0;k<rows;k++){
            double f=rows>1?bf+(bt-bf)*k/(rows-1):bf;
            double z=-L*f+(r.next()*2-1)*BOX.path("jitter").asDouble();
            int fake=r.next()<BOX.path("fakeChance").asDouble()?(int)Math.floor(r.next()*per):-1;
            for(int j=0;j<per;j++){
                double x=(j-(per-1)/2.0)*BOX.path("spread").asDouble()+(r.next()*2-1)*BOX.path("wobble").asDouble();
                String kind=j==fake?"fake":"box";out.add(new Item(kind,kind,x,z,BOX.path("radius").asDouble(),0));
            }
        }
        return out;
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

    // ---------- 코스 (duckboatCourse.js) ----------
    static double centerX(double z){
        double s=-z;if(s<=0||s>=L)return 0;
        double x=0;for(double[] b:BENDS)x+=b[1]*StrictMath.sin(Math.PI*b[0]*s/L);
        return x*StrictMath.sin(Math.PI*s/L);
    }
    static double curvature(double z){return centerX(z-1)-2*centerX(z)+centerX(z+1);}
    static double driftSpeed(double z,double v){return -DRIFT*curvature(z)*v*v;}
    double currentAt(double x,double z){
        for(Current c:currents){
            if(z>c.z0()||z<c.z1())continue;
            double w=Math.min(1,Math.max(0,(1-c.side()*x/HW)/2));
            return c.push()*(c.calm()+(1-c.calm())*w);
        }
        return 0;
    }
    int currentZone(double z){for(int k=0;k<currents.size();k++)if(z<=currents.get(k).z0()&&z>=currents.get(k).z1())return k;return -1;}
    static double shipX(Ship s,double t){
        double span=HW+SHIP.path("halfLength").asDouble()+SHIP.path("wakeLength").asDouble();
        double k=(t+s.phase())%SHIP.path("period").asDouble();
        return s.dir()*(-span+k*SHIP.path("speed").asDouble());
    }
    static double itemX(Item it,double t){
        if(!it.look().equals("log"))return it.x();
        double x=it.x()+StrictMath.sin(t*ITEMS.path("logRate").asDouble()+it.z())*ITEMS.path("logDrift").asDouble();
        double lim=HW-ITEMS.path("xMargin").asDouble();
        return Math.min(lim,Math.max(-lim,x));
    }
    /** 앞선 배는 방해 아이템, 뒤처진 배는 로켓 · 비둘기가 잘 나옴 (ahead = 내 앞에 있는 배 수). */
    static int rollItem(double roll,int ahead,int boats){
        JsonNode w=ahead==0?LOOT.path("front"):ahead>=Math.ceil(boats/2.0)?LOOT.path("back"):LOOT.path("mid");
        double sum=0;for(JsonNode x:w)sum+=x.asDouble();
        double pick=roll*sum;
        for(int k=0;k<w.size();k++){pick-=w.get(k).asDouble();if(pick<0)return k+1;}
        return w.size();
    }

    // ---------- 조종 ----------
    boolean tap(int i){return tap(i,0);}
    /** foot: 0 = 한 키, 1 = 왼발, 2 = 오른발 (그 밖은 0). */
    boolean tap(int i,int foot){
        Boat b=boat(i);if(b==null||!b.human||b.done)return false;b.taps.addLast(t);b.lastTap=t;b.v=tapKick(b.v,b.taps,t);
        if(rhythmStep(b,foot==1||foot==2?foot:0,t)){b.boost=Math.max(b.boost,RHYTHM.path("boostSeconds").asDouble());events.add(new Event("rhythm",b.i,0));}
        return true;
    }
    /** 들고 있는 아이템 쓰기 (duckboatRace.js useItem). */
    boolean useItem(int i){
        Boat b=boat(i);if(b==null||b.done||b.item==0)return false;
        String name=ITEM_NAMES.get(b.item-1);b.item=0;b.itemT=0;
        switch(name){
            case "cannon" -> {
                Boat c=cannonTarget(b);
                if(c!=null){c.v*=CANNON.path("speedMul").asDouble();c.bump=Math.max(c.bump,CANNON.path("bump").asDouble());c.x+=sign1(c.x-b.x)*CANNON.path("push").asDouble();clampX(c);}
                events.add(new Event("splash",b.i,c==null?-1:c.i));
            }
            case "dive" -> {b.dive=RULES.path("dive").path("seconds").asDouble();events.add(new Event("dive",b.i,0));}
            case "rocket" -> {b.boost=Math.max(b.boost,RULES.path("rocket").path("seconds").asDouble());events.add(new Event("rocket",b.i,0));}
            case "banana" -> {
                drops.add(new Drop(b.x,b.z+BANANA.path("back").asDouble(),t,b.i));
                if(drops.size()>BANANA.path("max").asInt())drops.remove(0);
                events.add(new Event("banana",b.i,0));
            }
            case "pigeon" -> {Boat c=pigeonTarget(b);if(c!=null)c.peck=RULES.path("pigeon").path("seconds").asDouble();events.add(new Event("pigeon",b.i,c==null?-1:c.i));}
            case "giant" -> {b.giant=GIANT.path("seconds").asDouble();events.add(new Event("giant",b.i,0));}
            default -> {b.curse=RULES.path("curse").path("seconds").asDouble();events.add(new Event("curse",b.i,0));}
        }
        return true;
    }
    Boat cannonTarget(Boat b){
        Boat best=null;double bestGap=Double.POSITIVE_INFINITY;
        for(Boat c:boats){
            if(c==b||c.done||c.dive>0)continue;double gap=b.z-c.z;
            if(gap<0.5||gap>CANNON.path("range").asDouble()||Math.abs(c.x-b.x)>CANNON.path("width").asDouble())continue;
            if(gap<bestGap){bestGap=gap;best=c;}
        }
        return best;
    }
    Boat pigeonTarget(Boat b){
        Boat lead=null,near=null;
        for(Boat c:boats){
            if(c==b||c.done||c.dive>0)continue;
            if(lead==null||c.z<lead.z)lead=c;
            if(c.z>=b.z&&(near==null||c.z<near.z))near=c;
        }
        return lead!=null&&lead.z<b.z?lead:near;
    }
    void steer(int i,int dir){Boat b=boat(i);if(b!=null&&b.human)b.steer=Integer.signum(dir);}
    void toBot(int i){Boat b=boat(i);if(b!=null){b.human=false;b.aim=b.x;b.taps.clear();}}
    Boat boat(int i){return i>=0&&i<boats.size()?boats.get(i):null;}
    int advance(double dt){return advance(dt,8);}
    /** 쌓인 시간만큼 STEP 씩 (maxSteps 까지만 — 화면은 8, 서버 틱은 넉넉히). */
    int advance(double dt,int maxSteps){acc=Math.min(acc+dt,STEP*maxSteps);int n=0;while(acc>=STEP-1e-9){acc-=STEP;step(STEP);n++;}return n;}
    boolean allDone(){return boats.stream().allMatch(b->b.done);}
    static void clampX(Boat b){b.x=Math.min(HW-MARGIN,Math.max(-HW+MARGIN,b.x));}
    int aheadOf(Boat b){int n=0;for(Boat c:boats)if(c!=b&&(c.done||c.z<b.z))n++;return n;}

    // ---------- 한 STEP ----------
    void step(double dt){
        t+=dt;
        boolean sprint=t>DURATION*0.75;
        List<Boat> humans=boats.stream().filter(b->b.human).toList();
        for(int k=drops.size()-1;k>=0;k--)if(t-drops.get(k).t()>BANANA.path("life").asDouble())drops.remove(k);
        double towAt=DURATION*TOW.path("from").asDouble(),deadline=DURATION-TOW.path("margin").asDouble();
        for(Boat b:boats){
            double zPrev=b.z;
            if(b.human){if(!b.done)b.v=approach(b.v,pedalTarget(tapRate(b.taps,t)),dt);}
            else botStep(b,dt,humans,sprint);
            b.v*=StrictMath.exp(-(b.done?FINISHED_DRAG:DRAG)*dt);
            if(b.peck>0){b.peck-=dt;b.v*=StrictMath.exp(-RULES.path("pigeon").path("drag").asDouble()*dt);}
            if(b.boost>0){b.boost-=dt;b.v=Math.min(MAX_V+BOOST.path("extra").asDouble()*SPEED,b.v+BOOST.path("accel").asDouble()*SPEED*dt);}
            if(b.bump>0)b.bump-=dt;
            if(b.dive>0)b.dive-=dt;
            if(b.giant>0)b.giant-=dt;
            if(b.curse>0)b.curse-=dt;
            if(b.spin>0)b.spin-=dt;
            if(b.item!=0)b.itemT+=dt;
            double st=b.spin>0?0:b.curse>0?-b.steer:b.steer;
            b.x+=st*(STEER.path("base").asDouble()+b.v*STEER.path("perSpeed").asDouble())*dt;
            if(!b.done)b.x+=driftSpeed(b.z,b.v)*dt;
            b.z-=b.v*dt;
            boolean under=b.dive>0;
            if(!b.done){
                int zone=currentZone(b.z);
                if(zone>=0&&zone!=b.cur)events.add(new Event("current",b.i,currents.get(zone).push()>0?1:0));
                b.cur=zone;
                if(!under)b.z+=currentAt(b.x,b.z)*dt;
                boolean inWake=false;
                if(!under&&b.giant<=0)for(Ship s:ships){
                    double dx=b.x-shipX(s,t),dz=b.z-s.z();
                    if(Math.abs(dz)<SHIP.path("halfWidth").asDouble()+0.9&&Math.abs(dx)<SHIP.path("halfLength").asDouble()+0.6){
                        if(b.bump<=0){b.v*=SHIP.path("speedMul").asDouble();b.bump=BUMP.path("seconds").asDouble();b.z+=sign1(dz)*SHIP.path("knock").asDouble();b.x+=s.dir()*BUMP.path("push").asDouble();events.add(new Event("ship",b.i,0));}
                        continue;
                    }
                    double behind=-s.dir()*dx,hl=SHIP.path("halfLength").asDouble();
                    if(behind>hl&&behind<hl+SHIP.path("wakeLength").asDouble()&&Math.abs(dz)<SHIP.path("wakeDepth").asDouble()){
                        inWake=true;b.x+=s.dir()*SHIP.path("wakePush").asDouble()*dt;b.v*=StrictMath.exp(-SHIP.path("wakeDrag").asDouble()*dt);
                    }
                }
                if(inWake&&!b.wake)events.add(new Event("wake",b.i,0));
                b.wake=inWake;
            }
            boolean edge=!b.done&&Math.abs(b.x)>=HW-MARGIN;
            clampX(b);
            if(edge)b.v*=StrictMath.exp(-EDGE_DRAG*dt);
            if(edge&&!b.edge)events.add(new Event("edge",b.i,0));
            b.edge=edge;
            boolean inWhirl=false;
            if(!under)for(Item it:items){
                if(it.kind().equals("whirl")){
                    if(Math.abs(b.z-it.z())>it.r()||Math.abs(b.x-it.x())>it.r())continue;
                    inWhirl=true;b.x+=(it.x()-b.x)*WHIRL.path("pull").asDouble()*dt;b.v*=StrictMath.exp(-WHIRL.path("drag").asDouble()*dt);continue;
                }
                double ix=itemX(it,t);
                if(Math.abs(b.z-it.z())>ITEMS.path("hitDepth").asDouble()||Math.abs(b.x-ix)>it.r()+ITEMS.path("hitPad").asDouble())continue;
                if(it.kind().equals("box")){
                    if(b.item==0&&!b.done){
                        int code=rollItem(loot.next(),aheadOf(b),boats.size());
                        if(code==CURSE){b.curse=RULES.path("curse").path("seconds").asDouble();events.add(new Event("curse",b.i,0));}
                        else{b.item=code;b.itemT=0;events.add(new Event("pickup",b.i,code));}
                    }
                }
                else if((it.kind().equals("buoy")||it.kind().equals("fake"))&&b.bump<=0&&b.giant<=0){
                    boolean fake=it.kind().equals("fake");
                    b.v*=fake?RULES.path("fake").path("speedMul").asDouble():BUMP.path("speedMul").asDouble();b.bump=BUMP.path("seconds").asDouble();b.x+=sign1(b.x-ix)*BUMP.path("push").asDouble();
                    events.add(new Event(fake?"fake":"bump",b.i,0));
                }
                else if(it.kind().equals("boost")&&b.boost<=0){b.boost=BOOST.path("seconds").asDouble();events.add(new Event("boost",b.i,0));}
            }
            if(inWhirl&&!b.whirl)events.add(new Event("whirl",b.i,0));
            b.whirl=inWhirl;
            if(!under&&b.giant<=0&&!b.done)for(int k=0;k<drops.size();k++){
                Drop d=drops.get(k);
                if(Math.abs(b.z-d.z())>1||Math.abs(b.x-d.x())>BANANA.path("radius").asDouble()+0.5)continue;
                b.v*=BANANA.path("speedMul").asDouble();b.spin=BANANA.path("spin").asDouble();b.bump=Math.max(b.bump,BUMP.path("seconds").asDouble());
                drops.remove(k);events.add(new Event("slip",b.i,0));break;
            }
            // 한강 구조대: 시간이 얼마 안 남으면 아직 못 온 배를 (사람은 계속 페달 밟는 배만) 끌어 줌
            if(!b.done&&t>=towAt&&(!b.human||t-b.lastTap<=TOW.path("idle").asDouble())){
                double need=Math.max(TOW.path("minSpeed").asDouble(),(b.z+L)/Math.max(0.5,deadline-t));
                double floor=zPrev-need*dt;
                if(b.z>floor){b.z=floor;if(!b.tow){b.tow=true;events.add(new Event("tow",b.i,0));}}
            }
            if(!b.done&&b.z<=-L){b.done=true;b.rank=++finished;b.finishT=t;b.steer=0;events.add(new Event("finish",b.i,b.rank));}
        }
        double reachGiant=GIANT.path("reach").asDouble();
        for(int i=0;i<boats.size();i++)for(int j=i+1;j<boats.size();j++){
            Boat a=boats.get(i),c=boats.get(j);
            if(a.dive>0||c.dive>0)continue;
            Boat big=(a.giant>0)!=(c.giant>0)?(a.giant>0?a:c):null;
            double reach=big!=null?reachGiant:0,dx=c.x-a.x,dz=c.z-a.z;
            if(Math.abs(dx)>=1.35+reach||Math.abs(dz)>=1.9+reach)continue;
            if(big!=null){
                Boat small=big==a?c:a;
                small.x+=sign1(small.x-big.x)*(1.35+reach-Math.abs(dx));clampX(small);
                if(small.bump<=0&&!small.done){small.v*=GIANT.path("speedMul").asDouble();small.bump=BUMP.path("seconds").asDouble();events.add(new Event("squash",big.i,small.i));}
                continue;
            }
            double push=(1.35-Math.abs(dx))/2*sign1(dx);a.x-=push;c.x+=push;if(Math.abs(dz)<1.5){Boat back=dz>0?c:a;back.v*=0.97;}
        }
    }
    void botStep(Boat b,double dt,List<Boat> humans,boolean sprint){
        if(b.done){b.steer=0;return;}
        double gap=0,best=Double.POSITIVE_INFINITY;
        for(Boat h:humans){double d=b.z-h.z;if(Math.abs(d)<best){best=Math.abs(d);gap=d;}}
        b.v=approach(b.v,aiTarget(b.skill,b.wob,t,gap,sprint),dt);
        double aim=b.aim;boolean dodged=false;
        for(Current c:currents)if(b.z<c.z0()+12&&b.z>c.z1()){aim=(c.push()>0?c.side():-c.side())*(HW-2);break;}
        for(Item it:items){
            double ahead=b.z-it.z();
            if(ahead<0.5||ahead>9)continue;
            double ix=itemX(it,t);
            if((it.kind().equals("buoy")||it.kind().equals("whirl"))&&Math.abs(ix-b.x)<it.r()+0.9&&!botMisses(it.z(),b.i)){aim=ix+(b.x>=ix?1:-1)*(it.r()+1.4);if(Math.abs(aim)>HW-1)aim=ix-Math.signum(aim)*(it.r()+1.4);dodged=true;break;}
            if(it.kind().equals("boost")&&Math.abs(ix-b.x)<3&&rand.next()<0.5){aim=ix;dodged=true;break;}
        }
        if(!dodged)for(Drop d:drops){
            double ahead=b.z-d.z();
            if(ahead>0.5&&ahead<7&&Math.abs(d.x()-b.x)<1.4){aim=d.x()+(b.x>=d.x()?1.8:-1.8);break;}
        }
        if(b.item!=0&&b.itemT>=LOOT.path("botDelay").asDouble()){
            if(!ITEM_NAMES.get(b.item-1).equals("cannon"))useItem(b.i);
            else{Boat c=cannonTarget(b);if(c!=null&&b.z-c.z>=CANNON.path("botMinGap").asDouble())useItem(b.i);}
        }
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
