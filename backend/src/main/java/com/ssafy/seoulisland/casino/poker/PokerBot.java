package com.ssafy.seoulisland.casino.poker;

import java.util.*;

/** Receives only its own cards, public cards and public betting information. */
final class PokerBot {
    record Decision(String kind,Integer amount) {}
    static Decision choose(List<Integer> hole,List<Integer> board,int chips,int bet,int currentBet,int minRaise,boolean canRaise,int pot,Random random){
        double strength;
        if(board.isEmpty()){
            int a=hole.get(0)%13+2,b=hole.get(1)%13+2;
            strength=a==b?.55+Math.max(a,b)/40.0:(a+b)/45.0+(hole.get(0)/13==hole.get(1)/13?.1:0);
        }else{
            List<Integer> cards=new ArrayList<>(board);cards.addAll(hole);
            int category=(int)(PokerHand.best(cards)/759375);
            strength=Math.min(.96,.25+category*.14);
        }
        int call=Math.max(0,currentBet-bet);
        double roll=random.nextDouble();
        if(call>0&&strength<.65&&call>Math.max(PokerTable.BIG,pot*strength)&&roll>.15+strength)
            return new Decision("fold",null);
        if(canRaise&&bet+chips>currentBet&&(strength>.65&&roll<.38||roll<.05)){
            int target=Math.min(bet+chips,currentBet+Math.max(minRaise,Math.min(pot/3,6)));
            return new Decision("raise",target);
        }
        return new Decision(call>0?"call":"check",null);
    }
}
