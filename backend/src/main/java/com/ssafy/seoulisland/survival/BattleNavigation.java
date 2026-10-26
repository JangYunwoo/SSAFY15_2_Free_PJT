package com.ssafy.seoulisland.survival;

import java.util.*;

/** Small, bounded A* over the shared demo collision map. No client geometry or teleportation. */
final class BattleNavigation {
    static final int SIDE=73;
    static double coordinate(int cell){return cell*3-108;}
    static boolean clear(double x,double z,double tx,double tz){
        if(!BattleRules.walkable(tx,tz))return false;
        for(var c:BattleRules.DATA.path("map").path("covers")){
            double cx=c.path("x").asDouble(),cz=c.path("z").asDouble(),w=c.path("width").asDouble()/2+.4,d=c.path("depth").asDouble()/2+.4;
            if(Double.isFinite(BattleRules.hit(new double[]{x,.5,z},new double[]{tx,.5,tz},new double[]{cx-w,0,cz-d},new double[]{cx+w,c.path("height").asDouble(),cz+d})))return false;
        }
        return true;
    }
    static int nearest(double x,double z){
        int cx=(int)Math.round((x+108)/3),cz=(int)Math.round((z+108)/3),best=-1;double distance=Double.POSITIVE_INFINITY;
        for(int dx=-2;dx<=2;dx++)for(int dz=-2;dz<=2;dz++){
            int nx=cx+dx,nz=cz+dz;if(nx<0||nz<0||nx>=SIDE||nz>=SIDE)continue;
            double px=coordinate(nx),pz=coordinate(nz),d=Math.hypot(px-x,pz-z);
            if(d<distance&&clear(x,z,px,pz)){best=nz*SIDE+nx;distance=d;}
        }
        return best;
    }
    record Node(int id,double priority){}
    static ArrayDeque<double[]> path(double x,double z,double tx,double tz){
        ArrayDeque<double[]> out=new ArrayDeque<>();
        if(clear(x,z,tx,tz)){out.add(new double[]{tx,tz});return out;}
        int start=nearest(x,z),goal=nearest(tx,tz);if(start<0||goal<0)return out;
        double[] costs=new double[SIDE*SIDE];Arrays.fill(costs,Double.POSITIVE_INFINITY);costs[start]=0;
        int[] previous=new int[SIDE*SIDE];Arrays.fill(previous,-1);
        boolean[] visited=new boolean[SIDE*SIDE];PriorityQueue<Node> open=new PriorityQueue<>(Comparator.comparingDouble(Node::priority));open.add(new Node(start,0));
        while(!open.isEmpty()){
            int id=open.remove().id;if(visited[id])continue;visited[id]=true;if(id==goal)break;
            int cx=id%SIDE,cz=id/SIDE;
            for(int dx=-1;dx<=1;dx++)for(int dz=-1;dz<=1;dz++){
                if(dx==0&&dz==0)continue;int nx=cx+dx,nz=cz+dz;if(nx<0||nz<0||nx>=SIDE||nz>=SIDE)continue;
                int next=nz*SIDE+nx;double cost=costs[id]+Math.hypot(dx,dz);
                if(visited[next]||cost>=costs[next]||!clear(coordinate(cx),coordinate(cz),coordinate(nx),coordinate(nz)))continue;
                costs[next]=cost;previous[next]=id;double heuristic=Math.hypot(nx-goal%SIDE,nz-goal/SIDE);open.add(new Node(next,cost+heuristic));
            }
        }
        if(!visited[goal])return out;
        out.addFirst(new double[]{tx,tz});
        for(int at=goal;at!=start;at=previous[at])out.addFirst(new double[]{coordinate(at%SIDE),coordinate(at/SIDE)});
        return out;
    }
}
