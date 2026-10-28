package com.ssafy.seoulisland.survival;

import java.util.*;
import tools.jackson.databind.json.JsonMapper;

/** Immutable authored heightfield. Same triangles and metres as the browser surface. */
final class BattleTerrain {
    static final int GRID;
    static final double STEP,OX,OZ;
    static final double[] HEIGHTS;
    static final String VERSION;
    static {
        try(var in=BattleTerrain.class.getResourceAsStream("/battle-terrain.json")){
            if(in==null)throw new IllegalStateException("Missing shared terrain");
            var data=new JsonMapper().readTree(in);GRID=data.path("grid").asInt();STEP=data.path("step_m").asDouble();
            OX=data.path("origin_xz").get(0).asDouble();OZ=data.path("origin_xz").get(1).asDouble();VERSION=data.path("version").asString();
            HEIGHTS=new double[GRID*GRID];if(data.path("heights").size()!=HEIGHTS.length)throw new IllegalStateException("Incomplete terrain");
            for(int i=0;i<HEIGHTS.length;i++){HEIGHTS[i]=data.path("heights").get(i).asDouble();if(!Double.isFinite(HEIGHTS[i]))throw new IllegalStateException("Non-finite terrain");}
        }catch(Exception e){throw new ExceptionInInitializerError(e);}
    }
    static double height(double x,double z){
        double gx=Math.clamp((x-OX)/STEP,0,GRID-1.0000001),gz=Math.clamp((z-OZ)/STEP,0,GRID-1.0000001);
        int ix=(int)Math.floor(gx),iz=(int)Math.floor(gz),i=iz*GRID+ix;double u=gx-ix,v=gz-iz;
        return v>=u?HEIGHTS[i]+(HEIGHTS[i+GRID]-HEIGHTS[i])*v+(HEIGHTS[i+GRID+1]-HEIGHTS[i+GRID])*u:HEIGHTS[i]+(HEIGHTS[i+1]-HEIGHTS[i])*u+(HEIGHTS[i+GRID+1]-HEIGHTS[i+1])*v;
    }
    static double clearance(double[] a,double[] b,double t){return a[1]+(b[1]-a[1])*t-height(a[0]+(b[0]-a[0])*t,a[2]+(b[2]-a[2])*t);}
    static final int MAX_RETAINED_CUTS=4096;
    static final class RayWork { double[] cuts=new double[512]; }
    // Tick and HTTP workers can query different rooms concurrently; scratch never crosses threads.
    static final ThreadLocal<RayWork> RAY_WORK=ThreadLocal.withInitial(RayWork::new);
    static double groundHit(double[] a,double[] b){
        double dx=b[0]-a[0],dz=b[2]-a[2];RayWork work=RAY_WORK.get();double[] ts=work.cuts;int count=2;ts[0]=0;ts[1]=1;
        for(int axis=0;axis<=2;axis+=2){double start=a[axis],delta=b[axis]-start,origin=axis==0?OX:OZ;if(Math.abs(delta)<1e-10)continue;
            double lo=Math.min(start,start+delta),hi=Math.max(start,start+delta);
            for(int k=(int)Math.floor((lo-origin)/STEP)+1;k<=(hi-origin)/STEP;k++){double t=(origin+k*STEP-start)/delta;if(t>0&&t<1){
                if(count==ts.length){ts=Arrays.copyOf(ts,Math.multiplyExact(ts.length,2));if(ts.length<=MAX_RETAINED_CUTS)work.cuts=ts;}
                ts[count++]=t;
            }}}
        Arrays.sort(ts,0,count);
        // Adjacent intervals share their endpoint; evaluate its height only once.
        double c0=clearance(a,b,0);
        for(int i=1;i<count;i++){
            double lo=ts[i-1],hi=ts[i],mid=(lo+hi)/2,x=a[0]+dx*mid,z=a[2]+dz*mid;
            if(c0<=0)return lo;
            double cx=OX+Math.floor((x-OX)/STEP)*STEP,cz=OZ+Math.floor((z-OZ)/STEP)*STEP;
            double diagonal=Math.abs(dz-dx)>1e-10?(a[0]-cx-a[2]+cz)/(dz-dx):Double.POSITIVE_INFINITY;
            if(diagonal>lo&&diagonal<hi){double c1=clearance(a,b,diagonal);if(c1<=0)return lo+(diagonal-lo)*c0/(c0-c1);lo=diagonal;c0=c1;}
            double c1=clearance(a,b,hi);if(c1<=0)return lo+(hi-lo)*c0/(c0-c1);c0=c1;
        }
        return Double.POSITIVE_INFINITY;
    }
}
