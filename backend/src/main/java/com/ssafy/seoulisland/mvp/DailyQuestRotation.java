package com.ssafy.seoulisland.mvp;

import java.time.Instant;
import java.time.ZoneId;
import java.util.*;

/** 날짜와 공개된 후보 코드만 사용한다. 조회·재접속·서버 재시작이 구성을 바꾸지 않는다. */
public final class DailyQuestRotation {
    private DailyQuestRotation() {}

    public static Set<String> select(List<String> codes, Instant now) {
        List<String> pool=codes.stream().distinct().sorted().toList();
        if(pool.size()<=3) return new LinkedHashSet<>(pool);
        long day=QuestService.periodStart(now).atZone(ZoneId.of("Asia/Seoul")).toLocalDate().toEpochDay();
        String anchor=pool.get(Math.floorMod(day,pool.size()));
        String previousAnchor=pool.get(Math.floorMod(day-1,pool.size()));
        List<String> rest=new ArrayList<>(pool);
        rest.remove(anchor); rest.remove(previousAnchor);
        Collections.shuffle(rest,new Random(day ^ 0x53454f554cL));
        Set<String> selected=new LinkedHashSet<>(); selected.add(anchor);
        selected.addAll(rest.subList(0,2));
        return selected;
    }
}
