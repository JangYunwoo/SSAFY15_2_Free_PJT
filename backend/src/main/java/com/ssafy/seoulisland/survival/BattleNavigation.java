package com.ssafy.seoulisland.survival;

import java.util.*;

/** Small, bounded A* over the shared demo collision map. No client geometry or teleportation. */
final class BattleNavigation {
    static final int SIDE=145;
    @FunctionalInterface interface Risk { double at(double x,double z); }
    // Shared collision geometry is immutable. Cache only geometric edges, never a live zone's costs.
    static final byte[] EDGES=new byte[SIDE*SIDE*9];
    static boolean edge(int cx,int cz,int dx,int dz){
        int index=(cz*SIDE+cx)*9+(dx+1)*3+dz+1;
        if(EDGES[index]==0)EDGES[index]=(byte)(clear(coordinate(cx),coordinate(cz),coordinate(cx+dx),coordinate(cz+dz))?1:2);
        return EDGES[index]==1;
    }
    static double coordinate(int cell){return cell*1.5-108;}
    static boolean clear(double x,double z,double tx,double tz){
        if(!BattleRules.walkable(tx,tz))return false;
        return BattleObstacles.clearWalk(x,z,tx,tz);
    }
    static int nearest(double x,double z){
        int cx=(int)Math.round((x+108)/1.5),cz=(int)Math.round((z+108)/1.5),best=-1;double distance=Double.POSITIVE_INFINITY;
        for(int dx=-2;dx<=2;dx++)for(int dz=-2;dz<=2;dz++){
            int nx=cx+dx,nz=cz+dz;if(nx<0||nz<0||nx>=SIDE||nz>=SIDE)continue;
            double px=coordinate(nx),pz=coordinate(nz),d=Math.hypot(px-x,pz-z);
            if(d<distance&&clear(x,z,px,pz)){best=nz*SIDE+nx;distance=d;}
        }
        return best;
    }
    record Node(int id,double priority){}
    static ArrayDeque<double[]> path(double x,double z,double tx,double tz){
        return path(x,z,tx,tz,null);
    }
    static ArrayDeque<double[]> path(double x,double z,double tx,double tz,Risk risk){
        ArrayDeque<double[]> out=new ArrayDeque<>();
        if(clear(x,z,tx,tz)&&(risk==null||lowRisk(x,z,tx,tz,risk))){out.add(new double[]{tx,tz});return out;}
        int start=nearest(x,z),goal=nearest(tx,tz);if(start<0||goal<0)return out;
        double[] costs=new double[SIDE*SIDE];Arrays.fill(costs,Double.POSITIVE_INFINITY);costs[start]=0;
        int[] previous=new int[SIDE*SIDE];Arrays.fill(previous,-1);
        boolean[] visited=new boolean[SIDE*SIDE];PriorityQueue<Node> open=new PriorityQueue<>(Comparator.comparingDouble(Node::priority));open.add(new Node(start,0));
        while(!open.isEmpty()){
            int id=open.remove().id;if(visited[id])continue;visited[id]=true;if(id==goal)break;
            int cx=id%SIDE,cz=id/SIDE;
            for(int dx=-1;dx<=1;dx++)for(int dz=-1;dz<=1;dz++){
                if(dx==0&&dz==0)continue;int nx=cx+dx,nz=cz+dz;if(nx<0||nz<0||nx>=SIDE||nz>=SIDE)continue;
                int next=nz*SIDE+nx;double weight=risk==null?1:Math.max(1,risk.at(coordinate(nx),coordinate(nz)));
                double cost=costs[id]+Math.hypot(dx,dz)*weight;
                if(visited[next]||cost>=costs[next]||!edge(cx,cz,dx,dz))continue;
                costs[next]=cost;previous[next]=id;double heuristic=Math.hypot(nx-goal%SIDE,nz-goal/SIDE);open.add(new Node(next,cost+heuristic));
            }
        }
        if(!visited[goal])return out;
        out.addFirst(new double[]{tx,tz});
        for(int at=goal;at!=start;at=previous[at])out.addFirst(new double[]{coordinate(at%SIDE),coordinate(at/SIDE)});
        return out;
    }
    static boolean lowRisk(double x,double z,double tx,double tz,Risk risk){
        int steps=Math.max(1,(int)Math.ceil(Math.hypot(tx-x,tz-z)/1.5));
        for(int i=0;i<=steps;i++){double t=(double)i/steps;if(risk.at(x+(tx-x)*t,z+(tz-z)*t)>1.01)return false;}return true;
    }
}
