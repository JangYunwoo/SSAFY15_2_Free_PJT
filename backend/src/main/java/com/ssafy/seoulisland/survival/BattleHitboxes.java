package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Authored resident regions shared with client prediction and the practice range. */
final class BattleHitboxes {
    static final JsonNode RULES;
    static {try(var stream=BattleHitboxes.class.getResourceAsStream("/battle-combat-rules.json")){RULES=new JsonMapper().readTree(stream);}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    static final Map<String,List<double[]>> LOCAL_SAMPLES=new HashMap<>();
    static {for(String posture:List.of("standing","crouched","prone"))LOCAL_SAMPLES.put(posture,sampleOffsets(posture));}
    record Hit(double t,String region,double multiplier) {}
    static String posture(BattleMatch.Fighter p){return p.prone?"prone":p.crouched?"crouched":"standing";}
    static JsonNode volumes(BattleMatch.Fighter p){return RULES.path("postures").path(posture(p));}
    static double[] row(JsonNode node){return new double[]{node.get(0).asDouble(),node.get(1).asDouble(),node.get(2).asDouble()};}
    static double[] local(double[] v,BattleMatch.Fighter p,double c,double s,double floor){double x=v[0]-p.x,z=v[2]-p.z;return new double[]{x*c+z*s,v[1]-floor,x*s-z*c};}
    static double[] world(double[] v,BattleMatch.Fighter p){double c=Math.cos(p.yaw),s=Math.sin(p.yaw);return new double[]{p.x+v[0]*c+v[2]*s,BattleTerrain.height(p.x,p.z)+p.lift+v[1],p.z+v[0]*s-v[2]*c};}
    static Hit trace(double[] from,double[] to,BattleMatch.Fighter p){
        double c=Math.cos(p.yaw),s=Math.sin(p.yaw),floor=BattleTerrain.height(p.x,p.z)+p.lift;
        double[] a=local(from,p,c,s,floor),b=local(to,p,c,s,floor);Hit first=null;
        for(String name:List.of("head","body","shoulders")){if(!volumes(p).has(name))continue;var box=volumes(p).path(name);String region=box.path("region").asText(name);double t=BattleRules.hit(a,b,row(box.path("min")),row(box.path("max")));
            if(Double.isFinite(t)&&(first==null||t<first.t()-1e-9))first=new Hit(t,region,RULES.path("multipliers").path(region).asDouble());}
        return first;
    }
    static double[] point(BattleMatch.Fighter p,String region,double x,double y,double z){var box=volumes(p).path(region);double[] lo=row(box.path("min")),hi=row(box.path("max"));return world(new double[]{lo[0]+(hi[0]-lo[0])*x,lo[1]+(hi[1]-lo[1])*y,lo[2]+(hi[2]-lo[2])*z},p);}
    static void offset(List<double[]> out,String posture,String region,double x,double y,double z){var box=RULES.path("postures").path(posture).path(region);double[] lo=row(box.path("min")),hi=row(box.path("max"));out.add(new double[]{lo[0]+(hi[0]-lo[0])*x,lo[1]+(hi[1]-lo[1])*y,lo[2]+(hi[2]-lo[2])*z});}
    static List<double[]> sampleOffsets(String posture){
        List<double[]> out=new ArrayList<>(40);offset(out,posture,"body",.5,.5,.5);offset(out,posture,"head",.5,.5,.5);offset(out,posture,"head",.5,.98,.5);
        for(double x:new double[]{.02,.98})for(double z:new double[]{.15,.85})offset(out,posture,"head",x,.9,z);
        offset(out,posture,"body",.02,.9,.5);offset(out,posture,"body",.98,.9,.5);offset(out,posture,"body",.5,.15,.5);offset(out,posture,"head",.5,.5,.98);offset(out,posture,"head",.5,.5,.02);
        if(RULES.path("postures").path(posture).has("shoulders"))for(double x:new double[]{.02,.98})for(double z:new double[]{.2,.8})offset(out,posture,"shoulders",x,.6,z);
        for(String region:List.of("body","head","shoulders"))if(RULES.path("postures").path(posture).has(region))for(double x:new double[]{.001,.999})for(double y:new double[]{.001,.999})for(double z:new double[]{.001,.999})offset(out,posture,region,x,y,z);
        return List.copyOf(out);
    }
    static List<double[]> samples(BattleMatch.Fighter p){
        List<double[]> out=new ArrayList<>(40);for(double[] offset:LOCAL_SAMPLES.get(posture(p)))out.add(world(offset,p));return out;
    }
    /** A bot receives an actually clear aim point; a fully covered target grants no position. */
    static double[] visiblePoint(BattleMatch.Fighter from,BattleMatch.Fighter to){
        double[] origin={from.x,BattleLocomotion.eye(from),from.z};
        for(double[] offset:LOCAL_SAMPLES.get(posture(to))){double[] point=world(offset,to);double world=BattleRules.worldHit(origin,point);if(!Double.isFinite(world)||world>1-1e-9)return point;}return null;
    }
    /** Four corners of the yaw-oriented horizontal envelope, including prone head/feet. */
    static List<double[]> footprint(BattleMatch.Fighter p){
        return footprint(p.x,p.z,p.yaw,posture(p));
    }
    static List<double[]> footprint(double x,double z,double yaw,String posture){
        double minX=Double.POSITIVE_INFINITY,minZ=minX,maxX=Double.NEGATIVE_INFINITY,maxZ=maxX;
        for(String region:List.of("head","body","shoulders")){var boxes=RULES.path("postures").path(posture);if(!boxes.has(region))continue;var box=boxes.path(region);minX=Math.min(minX,box.path("min").get(0).asDouble());minZ=Math.min(minZ,box.path("min").get(2).asDouble());maxX=Math.max(maxX,box.path("max").get(0).asDouble());maxZ=Math.max(maxZ,box.path("max").get(2).asDouble());}
        double c=Math.cos(yaw),s=Math.sin(yaw);List<double[]> out=new ArrayList<>(4);for(double[] v:new double[][]{{minX,minZ},{maxX,minZ},{maxX,maxZ},{minX,maxZ}})out.add(new double[]{x+v[0]*c+v[1]*s,z+v[0]*s-v[1]*c});return out;
    }
    static boolean overlaps(List<double[]> polygon,BattleObstacles.Solid solid){
        double[][] planes=solid.foot.length>0?solid.foot:new double[][]{{1,0,solid.x+solid.w},{-1,0,-solid.x+solid.w},{0,1,solid.z+solid.d},{0,-1,-solid.z+solid.d}};
        List<double[]> clipped=polygon;
        for(double[] plane:planes){List<double[]> next=new ArrayList<>();if(clipped.isEmpty())return false;double[] prev=clipped.getLast();double pd=plane[0]*prev[0]+plane[1]*prev[1]-plane[2];
            for(double[] point:clipped){double d=plane[0]*point[0]+plane[1]*point[1]-plane[2];if((d<=0)!=(pd<=0)){double t=pd/(pd-d);next.add(new double[]{prev[0]+(point[0]-prev[0])*t,prev[1]+(point[1]-prev[1])*t});}if(d<=0)next.add(point);prev=point;pd=d;}clipped=next;
        }return !clipped.isEmpty();
    }
}
