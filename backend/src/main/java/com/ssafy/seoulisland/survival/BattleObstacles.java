package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** Compiled shared solids. Broad phase grid avoids scanning every building wall for each bot step. */
final class BattleObstacles {
    static final class Solid {
        double x,z,y,w,h,d;double[][] planes,foot;
        Solid(JsonNode c){x=c.path("x").asDouble();z=c.path("z").asDouble();w=c.path("width").asDouble()/2;d=c.path("depth").asDouble()/2;h=c.path("height").asDouble();y=c.has("baseY")?c.path("baseY").asDouble():BattleTerrain.height(x,z);planes=rows(c.path("planes"));foot=rows(c.path("footprintPlanes"));}
        boolean vertical(double floor){return y<floor+1.7&&y+h>floor+.05;}
        boolean contains(double px,double pz,double padding){if(Math.abs(px-x)>w+padding||Math.abs(pz-z)>d+padding)return false;if(foot.length==0)return true;for(var p:foot)if(p[0]*px+p[1]*pz>p[2]+padding)return false;return true;}
        double hit(double[] a,double[] b,double padding){
            double broad=BattleRules.hit(a,b,new double[]{x-w-padding,y-padding,z-d-padding},new double[]{x+w+padding,y+h+padding,z+d+padding});
            return Double.isFinite(broad)&&planes.length>0?clip(a,b,planes,padding):broad;
        }
        double walkHit(double x,double z,double tx,double tz){
            if(foot.length==0)return BattleRules.hit(new double[]{x,.5,z},new double[]{tx,.5,tz},new double[]{this.x-w-.4,0,this.z-d-.4},new double[]{this.x+w+.4,1,this.z+d+.4});
            double[][] p=new double[foot.length][4];for(int i=0;i<foot.length;i++)p[i]=new double[]{foot[i][0],0,foot[i][1],foot[i][2]};return clip(new double[]{x,0,z},new double[]{tx,0,tz},p,.4);
        }
    }
    static double[][] rows(JsonNode node){double[][] out=new double[node.size()][];for(int i=0;i<out.length;i++){out[i]=new double[node.get(i).size()];for(int j=0;j<out[i].length;j++)out[i][j]=node.get(i).get(j).asDouble();}return out;}
    static final List<Solid> ALL=new ArrayList<>();
    static final Map<Integer,List<Solid>> GRID=new HashMap<>();
    static int cell(double x){return (int)Math.floor((x+120)/12);}
    static int key(int x,int z){return x*1024+z;}
    static {
        for(String field:new String[]{"covers","blockers"})for(JsonNode c:BattleRules.DATA.path("map").path(field)){
            Solid s=new Solid(c);ALL.add(s);
            for(int x=cell(s.x-s.w-.4);x<=cell(s.x+s.w+.4);x++)for(int z=cell(s.z-s.d-.4);z<=cell(s.z+s.d+.4);z++)GRID.computeIfAbsent(key(x,z),k->new ArrayList<>()).add(s);
        }
    }
    static Set<Solid> candidates(double x,double z,double tx,double tz){Set<Solid> out=new HashSet<>();for(int cx=cell(Math.min(x,tx));cx<=cell(Math.max(x,tx));cx++)for(int cz=cell(Math.min(z,tz));cz<=cell(Math.max(z,tz));cz++)out.addAll(GRID.getOrDefault(key(cx,cz),List.of()));return out;}
    static boolean blocked(double x,double z){double floor=BattleTerrain.height(x,z);for(Solid s:GRID.getOrDefault(key(cell(x),cell(z)),List.of()))if(s.vertical(floor)&&s.contains(x,z,.4))return true;return false;}
    static boolean clearWalk(double x,double z,double tx,double tz){double floor=Math.max(BattleTerrain.height(x,z),Math.max(BattleTerrain.height(tx,tz),BattleTerrain.height((x+tx)/2,(z+tz)/2)));for(Solid s:candidates(x,z,tx,tz))if(s.vertical(floor)&&Double.isFinite(s.walkHit(x,z,tx,tz)))return false;return true;}
    static double firstHit(double[] a,double[] b){double first=Double.POSITIVE_INFINITY;for(Solid s:candidates(a[0],a[2],b[0],b[2]))first=Math.min(first,s.hit(a,b,0));return first;}
    static double clip(double[] a,double[] b,double[][] planes,double padding){
        double enter=0,exit=1;
        for(double[] p:planes){double start=p[0]*a[0]+p[1]*a[1]+p[2]*a[2]-p[3]-padding,delta=p[0]*(b[0]-a[0])+p[1]*(b[1]-a[1])+p[2]*(b[2]-a[2]);
            if(Math.abs(delta)<1e-10){if(start>0)return Double.POSITIVE_INFINITY;continue;}
            double t=-start/delta;if(delta<0)enter=Math.max(enter,t);else exit=Math.min(exit,t);if(enter>exit)return Double.POSITIVE_INFINITY;
        }return enter;
    }
}
