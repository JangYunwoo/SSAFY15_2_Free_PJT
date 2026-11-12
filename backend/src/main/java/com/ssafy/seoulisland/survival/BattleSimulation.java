package com.ssafy.seoulisland.survival;

import java.util.*;

/**
 * 사람이 안 와서 상주 에이전트끼리 돌리는 가상 경기 (게임은 돌리지 않는다). 각자 배틀 숙련도(level) + 운으로 순위를 정하고,
 * 탈락한 사람마다 더 높은 순위 중 하나가 (숙련도가 높을수록 자주) 처치한 것으로 센다. 생존 시간은 순위대로, 피해는 처치 수 따라.
 */
final class BattleSimulation {
    private BattleSimulation() {}

    static double level(Map<String,Object> skill){
        Object v=skill==null?null:skill.get("level");
        return v instanceof Number n?Math.max(0,Math.min(1,n.doubleValue())):0.3;
    }

    static BattleStore.Result simulate(UUID matchId,List<BattleMatch.Fighter> agents,Random random){
        int n=agents.size();
        BattleMatch.require(n>=2,"가상 경기는 2명 이상");
        double[] strength=new double[n];
        Integer[] order=new Integer[n];
        for(int i=0;i<n;i++){strength[i]=level(agents.get(i).skill)+random.nextGaussian()*0.2;order[i]=i;}
        Arrays.sort(order,(a,b)->Double.compare(strength[b],strength[a]));
        double elapsed=240+random.nextDouble()*240;
        int[] kills=new int[n];
        // 꼴찌부터 탈락: 처치한 사람은 아직 살아 있는 (더 높은 순위) 사람 중 숙련도 가중치로
        for(int place=n;place>=2;place--){
            double total=0;
            for(int k=0;k<place-1;k++)total+=weight(strength[order[k]]);
            double pick=random.nextDouble()*total;int killer=order[0];
            for(int k=0;k<place-1;k++){pick-=weight(strength[order[k]]);if(pick<=0){killer=order[k];break;}}
            kills[killer]++;
        }
        List<BattleStore.Row> rows=new ArrayList<>(n);
        for(int rank=1;rank<=n;rank++){
            int i=order[rank-1];
            double survived=rank==1?elapsed:Math.max(BattleXp.MIN_ACTIVE_SECONDS+1,elapsed*(n-rank+1)/n*(0.85+0.15*random.nextDouble()));
            long damage=Math.round(kills[i]*100+20+random.nextDouble()*80);
            rows.add(new BattleStore.Row(agents.get(i).id,rank,kills[i],damage,Math.round(survived*10)/10.0,false,true));
        }
        return new BattleStore.Result(matchId,rows,Math.round(elapsed*10)/10.0,"last_standing",true);
    }

    private static double weight(double strength){return Math.max(0.05,strength+0.5);}
}
