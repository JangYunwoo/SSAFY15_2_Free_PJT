package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.JsonNode;

/** Compiled shared solids. Broad phase grid avoids scanning every building wall for each bot step. */
final class BattleObstacles {
    static final class Solid {
        final int id;
        final double x,z,y,w,h,d,minX,minY,minZ,maxX,maxY,maxZ;
        final double[][] planes,foot,walkPlanes;
        Solid(JsonNode c){this(c,-1);}
        private Solid(JsonNode c,int id){
            this.id=id;x=c.path("x").asDouble();z=c.path("z").asDouble();w=c.path("width").asDouble()/2;d=c.path("depth").asDouble()/2;h=c.path("height").asDouble();y=c.has("baseY")?c.path("baseY").asDouble():BattleTerrain.height(x,z);planes=rows(c.path("planes"));foot=rows(c.path("footprintPlanes"));
            minX=x-w;minY=y;minZ=z-d;maxX=x+w;maxY=y+h;maxZ=z+d;
            walkPlanes=new double[foot.length][];for(int i=0;i<foot.length;i++)walkPlanes[i]=new double[]{foot[i][0],0,foot[i][1],foot[i][2]};
        }
        boolean vertical(double floor){return y<floor+1.7&&y+h>floor+.05;}
        boolean contains(double px,double pz,double padding){if(Math.abs(px-x)>w+padding||Math.abs(pz-z)>d+padding)return false;if(foot.length==0)return true;for(var p:foot)if(p[0]*px+p[1]*pz>p[2]+padding)return false;return true;}
        double hit(double[] a,double[] b,double padding){
            double broad=hitBounds(a,b,minX-padding,minY-padding,minZ-padding,maxX+padding,maxY+padding,maxZ+padding);
            return Double.isFinite(broad)&&planes.length>0?clip(a,b,planes,padding):broad;
        }
        double walkHit(double x,double z,double tx,double tz){
            if(foot.length==0)return hitBounds(new double[]{x,.5,z},new double[]{tx,.5,tz},minX-.4,0,minZ-.4,maxX+.4,1,maxZ+.4);
            return clip(new double[]{x,0,z},new double[]{tx,0,tz},walkPlanes,.4);
        }
    }
    static double[][] rows(JsonNode node){double[][] out=new double[node.size()][];for(int i=0;i<out.length;i++){out[i]=new double[node.get(i).size()];for(int j=0;j<out[i].length;j++)out[i][j]=node.get(i).get(j).asDouble();}return out;}
    static final List<Solid> ALL=new ArrayList<>();
    static final Map<Integer,List<Solid>> GRID=new HashMap<>();
    private record RayGrid(int minX,int minZ,int width,int height,int[][] cells,Solid[] solids) {}
    private static final RayGrid RAY_GRID;
    static final class RayWork {
        final int[] seenEpoch;
        int epoch;
        RayWork(int count){seenEpoch=new int[count];}
        int nextEpoch(){if(epoch==Integer.MAX_VALUE){Arrays.fill(seenEpoch,0);epoch=0;}return ++epoch;}
    }
    static final ThreadLocal<RayWork> RAY_WORK;
    static int cell(double x){return (int)Math.floor((x+120)/12);}
    static int key(int x,int z){return x*1024+z;}
    static {
        for(String field:new String[]{"covers","blockers"})for(JsonNode c:BattleRules.DATA.path("map").path(field)){
            Solid s=new Solid(c,ALL.size());ALL.add(s);
            for(int x=cell(s.x-s.w-.4);x<=cell(s.x+s.w+.4);x++)for(int z=cell(s.z-s.d-.4);z<=cell(s.z+s.d+.4);z++)GRID.computeIfAbsent(key(x,z),k->new ArrayList<>()).add(s);
        }
        int minX=Integer.MAX_VALUE,minZ=Integer.MAX_VALUE,maxX=Integer.MIN_VALUE,maxZ=Integer.MIN_VALUE;
        for(Solid s:ALL){minX=Math.min(minX,cell(s.minX-.4));minZ=Math.min(minZ,cell(s.minZ-.4));maxX=Math.max(maxX,cell(s.maxX+.4));maxZ=Math.max(maxZ,cell(s.maxZ+.4));}
        if(ALL.isEmpty())RAY_GRID=new RayGrid(0,0,0,0,new int[0][],new Solid[0]);
        else{
            int width=maxX-minX+1,height=maxZ-minZ+1;int[][] cells=new int[width*height][];int[] empty=new int[0];
            for(int x=0;x<width;x++)for(int z=0;z<height;z++){
                List<Solid> solids=GRID.get(key(x+minX,z+minZ));
                cells[x*height+z]=solids==null?empty:solids.stream().mapToInt(s->s.id).toArray();
            }
            RAY_GRID=new RayGrid(minX,minZ,width,height,cells,ALL.toArray(Solid[]::new));
        }
        RAY_WORK=ThreadLocal.withInitial(()->new RayWork(RAY_GRID.solids.length));
    }
    static Set<Solid> candidates(double x,double z,double tx,double tz){Set<Solid> out=new HashSet<>();for(int cx=cell(Math.min(x,tx));cx<=cell(Math.max(x,tx));cx++)for(int cz=cell(Math.min(z,tz));cz<=cell(Math.max(z,tz));cz++)out.addAll(GRID.getOrDefault(key(cx,cz),List.of()));return out;}
    static boolean blocked(double x,double z){double floor=BattleTerrain.height(x,z);for(Solid s:GRID.getOrDefault(key(cell(x),cell(z)),List.of()))if(s.vertical(floor)&&s.contains(x,z,.4))return true;return false;}
    static boolean clearWalk(double x,double z,double tx,double tz){double floor=Math.max(BattleTerrain.height(x,z),Math.max(BattleTerrain.height(tx,tz),BattleTerrain.height((x+tx)/2,(z+tz)/2)));for(Solid s:candidates(x,z,tx,tz))if(s.vertical(floor)&&Double.isFinite(s.walkHit(x,z,tx,tz)))return false;return true;}
    static double firstHit(double[] a,double[] b){return rayHit(a,b,Double.NEGATIVE_INFINITY);}
    static boolean clearSight(double[] a,double[] b,double limit){return rayHit(a,b,limit)>limit;}
    private static double rayHit(double[] a,double[] b,double stopAt){
        RayGrid grid=RAY_GRID;
        int minX=Math.max(grid.minX,cell(Math.min(a[0],b[0]))),maxX=Math.min(grid.minX+grid.width-1,cell(Math.max(a[0],b[0])));
        int minZ=Math.max(grid.minZ,cell(Math.min(a[2],b[2]))),maxZ=Math.min(grid.minZ+grid.height-1,cell(Math.max(a[2],b[2])));
        RayWork work=RAY_WORK.get();int epoch=work.nextEpoch();double first=Double.POSITIVE_INFINITY;
        for(int x=minX;x<=maxX;x++)for(int z=minZ;z<=maxZ;z++)for(int id:grid.cells[(x-grid.minX)*grid.height+z-grid.minZ]){
            if(work.seenEpoch[id]==epoch)continue;work.seenEpoch[id]=epoch;
            first=Math.min(first,grid.solids[id].hit(a,b,0));if(first<=stopAt)return first;
        }
        return first;
    }
    private static double hitBounds(double[] a,double[] b,double minX,double minY,double minZ,double maxX,double maxY,double maxZ){
        double enter=0,exit=1;
        for(int i=0;i<3;i++){
            double lo=i==0?minX:i==1?minY:minZ,hi=i==0?maxX:i==1?maxY:maxZ,d=b[i]-a[i];
            if(Math.abs(d)<1e-9){if(a[i]<lo||a[i]>hi)return Double.POSITIVE_INFINITY;continue;}
            double t1=(lo-a[i])/d,t2=(hi-a[i])/d;
            enter=Math.max(enter,Math.min(t1,t2));exit=Math.min(exit,Math.max(t1,t2));if(enter>exit)return Double.POSITIVE_INFINITY;
        }
        return enter;
    }
    static double clip(double[] a,double[] b,double[][] planes,double padding){
        double enter=0,exit=1;
        for(double[] p:planes){double start=p[0]*a[0]+p[1]*a[1]+p[2]*a[2]-p[3]-padding,delta=p[0]*(b[0]-a[0])+p[1]*(b[1]-a[1])+p[2]*(b[2]-a[2]);
            if(Math.abs(delta)<1e-10){if(start>0)return Double.POSITIVE_INFINITY;continue;}
            double t=-start/delta;if(delta<0)enter=Math.max(enter,t);else exit=Math.min(exit,t);if(enter>exit)return Double.POSITIVE_INFINITY;
        }return enter;
    }
}
