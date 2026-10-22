package com.ssafy.seoulisland.casino.poker;

import java.util.*;

/** Exact best-five evaluation. Card 0..51 = suit * 13 + (rank - 2). */
final class PokerHand {
    static final String[] NAMES = {"하이 카드", "원 페어", "투 페어", "트리플", "스트레이트", "플러시", "풀 하우스", "포카드", "스트레이트 플러시"};
    static long best(List<Integer> cards) {
        if (cards.size() < 5 || cards.size() > 7 || new HashSet<>(cards).size() != cards.size()
                || cards.stream().anyMatch(c -> c < 0 || c > 51)) throw new IllegalArgumentException("카드 구성이 올바르지 않아요");
        long best = 0;
        for (int a=0;a<cards.size()-4;a++) for(int b=a+1;b<cards.size()-3;b++)
            for(int c=b+1;c<cards.size()-2;c++) for(int d=c+1;d<cards.size()-1;d++)
                for(int e=d+1;e<cards.size();e++) best=Math.max(best,five(new int[]{cards.get(a),cards.get(b),cards.get(c),cards.get(d),cards.get(e)}));
        return best;
    }
    static String name(long score) { return NAMES[(int)(score / 759375)]; } // 15^5
    private static long five(int[] cards) {
        int[] counts=new int[15]; boolean flush=true; int suit=cards[0]/13;
        for(int c:cards){counts[c%13+2]++;flush &= c/13==suit;}
        int straight=0;
        for(int high=14;high>=5;high--){boolean yes=true;for(int n=0;n<5;n++)yes &= counts[high-n==1?14:high-n]>0;if(yes){straight=high;break;}}
        List<Integer> order=new ArrayList<>();for(int r=2;r<=14;r++)if(counts[r]>0)order.add(r);
        order.sort((a,b)->counts[a]!=counts[b]?Integer.compare(counts[b],counts[a]):Integer.compare(b,a));
        int first=order.getFirst(), second=order.size()>1?order.get(1):0;
        if(flush&&straight>0)return encode(8,straight);
        if(counts[first]==4)return encode(7,first,second);
        if(counts[first]==3&&counts[second]==2)return encode(6,first,second);
        if(flush)return encode(5,order.stream().mapToInt(Integer::intValue).toArray());
        if(straight>0)return encode(4,straight);
        if(counts[first]==3)return encode(3,order.stream().mapToInt(Integer::intValue).toArray());
        if(counts[first]==2&&counts[second]==2)return encode(2,Math.max(first,second),Math.min(first,second),order.get(2));
        if(counts[first]==2)return encode(1,order.stream().mapToInt(Integer::intValue).toArray());
        return encode(0,order.stream().mapToInt(Integer::intValue).toArray());
    }
    private static long encode(int category,int... ranks){long value=category;for(int i=0;i<5;i++)value=value*15+(i<ranks.length?ranks[i]:0);return value;}
}
