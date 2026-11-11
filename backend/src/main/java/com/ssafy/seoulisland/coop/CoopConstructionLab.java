package com.ssafy.seoulisland.coop;

import java.util.*;
import java.util.function.Consumer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 새 건설 작업장의 서버 시뮬레이션. 클라이언트는 키 입력만 전송하고 위치·시공·점수는 서버가 결정한다. */
final class CoopConstructionLab {
    private static final JsonNode SPEC = specification();
    record Credit(UUID player, String kind, int amount) {}
    static final class Worker {
        final UUID id; final String nickname;
        double x, z = 8, yaw; boolean online = true, foundation, facade;
        final List<String> carry = new ArrayList<>();
        int keys; long seq = -1, inputAt = Long.MIN_VALUE, rateAt; int messages;
        String message = "현재 공정의 자재를 가져와 작업 위치에 내려놓으세요.";
        Worker(UUID id, String nickname, int index) { this.id=id; this.nickname=nickname; x=index%2==0?-1.2:1.2;z=8-(index/2)*1.5; }
    }
    private final Map<UUID,Worker> workers = new LinkedHashMap<>();
    private final Consumer<Credit> credit;
    private long lastTick, revision; private double elapsed;
    private int stage, built, total, stock, perfect, good, misses, brokenGlass, combo;
    private boolean done;
    private UUID operator, manualBy, roofBy;
    private double angle, radius, height=1.1, turn, travel, hoist;
    private boolean loaded; private double dropAge=-1; private String dropGrade;
    private double tampProgress, since, lastHit=-10; private int attempts, bolts, failures;
    private final List<Boolean> boltResults = new ArrayList<>(); private double zone=.35;
    private final int pattern;
    private final double[] roofX=new double[3], roofY=new double[3], roofAngle=new double[3];
    private final boolean[] locked=new boolean[3]; private boolean roofStarted, roofReady;
    private Map<String,Object> glassBreak;
    private final Random random;
    static final int W=1,A=2,S=4,D=8,E=16,LEFT=32,RIGHT=64,UP=128,DOWN=256,R=512,F=1024;
    CoopConstructionLab(List<CoopSession.Member> members, long now, long seed, Consumer<Credit> credit) {
        this.lastTick=now; this.credit=credit; random=new Random(seed); pattern=random.nextInt(6);
        for(var m:members) workers.put(m.playerId,new Worker(m.playerId,m.nickname,workers.size()));
        for(int i=0;i<3;i++){roofX[i]=90+i*160;roofY[i]=320;roofAngle[i]=60;}
    }
    private static JsonNode specification() {
        try(var in=CoopConstructionLab.class.getResourceAsStream("/construction-team.json")) {
            if(in==null)throw new IllegalStateException("construction-team.json missing");
            return new ObjectMapper().readTree(in);
        } catch(Exception e){throw new IllegalStateException("건설 공정 설정을 읽지 못했습니다",e);}
    }
    int total(){return total;} boolean done(){return done;} int revision(){return (int)revision;}
    int teamStage(){return done?5:stage==0?0:stage==1?(built<3?1:2):stage==2?3:roofReady?5:4;}
    private int jobs(){return stage==1?6:stage==3?1:3;}
    private String material(){return stage==0?"concrete":stage==2?"glass":"steel";}
    private double[] pad(){
        if(stage==0)return new double[][]{{-1.6,-2},{1.6,-2},{0,-4}}[Math.min(2,built)];
        if(stage==1)return new double[]{new double[]{-1.8,0,1.8}[built%3],4.2};
        if(stage==2){var p=SPEC.path("glassStations").path(Math.min(2,built)).path("pad");return new double[]{p.path("x").asDouble(),p.path("z").asDouble()};}
        return new double[]{0,4.3};
    }
    private double[] target(){
        if(stage==0){var p=pad();return new double[]{p[0],p[1],.35};}
        if(stage==1){var p=SPEC.path("steelTargets").path(Math.min(5,built));return new double[]{p.path(0).asDouble(),p.path(1).asDouble(),p.path(2).asDouble()};}
        if(stage==2){var p=SPEC.path("glassStations").path(Math.min(2,built)).path("target");return new double[]{p.path("x").asDouble(),p.path("z").asDouble(),2};}
        return new double[]{0,-2.8125,2.91875};
    }
    private boolean atWork(Worker w){var p=pad();return Math.hypot(w.x-p[0],w.z-p[1])<(stage==2?.8:1.9)&&(stage!=2||deck(w.x,w.z));}
    void online(UUID id,boolean online){var w=workers.get(id);if(w==null)return;w.online=online;w.keys=0;if(!online)release(id);}
    private void release(UUID id){
        if(id.equals(operator)){if(dropAge>=0){stock+=stage==3?3:2;dropAge=-1;}operator=null;turn=travel=hoist=0;}
        if(id.equals(manualBy)){stock+=2;manualBy=null;tampProgress=0;}
        if(id.equals(roofBy))roofBy=null;
    }
    /** 순번과 짧은 입력 만료로 지연 패킷·연결 해제 후 지속 조작을 막는다. */
    boolean input(UUID id,JsonNode input,long now){
        var w=workers.get(id);if(w==null||!w.online||done)return false;
        long seq=input.path("seq").asLong(-1);int keys=input.path("keys").asInt(-1);
        if(seq<=w.seq||seq>9_007_199_254_740_991L||keys<0||keys>2047)return false;
        if(now-w.rateAt>=1000){w.rateAt=now;w.messages=0;}if(++w.messages>30)return false;
        w.seq=seq;w.keys=keys;w.inputAt=now;
        String action=input.path("action").asText("");
        if(action.isEmpty())return true;
        if(input.path("task").asLong(-1)!=revision)return true;
        switch(action){
            case "interact" -> interact(w);
            case "strike" -> strike(w,input);
            case "roof" -> roof(w,input);
            default -> { return false; }
        }
        return true;
    }
    private void interact(Worker w){
        if(w.id.equals(operator)){operator=null;w.message="크레인에서 내렸어요.";return;}
        if(w.id.equals(manualBy))return;
        double sz=material().equals("concrete")?4:material().equals("glass")?-4:0;
        if(Math.hypot(w.x+7,w.z-sz)<1.9){
            if(w.carry.size()>=2){w.message="손이 가득 찼어요. 작업 위치에 내려놓으세요.";return;}
            if(!w.carry.isEmpty()&&!w.carry.getFirst().equals(material())){w.message="이전 공정 자재는 현재 공정에 사용할 수 없어요.";w.carry.clear();return;}
            w.carry.add(material());credit.accept(new Credit(w.id,"picked",1));w.message="자재 확보! 노란 작업 위치로 운반하세요.";return;
        }
        if(!atWork(w)){w.message="노란 작업 위치에 가까이 가세요.";return;}
        if(!w.carry.isEmpty()){
            if(!w.carry.getFirst().equals(material())){w.carry.clear();return;}
            int count=w.carry.size();stock+=count;w.carry.clear();credit.accept(new Credit(w.id,"delivered",count));w.message="납품 완료! E를 눌러 작업을 시작하세요.";return;
        }
        if(manualBy!=null||operator!=null||roofBy!=null){w.message="다른 주민이 작업 중이에요. 자재 운반을 도와주세요.";return;}
        if(dropAge>=0){w.message="자재를 안착시키고 있어요.";return;}
        if(stage==3&&!roofReady){
            if(stock<3&&!roofStarted){w.message="지붕 조립에는 철골 3개가 필요해요.";return;}
            roofStarted=true;roofBy=w.id;w.message="패널을 같은 모양의 자리에 맞춰 조립하세요.";return;
        }
        if(stage==1||stage==3){
            if(!loaded&&stock<(stage==3?3:2)){w.message="자재를 더 가져와 주세요.";return;}
            operator=w.id;if(!loaded)load();w.message="크레인 탑승! 방향키 · R/F 승강 · Space 분리";return;
        }
        if(stock<2){w.message="자재 2개가 필요해요.";return;}
        stock-=2;manualBy=w.id;tampProgress=0;attempts=bolts=failures=0;boltResults.clear();since=elapsed;lastHit=elapsed-.3;nextZone();
        w.message=stage==0?"E를 유지해 작업 진행":"초록 구간에서 Space! 2번 실패하면 유리가 깨져요.";
    }
    private void load(){
        var p=pad();double x=p[0]+1.6-4+(stage==3?2.7:0),z=p[1]-1;
        angle=Math.atan2(z,x);radius=Math.hypot(x,z);height=1.1;turn=travel=hoist=0;loaded=true;stock-=stage==3?3:2;
    }
    private double meter(){return .5+.5*Math.sin((elapsed-since)*3);}
    private void nextZone(){zone=.2+random.nextDouble()*.56;}
    private void strike(Worker w,JsonNode input){
        if(w.id.equals(manualBy)&&stage==2){
            if(!atWork(w)||elapsed-lastHit<.22)return;
            double at=clamp(input.path("at").asDouble(elapsed),elapsed-.15,elapsed+.05);
            double p=.5+.5*Math.sin((at-since)*3);
            boolean hit=p>=zone&&p<=zone+.14;lastHit=elapsed;since=elapsed+.5;attempts++;boltResults.add(hit);
            if(hit)bolts++;else{failures++;misses++;combo=0;credit.accept(new Credit(w.id,"miss",1));}
            if(failures==2){brokenGlass++;glassBreak=map("x",target()[0],"z",target()[1],"y",2,"at",elapsed,"id",brokenGlass);manualBy=null;w.message="유리가 깨졌어요! 유리 2개를 다시 가져오세요.";revision++;return;}
            if(attempts==4){manualBy=null;complete(w,failures==0?"PERFECT":"GOOD");}else nextZone();return;
        }
        if(!w.id.equals(operator)||dropAge>=0)return;
        if(!loaded){if(stock>=(stage==3?3:2))load();return;}
        var t=target();double x=4+Math.cos(angle)*radius,z=1+Math.sin(angle)*radius;
        double floor=support(x,z);
        if(height<floor-1e-7||height>t[2]+.7||height<t[2]+.25){w.message="R/F로 건물 착지면 위 높이에 맞춰 주세요.";return;}
        if(Math.hypot(turn*radius,Math.hypot(travel,hoist))>.65){w.message="조작을 멈추고 흔들림을 가라앉혀 주세요.";return;}
        double d=Math.hypot(x-t[0],z-t[1]);dropGrade=d<=.28?"PERFECT":d<=.8?"GOOD":"MISS";dropAge=0;loaded=false;
    }
    private void roof(Worker w,JsonNode input){
        if(!w.id.equals(roofBy)||stage!=3||roofReady)return;
        int i=input.path("piece").asInt(-1);double x=input.path("x").asDouble(Double.NaN),y=input.path("y").asDouble(Double.NaN),a=input.path("angle").asDouble(Double.NaN);
        if(i<0||i>=3||locked[i]||!Double.isFinite(x)||!Double.isFinite(y)||!Double.isFinite(a)||x<40||x>460||y<40||y>380)return;
        roofX[i]=x;roofY[i]=y;roofAngle[i]=((a%360)+360)%360;
        var slot=SPEC.path("roofPatterns").path(pattern).path("pieces").path(i);
        double d=Math.hypot(x-slot.path("targetX").asDouble(),y-slot.path("targetY").asDouble());
        double da=Math.abs(((roofAngle[i]+540)%360)-180);
        if(!input.path("lock").asBoolean(false)||d>24||da>16)return;
        roofX[i]=slot.path("targetX").asDouble();roofY[i]=slot.path("targetY").asDouble();roofAngle[i]=0;locked[i]=true;
        score(w,d<=9&&da<=5?"PERFECT":"GOOD");credit.accept(new Credit(w.id,"assembled",1));
        roofReady=locked[0]&&locked[1]&&locked[2];if(roofReady){roofBy=null;revision++;w.message="지붕 조립 완료! 크레인으로 한 번 올려 주세요.";}
    }
    boolean tick(long now){
        double dt=Math.min(.25,Math.max(0,(now-lastTick)/1000.0));lastTick=now;if(done||dt<=0)return false;
        int steps=(int)Math.ceil(dt/.025);for(int i=0;i<steps;i++)step(dt/steps,now);return true;
    }
    private void step(double dt,long now){
        if(done)return;elapsed+=dt;
        for(var w:workers.values()){
            if(!w.online)continue;if(now-w.inputAt>400)w.keys=0;
            if(w.id.equals(operator)||w.id.equals(roofBy))continue;
            double dx=bit(w.keys,D)-bit(w.keys,A),dz=bit(w.keys,S)-bit(w.keys,W),scale=dt*3.3/Math.max(1,Math.hypot(dx,dz));
            double x=clamp(w.x+dx*scale,-9,9),z=clamp(w.z+dz*scale,-6,9),oldY=ground(w);
            if(!blocked(w,x,w.z,oldY))w.x=x;if(!blocked(w,w.x,z,oldY))w.z=z;
            if(dx!=0||dz!=0)w.yaw=Math.atan2(dx,dz);
            if(w.z>=3)w.foundation=false;else if(stage==0&&(inside(w.x,w.z)||Math.abs(w.x)<1.2))w.foundation=true;
            if(w.z>=3.4)w.facade=false;else if(stage==2&&(deck(w.x,w.z)||ramp(w.x,w.z)))w.facade=true;
        }
        if(manualBy!=null){var w=workers.get(manualBy);if(w==null||!w.online||!atWork(w)){release(manualBy);}else if(stage==0&&(w.keys&E)!=0){tampProgress+=dt;if(tampProgress>=3.6){manualBy=null;complete(w,"GOOD");}}}
        if(operator!=null&&dropAge<0){var w=workers.get(operator);int keys=w!=null&&w.online?w.keys:0;
            double oldAngle=angle,oldRadius=radius,oldHeight=height;
            double k=1-Math.exp(-dt*3.2);turn+=((bit(keys,RIGHT)-bit(keys,LEFT))*.38-turn)*k;travel+=((bit(keys,UP)-bit(keys,DOWN))*1.6-travel)*k;hoist+=((bit(keys,R)-bit(keys,F))*1.2-hoist)*k;
            angle+=turn*dt;radius=clamp(radius+travel*dt,1.2,12);height=clamp(height+hoist*dt,.4,6.1);
            if(loaded){
                double floor=support(4+Math.cos(angle)*radius,1+Math.sin(angle)*radius);
                if(floor>oldHeight+1e-6){angle=oldAngle;radius=oldRadius;turn=travel=0;floor=support(4+Math.cos(angle)*radius,1+Math.sin(angle)*radius);}
                if(height<floor){height=Math.max(oldHeight,floor);hoist=0;}
            }
        }
        if(dropAge>=0){dropAge+=dt;if(dropAge>=.75){dropAge=-1;var w=workers.get(operator);if("MISS".equals(dropGrade)){stock+=stage==3?3:2;misses++;combo=0;if(w!=null)credit.accept(new Credit(w.id,"miss",1));}else if(w!=null)complete(w,dropGrade);}}
    }
    private double support(double x,double z){
        var t=target();double sx=stage==3?3.6:.75,sz=stage==3?2.5:.41,top=0;
        double ox=Math.max(0,Math.abs(x)-sx)/3.75,oz=Math.max(0,Math.abs(z+2.8125)-sz)/2.576;
        if(ox*ox+oz*oz<1){boolean inside=Math.pow((Math.abs(x)+sx)/3.3,2)+Math.pow((Math.abs(z+2.8125)+sz)/2.184,2)<=1;top=stage==1?.35:inside?2.91875:3.18;}
        if(stage==1)for(int i=0;i<48*built/6;i++){
            double a=i*Math.PI*2/48,cx=Math.cos(a)*3.4875,cz=-2.8125+Math.sin(a)*2.38266;
            if(Math.abs(x-cx)<sx+.04&&Math.abs(z-cz)<sz+.04)top=Math.max(top,2.94375);
        }
        if(stage==1)for(int i=0;i<built;i++){var p=SPEC.path("steelTargets").path(i);if(Math.abs(x-p.path(0).asDouble())<.85+sx&&Math.abs(z-p.path(1).asDouble())<.3+sz)top=Math.max(top,p.path(2).asDouble()+.16);}
        if(Math.abs(x-t[0])<(stage==3?1.7:.85)+sx&&Math.abs(z-t[1])<(stage==3?1.2:.85)+sz)top=Math.max(top,t[2]);
        // 완성 지붕은 타워와 운전실을 관통할 수 없다.
        if(stage==3&&Math.abs(x-4)<sx+.4&&Math.abs(z-1)<sz+.4)top=Math.max(top,7);
        return top+.25;
    }
    private static boolean inside(double x,double z){return Math.pow(x/3.6,2)+Math.pow((z+2.8)/2.6,2)<=1;}
    private static boolean deck(double x,double z){return Math.abs(x)<=3&&z>=-.55&&z<=1.1;}
    private static boolean ramp(double x,double z){return Math.abs(x)<=1.1&&z>1.1&&z<=3.4;}
    private double ground(Worker w){if(stage==2||w.facade)return deck(w.x,w.z)?.85:ramp(w.x,w.z)?.85*(3.4-w.z)/2.3:0;if(stage==0||w.foundation)return inside(w.x,w.z)?.35:Math.abs(w.x)<=1.2&&w.z>=-.7&&w.z<=3?.35*(3-w.z)/3:0;return 0;}
    private boolean blocked(Worker w,double x,double z,double fromY){
        if((stage==2||w.facade)&&(deck(x,z)?.85:ramp(x,z)?.85*(3.4-z)/2.3:0)>fromY+.15)return true;
        boolean hull=Math.pow(x/3.75,2)+Math.pow((z+2.8125)/2.576,2)<1;
        return hull&&!((stage==0||w.foundation)&&(inside(x,z)||(Math.abs(x)<=1.2&&z>=-.7)))&&!((stage==2||w.facade)&&(deck(x,z)||ramp(x,z)));
    }
    private void score(Worker w,String grade){if("PERFECT".equals(grade)){perfect++;combo++;credit.accept(new Credit(w.id,"perfect",1));}else{good++;combo=0;credit.accept(new Credit(w.id,"good",1));}}
    private void complete(Worker w,String grade){
        built++;total++;score(w,grade);credit.accept(new Credit(w.id,"assembled",1));w.message=grade+"! 설치 완료";operator=null;loaded=false;revision++;
        if(built<jobs())return;
        if(stage==3){done=true;return;}
        stage++;built=0;stock=0;manualBy=null;for(var p:workers.values()){p.carry.clear();p.keys=0;p.message="다음 공정! 새 자재를 가져와 주세요.";}
    }
    private Map<String,Object> crane(){return map("angle",angle,"radius",radius,"height",height,"turn",turn,"travel",travel,"hoist",hoist,"swayX",0,"swayZ",0,"swayVX",0,"swayVZ",0,"loaded",loaded);}
    Map<String,Object> view(){
        var v=map("team",true,"task",revision,"stage",stage,"built",built,"total",total,"stock",stock,"perfect",perfect,"good",good,"misses",misses,"combo",combo,"score",perfect*50+good*25,"elapsed",elapsed,"done",done,"brokenGlass",brokenGlass,"glassBreak",glassBreak,"operator",operator,"manualBy",manualBy,"roofBy",roofBy,"crane",crane(),"teamStage",teamStage());
        if(manualBy!=null)v.put("manual",map("kind",stage==0?"tamp":"bolt","progress",tampProgress,"cost",2,"attempts",attempts,"bolts",bolts,"failures",failures,"results",List.copyOf(boltResults),"since",since,"zone",map("start",zone,"end",zone+.14)));
        if(dropAge>=0){var t=target();double x=4+Math.cos(angle)*radius,z=1+Math.sin(angle)*radius;v.put("drop",map("x",x-t[0],"z",z-t[1],"height",height,"trolleyX",x,"trolleyZ",z,"landingY",t[2]+.25,"age",dropAge,"grade",dropGrade));}
        v.put("roof",map("pattern",pattern,"started",roofStarted,"ready",roofReady,"pieces",java.util.stream.IntStream.range(0,3).mapToObj(i->map("x",roofX[i],"y",roofY[i],"angle",roofAngle[i],"locked",locked[i])).toList()));
        v.put("workers",workers.values().stream().map(w->map("id",w.id,"nickname",w.nickname,"x",w.x,"z",w.z,"yaw",w.yaw,"carry",List.copyOf(w.carry),"foundation",w.foundation,"facade",w.facade,"online",w.online,"seq",w.seq,"message",w.message)).toList());return v;
    }
    private static double bit(int keys,int mask){return (keys&mask)==0?0:1;}
    private static double clamp(double value,double lo,double hi){return Math.max(lo,Math.min(hi,value));}
    private static Map<String,Object> map(Object...pairs){var result=new LinkedHashMap<String,Object>();for(int i=0;i<pairs.length;i+=2)result.put((String)pairs[i],pairs[i+1]);return result;}
}
