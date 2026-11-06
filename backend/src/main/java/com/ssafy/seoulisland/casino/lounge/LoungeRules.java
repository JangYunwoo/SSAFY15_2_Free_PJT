package com.ssafy.seoulisland.casino.lounge;

import java.util.*;
import com.ssafy.seoulisland.casino.BlackjackRules;

public final class LoungeRules {
    private LoungeRules() {}
    public record Bet(String target, long amount) {}
    public static final List<Integer> WHEEL = List.of(0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26);
    public static final Set<Integer> RED = Set.of(1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36);
    /** 베팅 단위: 블랙잭은 1칩부터, 나머지 라운지 게임은 10칩 단위. */
    public static long betUnit(String game) { return "blackjack".equals(game) ? 1 : 10; }
    public static List<Bet> validate(String game, List<Bet> bets) {
        long unit=betUnit(game);
        if (bets == null || bets.isEmpty() || bets.size()>100) throw new IllegalArgumentException("베팅 영역을 선택해 주세요.");
        Map<String,Long> merged=new LinkedHashMap<>();
        for (Bet b:bets) {
            if(b==null || b.amount()<unit || b.amount()%unit!=0 || !validTarget(game,b.target())) throw new IllegalArgumentException("베팅은 허용된 영역에 "+unit+"칩 단위로 추가해 주세요.");
            try { merged.merge(b.target(),b.amount(),Math::addExact); }
            catch(ArithmeticException e){throw new IllegalArgumentException("배당을 계산할 수 있는 정수 범위로 베팅해 주세요.");}
        }
        long total;
        try { total=merged.values().stream().reduce(0L,Math::addExact); }
        catch(ArithmeticException e){throw new IllegalArgumentException("배당을 계산할 수 있는 정수 범위로 베팅해 주세요.");}
        if(total>Long.MAX_VALUE/36)throw new IllegalArgumentException("배당을 계산할 수 있는 정수 범위로 베팅해 주세요.");
        return merged.entrySet().stream().map(e->new Bet(e.getKey(),e.getValue())).toList();
    }
    public static boolean validTarget(String game,String t) {
        if(game==null || t==null) return false;
        return switch(game) {
            case "sicbo" -> Set.of("small","big","odd","even","triple").contains(t) || numbered(t,1,6);
            case "roulette" -> Set.of("red","black","odd","even","low","high","dozen:1","dozen:2","dozen:3").contains(t) || numbered(t,0,36);
            case "baccarat" -> Set.of("player","banker","tie").contains(t);
            case "blackjack" -> t.equals("hand");
            default -> false;
        };
    }
    private static boolean numbered(String t,int min,int max) {
        for(int i=min;i<=max;i++) if(t.equals("number:"+i))return true;
        return false;
    }
    public static long sicbo(String target,long stake,List<Integer> dice) {
        if(dice.size()!=3 || dice.stream().anyMatch(d->d<1||d>6))throw new IllegalArgumentException("dice");
        int sum=dice.stream().mapToInt(Integer::intValue).sum();boolean triple=new HashSet<>(dice).size()==1;
        if(target.startsWith("number:")) {long count=dice.stream().filter(d->target.equals("number:"+d)).count();return count==0?0:stake*(count+1);}
        boolean win=switch(target){case "triple"->triple;case "small"->!triple&&sum>=4&&sum<=10;case "big"->!triple&&sum>=11&&sum<=17;case "odd"->!triple&&sum%2==1;case "even"->!triple&&sum%2==0;default->false;};
        return win?stake*(target.equals("triple")?31:2):0;
    }
    public static long roulette(String target,long stake,int n) {
        if(n<0||n>36)throw new IllegalArgumentException("number");
        if(target.startsWith("number:"))return target.equals("number:"+n)?stake*36:0;
        if(n==0)return 0;
        if(target.startsWith("dozen:"))return target.equals("dozen:"+((n-1)/12+1))?stake*3:0;
        boolean win=switch(target){case "red"->RED.contains(n);case "black"->!RED.contains(n);case "odd"->n%2==1;case "even"->n%2==0;case "low"->n<=18;case "high"->n>=19;default->false;};
        return win?stake*2:0;
    }
    public static int baccaratValue(int card) {int r=card%13;return r==12?1:Math.min(r+2,10)%10;}
    public static int baccaratScore(List<Integer> cards){return cards.stream().mapToInt(LoungeRules::baccaratValue).sum()%10;}
    public static boolean bankerDraw(int score,Integer third) {
        if(third==null)return score<=5;
        return switch(score){case 0,1,2->true;case 3->third!=8;case 4->third>=2&&third<=7;case 5->third>=4&&third<=7;case 6->third==6||third==7;default->false;};
    }
    public static long baccarat(String target,long stake,int player,int banker) {
        if(player==banker)return target.equals("tie")?stake*9:stake;
        if(player>banker)return target.equals("player")?stake*2:0;
        return target.equals("banker")?stake+(stake/100)*95+(stake%100)*95/100:0;
    }
    public static long blackjack(List<Integer> p,List<Integer>d,long stake){return BlackjackRules.payout(p,d,stake);}
}
