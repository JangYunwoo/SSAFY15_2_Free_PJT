package com.ssafy.seoulisland.casino.poker;

import java.util.*;

/** Exact best-five evaluation. Card 0..51 = suit * 13 + (rank - 2). */
final class PokerHand {
    static final String[] NAMES = {"하이 카드", "원 페어", "투 페어", "트리플", "스트레이트", "플러시", "풀 하우스", "포카드", "스트레이트 플러시"};
    record Description(String name,String detail,List<Integer> cards,boolean complete) {}
    private record Selection(long score,List<Integer> cards) {}
    static long best(List<Integer> cards) {
        return strongest(cards).score();
    }
    private static Selection strongest(List<Integer> cards) {
        if (cards.size() < 5 || cards.size() > 7 || new HashSet<>(cards).size() != cards.size()
                || cards.stream().anyMatch(c -> c < 0 || c > 51)) throw new IllegalArgumentException("카드 구성이 올바르지 않아요");
        long best = -1; List<Integer> selected=List.of();
        for (int a=0;a<cards.size()-4;a++) for(int b=a+1;b<cards.size()-3;b++)
            for(int c=b+1;c<cards.size()-2;c++) for(int d=c+1;d<cards.size()-1;d++)
                for(int e=d+1;e<cards.size();e++) {
                    int[] hand={cards.get(a),cards.get(b),cards.get(c),cards.get(d),cards.get(e)};
                    long score=five(hand);
                    if(score>best){best=score;selected=Arrays.stream(hand).boxed().toList();}
                }
        return new Selection(best,selected);
    }
    static String name(long score) { return NAMES[(int)(score / 759375)]; } // 15^5
    private static String rank(int value){return switch(value){case 14->"A";case 13->"K";case 12->"Q";case 11->"J";default->Integer.toString(value);};}
    /** Only the caller's hole cards and already exposed community cards are considered. */
    static Description describe(List<Integer> board,List<Integer> hole){
        if(hole.size()!=2)return null;
        if(board.isEmpty()){
            int a=hole.get(0)%13+2,b=hole.get(1)%13+2;
            return new Description(a==b?"원 페어":"시작 패",a==b?rank(a):rank(Math.max(a,b))+" / "+rank(Math.min(a,b))+(hole.get(0)/13==hole.get(1)/13?" · 같은 무늬":" · 다른 무늬"),List.copyOf(hole),false);
        }
        List<Integer> cards=new ArrayList<>(board);cards.addAll(hole);Selection best=strongest(cards);
        long score=best.score();int category=(int)(score/759375),first=(int)(score/50625%15),second=(int)(score/3375%15);
        String detail=switch(category){
            case 2->rank(first)+" / "+rank(second);
            case 6->rank(first)+" 트리플 + "+rank(second)+" 페어";
            case 4,5,8->rank(first)+" 하이";
            default->rank(first);
        };
        return new Description(name(score),detail,best.cards(),true);
    }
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
