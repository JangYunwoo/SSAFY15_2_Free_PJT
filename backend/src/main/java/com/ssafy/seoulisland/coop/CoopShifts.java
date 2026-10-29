package com.ssafy.seoulisland.coop;

import java.util.List;
import java.util.Map;
import com.ssafy.seoulisland.mvp.ApiProblem;

/** 시간과 완료 작업으로 계산하는 아르바이트 급여. 클라이언트가 금액을 보내지 않는다. */
final class CoopShifts {
    record Pay(int base,int termBonus,int performance) { int total(){return base+termBonus+performance;} }
    static int validate(int minutes){
        if(minutes!=1&&minutes!=3&&minutes!=5)throw new ApiProblem(400,"INVALID_SHIFT","근무 시간은 1분, 3분, 5분 중에서 선택해 주세요.");
        return minutes;
    }
    static int bonusPercent(int minutes){return minutes==5?20:minutes==3?10:0;}
    static List<String> stages(int minutes){
        validate(minutes);
        return minutes==1?List.of("기초 시공","철골 조립","유리 외벽","지붕·최종 마감"):
            minutes==3?List.of("기초 시공","지하 설비","하부 골조","상부 골조","유리 외벽","지붕·최종 마감"):
            List.of("터파기·기초","지하 설비","하부 골조","상부 골조","외벽 프레임","유리 외벽","내부 설비","지붕·최종 마감");
    }
    static int workGoal(int minutes,int players,int slots){
        validate(minutes);
        return 6*minutes*Math.max(1,Math.min(players,Math.min(2,slots)));
    }
    static List<Map<String,Object>> plans(){return List.of(plan(1),plan(3),plan(5));}
    private static Map<String,Object> plan(int minutes){return Map.of("minutes",minutes,"pay",minutes*100*(100+bonusPercent(minutes))/100,"performanceMax",minutes*10,"stages",stages(minutes).size());}
    static Pay pay(int minutes,long elapsed,int completedUnits,int perfect,boolean full){
        validate(minutes);
        long worked=Math.max(0,Math.min(minutes*60_000L,elapsed));
        // 납품 1개=1, 조립=2. 해당 작업이 실제 완료됐을 때만 기여를 급여로 인정한다.
        int base=(int)Math.min(worked*100/60_000,Math.max(0L,completedUnits)*25);
        boolean complete=full&&worked==minutes*60_000L;
        int term=complete?base*bonusPercent(minutes)/100:0;
        int extra=complete?Math.min(base/10,Math.max(0,perfect)*2):0;
        return new Pay(base,term,extra);
    }
}
