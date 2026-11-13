package com.ssafy.seoulisland.story;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.json.JsonMapper;

/** Server examiner for accepted island poses. Shared course/rules; parity fixtures exercise the player examiner. */
public final class AgentDrivingExam {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    static final JsonNode SPEC;
    static {
        try (var in = AgentDrivingExam.class.getResourceAsStream("/license-exam.json")) { SPEC = JSON.readTree(in); }
        catch (Exception e) { throw new ExceptionInInitializerError(e); }
    }
    public record Pose(double x, double z, double heading, boolean driving, long at) {}
    public final int bay, seed;
    public String status = "running", reason;
    public int mission, score = 100, retries;
    public double t, p, maxP, off, offTotal, held, fast, green, speed;
    public boolean stopped, retry, offMark;
    public String light = "red";
    public final List<ObjectNode> events;
    public final List<Map<String,Object>> marks = new ArrayList<>();
    private Pose previous;

    public AgentDrivingExam(int bay, int seed) {
        this.bay = bay; this.seed = seed; this.events = plan(seed);
    }
    static double number(JsonNode n, String key) { return n.path(key).asDouble(); }
    static double rule(String key) { return number(SPEC.path("rules"), key); }
    static double along(double x, double z) { double p = nearest(x,z)[0] - number(SPEC,"startS"); return p < 0 ? p + number(SPEC,"courseLength") : p; }
    static double progress(double x, double z) {
        double p = nearest(x,z)[0] - number(SPEC,"startS"), len = number(SPEC,"courseLength");
        if (p < -3) p += len; if (p > len - 3) p -= len; return p;
    }
    static double[] nearest(double x, double z) {
        var points = SPEC.path("course"); double best=Double.POSITIVE_INFINITY, at=0, width=number(SPEC,"roadWidth"), cx=0,cz=0,dx=0,dz=1;
        for(int i=1;i<points.size();i++) {
            var a=points.get(i-1); var b=points.get(i);
            double ax=a.get(0).asDouble(),az=a.get(1).asDouble(),vx=b.get(0).asDouble()-ax,vz=b.get(1).asDouble()-az;
            double q=Math.max(0,Math.min(1,((x-ax)*vx+(z-az)*vz)/Math.max(1e-12,vx*vx+vz*vz)));
            double px=ax+vx*q,pz=az+vz*q,d=Math.hypot(x-px,z-pz);
            if(d<best) {
                best=d;at=a.get(2).asDouble()+(b.get(2).asDouble()-a.get(2).asDouble())*q;
                String tag=b.get(3).asText(); width=number(SPEC,"roadWidth");
                if(tag.equals("s")) {
                    var curve=SPEC.path("sCurve");
                    double k=Math.max(0,Math.min(1,Math.min((at-number(curve,"start"))/1.5,(number(curve,"end")-at)/1.5)));
                    width+=(number(SPEC,"sWidth")-width)*k*k*(3-2*k);
                }
                if(tag.equals("fork")) { var f=SPEC.path("fork"); double k=Math.max(0,Math.min(1,Math.min(at-number(f,"s0"),number(f,"s1")-at)/number(f,"taper"))); width+=(3.7-width)*k; }
                cx=px;cz=pz;double len=Math.hypot(vx,vz);dx=vx/len;dz=vz/len;
            }
        }
        return new double[]{at,best,width,cx,cz,dx,dz};
    }
    static boolean onCourse(double x,double z) {
        var island=SPEC.path("island");
        if(Math.abs(x-number(island,"x"))<=number(island,"hw") && z>=number(island,"z0") && z<=number(island,"z1")) return false;
        var yard=SPEC.path("yard");var cross=SPEC.path("cross");double road=number(SPEC,"roadWidth");
        if(x<number(yard,"x0")-1||x>number(cross,"entryX")+.5||z<number(yard,"z0")||z>number(yard,"z1"))return false;
        if(Math.abs(z-number(cross,"z"))<=road/2&&x>=number(cross,"x")-road/2&&x<=number(cross,"entryX"))return true;
        var park=SPEC.path("parking");var zs=park.path("zs");
        if(x>=number(park,"x0")&&x<=number(park,"roadX")&&z<=zs.get(0).asDouble()+number(park,"w")/2&&z>=zs.get(zs.size()-1).asDouble()-number(park,"w")/2)return true;
        double[] n=nearest(x,z);return n[1]<=n[2]/2+.05;
    }
    static boolean parked(int bay,Pose c) {
        var park=SPEC.path("parking");double z=park.path("zs").get(bay).asDouble(),w=number(park,"w");
        if(Math.abs(Math.cos(c.heading))>0.5) return false;
        double fx=Math.sin(c.heading),fz=Math.cos(c.heading);
        for(int a:new int[]{-1,1}) for(int b:new int[]{-1,1}) {
            double x=c.x+fx*a*rule("carLength")/2+fz*b*rule("carWidth")/2;
            double pz=c.z+fz*a*rule("carLength")/2-fx*b*rule("carWidth")/2;
            if(x<number(park,"x0")-.08 || x>number(park,"roadX")-number(SPEC,"roadWidth")/2+.08 || pz<z-w/2-.08 || pz>z+w/2+.08)return false;
        }
        return true;
    }
    void deduct(String id,int points,String why) { score=Math.max(0,score-points);marks.add(Map.of("id",id,"pts",points,"why",why)); }
    void fail(String why) {status="failed";reason=why;deduct(section(),100,why);}
    public String section(){return new String[]{"stop","light","park","curve","speed","finish","finish"}[Math.min(mission,6)];}
    void retry(String why) {
        if(retries>=rule("maxRetries")){fail(why);return;}
        retries++;deduct(section(),5,why);retry=true;maxP=mission==0?0:number(SPEC.path("stopLines").path("stop"),"p"); held=0;stopped=false;green=0;light="red";
    }
    public void accept(Pose c) {
        if(!status.equals("running"))return;
        if(!Double.isFinite(c.x+c.z+c.heading)){fail("invalid_pose");return;}
        if(previous==null){previous=c;return;}
        double dt=(c.at-previous.at)/1000.0;
        if(dt<=0)return;
        if(dt>1.0){status="interrupted";reason="connection_gap";return;}
        double distance=Math.hypot(c.x-previous.x,c.z-previous.z),speed=distance/dt/.75;
        if(retry) {
            var pose=mission==0?SPEC.path("start"):SPEC.path("stopLines").path("stop");
            double z=number(pose,"z")-(mission==1?.6:0);
            if(Math.hypot(c.x-number(pose,"x"),c.z-z)<.35) {retry=false;previous=c;return;}
            previous=c;return;
        }
        if(distance>Math.max(.8,dt*12)){fail("position_jump");return;}
        previous=c;t+=dt;
        step(c,speed,dt);
    }
    // Also used by parity fixtures, whose speed is known before rounding/network sampling.
    public void step(Pose c,double speed,double dt) {
        if(!status.equals("running"))return;
        this.speed=speed;
        if(!c.driving){fail("not_driving");return;}
        var yard=SPEC.path("yard");
        if(c.x<number(yard,"x0")-1.5 || c.x>Math.max(number(yard,"x1"),number(SPEC.path("cross"),"entryX"))+1 || c.z<number(yard,"z0")-1 || c.z>number(yard,"z1")+1){fail("away");return;}
        if(t>rule("timeLimit")){fail("time_limit");return;}
        p=progress(c.x,c.z);maxP=Math.max(maxP,p);
        if(maxP-p>rule("backwardMax")){fail("wrong_way");return;}
        if(!onCourse(c.x,c.z)) {
            off+=dt;offTotal+=dt;
            if(offTotal>rule("offPenaltyAt")&&!offMark){offMark=true;deduct("off",5,"코스 이탈");}
            if(off>rule("offCourseMax")){fail("off_course");return;}
        }
        held=speed<rule("stopSpeed")?held+dt:0;
        stepEvents(c,speed,dt);
        if(mission<=1) {
            double line=number(SPEC.path("stopLines").path(section()),"p");
            if(mission==1&&stopped){green+=dt;if(green>=rule("greenAfter"))light="green";
                if(light.equals("green")&&p>line+1){mission++;stopped=false;held=0;}
                else if(light.equals("red")&&p>line+.5)retry("red_light");return;}
            if(p>line+(mission==0?rule("stopFail"):.5)){retry(mission==0?"stop_missed":"red_light");return;}
            boolean zone=mission==0?p>=line-rule("stopZone")&&p<=line+rule("stopOver"):p>=line-3&&p<=line+.15;
            if(zone&&held>=rule("stopHold")){if(mission==0){mission++;held=0;light="red";}else{stopped=true;green=0;}}return;
        }
        var landmarks=SPEC.path("landmarks");
        if(mission==2){if(parked(bay,c)&&held>=rule("parkHold")){mission++;held=0;return;}
            if(p>number(landmarks,"parkEnd")+2&&!parked(bay,c))fail("parking_missed");return;}
        if(mission==3){if(p>number(landmarks,"curveEnd")+.5)mission++;return;}
        if(mission==4){if(p>=number(landmarks,"speedFrom")-.3&&p<=number(landmarks,"speedTo")){fast=speed*9>number(SPEC,"speedLimit")+rule("speedSlack")?fast+dt:0;if(fast>rule("speedHold")){fail("speeding");return;}}
            if(p>number(landmarks,"speedTo"))mission++;return;}
        if(p>=number(landmarks,"finish")){mission=6;status=score>=number(SPEC,"passScore")?"passed":"failed";if(status.equals("failed"))reason="low_score";}
    }
    void stepEvents(Pose c,double speed,double dt) {
        for(var e:events) {
            String state=e.path("state").asText(),id=e.path("id").asText();if(state.equals("done")||state.equals("miss"))continue;
            double at=number(e,"p");
            if(id.equals("crosswalk")){
                if(state.equals("todo")){if(p>=at-rule("cwAhead")-speed*.75&&p<at){e.put("state","now");e.put("ped",0);}continue;}
                double ped=Math.min(1,number(e,"ped")+dt/rule("pedSecs"));e.put("ped",ped);
                if(ped>.12&&ped<.88&&!e.path("bad").asBoolean()&&p>=at-rule("cwBand")){e.put("bad",true);deduct(id,10,"보행자 보호 위반");}
                if(ped>=1)e.put("state",e.path("bad").asBoolean()?"miss":"done");
            }else if(id.equals("hazard")){
                if(state.equals("todo")){if(p>=at-rule("hazardAhead")-speed*.75&&p<at){e.put("state","now");e.put("at",t);}continue;}
                if(speed<rule("hazardStop")){boolean late=t-number(e,"at")>rule("hazardSecs");if(late)deduct(id,5,"돌발 정지 지연");e.put("state",late?"miss":"done");e.put("end",t);}
                else if(p>=at-rule("hazardHit")){deduct(id,10,"돌발 정지 실패");e.put("state","miss");e.put("end",t);}
            }else{
                if(state.equals("todo")){if(p>=number(e,"from")-rule("turnAhead")-speed*.75&&p<at)e.put("state","now");continue;}
                if(p>at+rule("turnWindow")){deduct(id,10,"갈림길 미준수");e.put("state","miss");continue;}
                if(p<at-rule("turnWindow"))continue;
                double[] n=nearest(c.x,c.z);double offset=(c.x-n[3])*n[6]-(c.z-n[4])*n[5];
                if(Math.abs(offset)<rule("laneSide"))continue;
                boolean ok=(offset>0)==e.path("dir").asText().equals("left");if(!ok)deduct(id,10,"반대 방향");e.put("state",ok?"done":"miss");
            }
        }
    }
    static final class Rng {int rs;Rng(int seed){rs=seed;}double next(){int v=(rs+=0x6D2B79F5);v=(v^(v>>>15))*(v|1);v^=v+((v^(v>>>7))*(v|61));return Integer.toUnsignedLong(v^(v>>>14))/4294967296.0;}int pick(int n){return Math.min(n-1,(int)(next()*n));}}
    static List<ObjectNode> plan(int seed) {
        var r=new Rng(seed);var order=new ArrayList<>(List.of("crosswalk","hazard","turn"));for(int i=2;i>0;i--){int j=r.pick(i+1);Collections.swap(order,i,j);}int count=r.next()<.5?2:3;var ids=order.subList(0,count);
        String cw=r.pick(2)==0?"north":"school",dir=r.pick(2)==0?"left":"right";int side=r.pick(2)==0?-1:1;String who=new String[]{"duck","rabbit","bear"}[r.pick(3)],thing=new String[]{"dog","cat","duckling"}[r.pick(3)];double hz=r.next(),hp=r.next();
        var out=new ArrayList<ObjectNode>();var spots=SPEC.path("eventSpots");
        if(ids.contains("crosswalk")){var e=JSON.createObjectNode();e.put("id","crosswalk");e.put("spot",cw);e.put("p",number(spots.path("crosswalk"),cw));e.put("side",side);e.put("who",who);e.put("state","todo");e.put("ped",0);e.put("bad",false);out.add(e);}
        if(ids.contains("turn")){var e=JSON.createObjectNode();e.put("id","turn");e.put("dir",dir);e.put("from",number(spots.path("turn"),"from"));e.put("p",number(spots.path("turn"),"p"));e.put("state","todo");out.add(e);}
        if(ids.contains("hazard")){var names=new ArrayList<>(List.of("north","west","school"));names.removeIf(k->k.equals("west")&&ids.contains("turn")||ids.contains("crosswalk")&&k.equals(cw));String spot=names.get((int)(hz*names.size()));var range=spots.path("hazard").path(spot);var e=JSON.createObjectNode();e.put("id","hazard");e.put("spot",spot);e.put("p",range.get(0).asDouble()+(range.get(1).asDouble()-range.get(0).asDouble())*hp);e.put("thing",thing);e.put("state","todo");e.put("at",0);e.put("end",0);out.add(e);}
        out.sort(Comparator.comparingDouble(e->number(e,"p")));return out;
    }
    public Map<String,Object> view(){var out=new LinkedHashMap<String,Object>();out.put("status",status);out.put("reason",reason);out.put("mission",mission);out.put("score",score);out.put("speed",speed);out.put("retries",retries);out.put("retry",retry);out.put("light",light);out.put("stopped",stopped);out.put("held",held);out.put("t",t);out.put("p",p);out.put("bay",bay);out.put("seed",seed);out.put("events",events.stream().map(ObjectNode::deepCopy).toList());out.put("marks",List.copyOf(marks));return out;}
}
