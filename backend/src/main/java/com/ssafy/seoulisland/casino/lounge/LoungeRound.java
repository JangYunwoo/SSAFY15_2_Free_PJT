package com.ssafy.seoulisland.casino.lounge;

import java.time.Instant;
import java.util.*;
import java.util.random.RandomGenerator;
import com.ssafy.seoulisland.casino.BlackjackRules;

public final class LoungeRound {
    public UUID id;
    public String game,state="PLAYING",stage="PLAYER_ACTION",startedAt,settledAt;
    public int version=1,cursor;
    public List<LoungeRules.Bet> bets=new ArrayList<>();
    public List<Integer> deck=new ArrayList<>(),playerCards=new ArrayList<>(),dealerCards=new ArrayList<>(),bankerCards=new ArrayList<>(),dice=new ArrayList<>();
    public Integer number;
    public long wagerTotal,payoutTotal,net,balanceAfter,grossPayout,dealerFee;
    public boolean doubled;
    public List<Map<String,Object>> settlement=new ArrayList<>();
    public LoungeRound() {}
    public static LoungeRound start(String game,List<LoungeRules.Bet> bets,RandomGenerator random) {
        LoungeRound r=new LoungeRound();r.id=UUID.randomUUID();r.game=game;r.bets=new ArrayList<>(bets);r.startedAt=Instant.now().toString();r.wagerTotal=bets.stream().mapToLong(LoungeRules.Bet::amount).sum();
        if(game.equals("sicbo")){for(int i=0;i<3;i++)r.dice.add(random.nextInt(6)+1);r.finish();}
        else if(game.equals("roulette")){r.number=random.nextInt(37);r.finish();}
        else {
            for(int i=0;i<(game.equals("baccarat")?8:6)*52;i++)r.deck.add(i%52);
            for(int i=r.deck.size()-1;i>0;i--)Collections.swap(r.deck,i,random.nextInt(i+1));
            r.deal();
        }
        return r;
    }
    public void deal() {
        playerCards.add(draw());(game.equals("baccarat")?bankerCards:dealerCards).add(draw());
        playerCards.add(draw());(game.equals("baccarat")?bankerCards:dealerCards).add(draw());
        if(game.equals("baccarat")) {
            int p=LoungeRules.baccaratScore(playerCards),b=LoungeRules.baccaratScore(bankerCards);
            if(p<8&&b<8){Integer third=null;if(p<=5){int c=draw();playerCards.add(c);third=LoungeRules.baccaratValue(c);}if(LoungeRules.bankerDraw(b,third))bankerCards.add(draw());}
            finish();
        } else if(BlackjackRules.natural(playerCards)||BlackjackRules.natural(dealerCards))finish();
    }
    private int draw(){return deck.get(cursor++);}
    public void act(String action) {
        if(!state.equals("PLAYING")||!game.equals("blackjack"))throw new IllegalArgumentException("종료된 경기에는 행동할 수 없어요.");
        if(action.equals("HIT")){playerCards.add(draw());if(BlackjackRules.value(playerCards)>=21)stand();}
        else if(action.equals("STAND"))stand();
        else if(action.equals("DOUBLE")&&playerCards.size()==2&&!doubled){doubled=true;wagerTotal*=2;bets=List.of(new LoungeRules.Bet("hand",wagerTotal));playerCards.add(draw());stand();}
        else throw new IllegalArgumentException("지금 선택할 수 없는 행동이에요.");
        version++;
    }
    private void stand(){if(BlackjackRules.value(playerCards)<=21)while(BlackjackRules.dealerHits(dealerCards))dealerCards.add(draw());finish();}
    private void finish() {
        state="SETTLED";stage="COMPLETE";settledAt=Instant.now().toString();settlement.clear();payoutTotal=0;
        for(var b:bets){long payout=switch(game){case "sicbo"->LoungeRules.sicbo(b.target(),b.amount(),dice);case "roulette"->LoungeRules.roulette(b.target(),b.amount(),number);case "baccarat"->LoungeRules.baccarat(b.target(),b.amount(),LoungeRules.baccaratScore(playerCards),LoungeRules.baccaratScore(bankerCards));case "blackjack"->LoungeRules.blackjack(playerCards,dealerCards,b.amount());default->throw new IllegalArgumentException("game");};payoutTotal+=payout;settlement.add(Map.of("target",b.target(),"wager",b.amount(),"payout",payout,"net",payout-b.amount()));}
        grossPayout=payoutTotal;
        dealerFee=com.ssafy.seoulisland.casino.CasinoDealerFee.amount(wagerTotal,grossPayout);
        payoutTotal=grossPayout-dealerFee;
        net=payoutTotal-wagerTotal;
    }
    public Map<String,Object> view(long available) {
        boolean done=state.equals("SETTLED");Map<String,Object> visible=new LinkedHashMap<>();
        if(game.equals("sicbo"))visible.put("dice",dice);
        if(game.equals("roulette"))visible.put("number",number);
        if(game.equals("baccarat")){visible.put("playerCards",playerCards);visible.put("bankerCards",bankerCards);visible.put("playerScore",LoungeRules.baccaratScore(playerCards));visible.put("bankerScore",LoungeRules.baccaratScore(bankerCards));}
        if(game.equals("blackjack")){visible.put("playerCards",playerCards);visible.put("dealerCards",done?dealerCards:List.of(dealerCards.getFirst()));visible.put("dealerHiddenCount",done?0:1);visible.put("playerScore",BlackjackRules.value(playerCards));visible.put("dealerVisibleScore",BlackjackRules.value(done?dealerCards:List.of(dealerCards.getFirst())));visible.put("natural",BlackjackRules.natural(playerCards));}
        List<String> actions=new ArrayList<>();if(!done){actions.add("HIT");actions.add("STAND");if(playerCards.size()==2&&!doubled&&available>=wagerTotal)actions.add("DOUBLE");}
        Map<String,Object> v=new LinkedHashMap<>();v.put("id",id);v.put("game",game);v.put("version",version);v.put("state",state);v.put("stage",stage);v.put("bets",bets);v.put("wagerTotal",wagerTotal);v.put("payoutTotal",payoutTotal);v.put("grossPayout",grossPayout);v.put("dealerFee",dealerFee);v.put("net",net);v.put("balanceAfter",balanceAfter);v.put("visible",visible);v.put("settlement",settlement);v.put("allowedActions",actions);v.put("startedAt",startedAt);v.put("settledAt",settledAt);return v;
    }
}
