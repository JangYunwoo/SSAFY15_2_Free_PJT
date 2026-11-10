package com.ssafy.seoulisland.casino.lounge;

import java.security.SecureRandom;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.*;
import tools.jackson.databind.json.JsonMapper;

@Service
public class LoungeService {
    private final JdbcClient db;private final BusinessOperations operations;private final JsonMapper json;
    private final SecureRandom random=new SecureRandom();
    public LoungeService(JdbcClient db,BusinessOperations operations,JsonMapper json){this.db=db;this.operations=operations;this.json=json;}
    public record StartRequest(String game,List<LoungeRules.Bet> bets){}
    public record ActionRequest(String action,int expectedVersion){}
    private UUID lock(PlayerPrincipal me){return db.sql("SELECT id FROM players WHERE id=? AND account_id=? FOR UPDATE").params(me.playerId(),me.accountId()).query(UUID.class).optional().orElseThrow(()->new ApiProblem(401,"AUTH_REQUIRED","로그인이 필요해요."));}
    private long balance(UUID p){return db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=?").param(p).query(Long.class).optional().orElseThrow(()->new ApiProblem(409,"LOUNGE_NOT_ENTERED","먼저 카지노 로비에 입장해 주세요."));}
    private void money(UUID p,UUID round,UUID op,String reason,long delta,LocalDate date){long held=db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=? FOR UPDATE").param(p).query(Long.class).single();long after=Math.addExact(held,delta);if(after<0)throw new ApiProblem(422,"INSUFFICIENT_CHIPS","카지노 칩이 부족해요.");db.sql("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?").params(after,p).update();db.sql("INSERT INTO casino_lounge_ledger(id,player_id,round_id,operation_id,reason,amount,balance_after,grant_date) VALUES(?,?,?,?,?,?,?,?)").params(UUID.randomUUID(),p,round,op,reason,delta,after,date).update();}
    @Transactional public BusinessOperations.Result enter(PlayerPrincipal me,String key){UUID p=lock(me);return operations.execute(p,"LOUNGE_ENTER",key,"enter:v1",200,op->{db.sql("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,0,CURRENT_DATE) ON CONFLICT(player_id) DO NOTHING").param(p).update();return snapshot(p);});}
    @Transactional public Map<String,Object> state(PlayerPrincipal me){UUID p=lock(me);return snapshot(p);}
    @Transactional public BusinessOperations.Result start(PlayerPrincipal me,StartRequest req,String key){UUID p=lock(me);if(req==null)throw invalid("베팅을 선택해 주세요.");List<LoungeRules.Bet>bets;try{bets=LoungeRules.validate(req.game(),req.bets());}catch(IllegalArgumentException e){throw invalid(e.getMessage());}return operations.execute(p,"LOUNGE_START",key,json.writeValueAsString(req),201,op->{if(active(p)!=null)throw new ApiProblem(409,"ROUND_ACTIVE","진행 중인 블랙잭을 먼저 마쳐 주세요.");long wager=bets.stream().mapToLong(LoungeRules.Bet::amount).sum();if(balance(p)<wager)throw new ApiProblem(422,"INSUFFICIENT_CHIPS","카지노 칩이 부족해요.");LoungeRound r=LoungeRound.start(req.game(),bets,random);save(p,r,true);money(p,r.id,op,"BET",-wager,null);settle(p,r,op);save(p,r,false);return snapshot(p);});}
    @Transactional public BusinessOperations.Result action(PlayerPrincipal me,UUID id,ActionRequest req,String key){UUID p=lock(me);if(req==null || req.action()==null || !List.of("HIT","STAND","DOUBLE").contains(req.action()))throw invalid("행동을 선택해 주세요.");return operations.execute(p,"LOUNGE_ACTION",key,id+":"+json.writeValueAsString(req),200,op->{LoungeRound r=load(p,id);if(!r.state.equals("PLAYING")||r.version!=req.expectedVersion())throw new ApiProblem(409,"ROUND_CHANGED","경기 상태가 바뀌었어요. 다시 확인해 주세요.");if("DOUBLE".equals(req.action())){if(r.playerCards.size()!=2||r.doubled)throw invalid("처음 두 장에서만 더블할 수 있어요.");money(p,r.id,op,"DOUBLE",-r.wagerTotal,null);}try{r.act(req.action());}catch(IllegalArgumentException e){throw invalid(e.getMessage());}settle(p,r,op);save(p,r,false);return snapshot(p);});}
    @Transactional public BusinessOperations.Result leave(PlayerPrincipal me,String key){UUID p=lock(me);return operations.execute(p,"LOUNGE_LEAVE",key,"leave:v1",200,op->{LoungeRound r=active(p);if(r!=null){r.act("STAND");settle(p,r,op);save(p,r,false);}return snapshot(p);});}
    private void settle(UUID p,LoungeRound r,UUID op){
        if(r.state.equals("SETTLED")){
            money(p,r.id,op,"SETTLEMENT",r.grossPayout,null);
            if(r.dealerFee>0)money(p,r.id,op,"DEALER_FEE",-r.dealerFee,null);
        }
        r.balanceAfter=balance(p);
    }
    private LoungeRound active(UUID p){return db.sql("SELECT data_json::text FROM casino_lounge_rounds WHERE player_id=? AND state='PLAYING'").param(p).query(String.class).optional().map(s->json.readValue(s,LoungeRound.class)).orElse(null);}
    private LoungeRound load(UUID p,UUID id){return db.sql("SELECT data_json::text FROM casino_lounge_rounds WHERE player_id=? AND id=?").params(p,id).query(String.class).optional().map(s->json.readValue(s,LoungeRound.class)).orElseThrow(()->new ApiProblem(404,"ROUND_NOT_FOUND","경기를 찾을 수 없어요."));}
    private void save(UUID p,LoungeRound r,boolean insert){String data=json.writeValueAsString(r);if(insert)db.sql("INSERT INTO casino_lounge_rounds(id,player_id,game,state,data_json) VALUES(?,?,?,?,CAST(? AS jsonb))").params(r.id,p,r.game,r.state,data).update();else db.sql("UPDATE casino_lounge_rounds SET state=?,data_json=CAST(? AS jsonb),updated_at=clock_timestamp() WHERE id=? AND player_id=?").params(r.state,data,r.id,p).update();}
    private Map<String,Object> snapshot(UUID p){long held=balance(p);Map<String,Object> histories=new LinkedHashMap<>();for(String game:List.of("sicbo","roulette","baccarat","blackjack")){histories.put(game,db.sql("SELECT data_json::text FROM casino_lounge_rounds WHERE player_id=? AND game=? AND state='SETTLED' ORDER BY created_at DESC,id DESC LIMIT 3").params(p,game).query(String.class).list().stream().map(s->json.readValue(s,LoungeRound.class).view(held)).toList());}LoungeRound active=active(p);var lastRound=db.sql("SELECT data_json::text FROM casino_lounge_rounds WHERE player_id=? ORDER BY created_at DESC,id DESC LIMIT 1").param(p).query(String.class).optional().map(s->json.readValue(s,LoungeRound.class).view(held)).orElse(null);Map<String,Object> out=new LinkedHashMap<>();out.put("wallet",Map.of("balance",held,"currency","CASINO_CHIP"));out.put("activeRound",active==null?null:active.view(held));out.put("lastRound",lastRound);out.put("history",histories);return out;}
    private static ApiProblem invalid(String message){return new ApiProblem(422,"INVALID_LOUNGE_ACTION",message);}
}
