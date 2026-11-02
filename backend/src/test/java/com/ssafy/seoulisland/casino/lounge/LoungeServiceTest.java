package com.ssafy.seoulisland.casino.lounge;
import static org.assertj.core.api.Assertions.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest @ActiveProfiles("test") @ContextConfiguration(initializers=PostgresInitializer.class)
class LoungeServiceTest {
 @Autowired javax.sql.DataSource source;
 @Test void concurrent_table_credit_is_not_lost_by_a_lounge_bet() throws Exception {
  var p=player();service.enter(p,"entry");db.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",p.playerId());
  try(var other=source.getConnection();var pool=Executors.newSingleThreadExecutor()) {
   other.setAutoCommit(false);
   try {
    var locked=other.prepareStatement("SELECT balance FROM casino_lounge_wallets WHERE player_id=? FOR UPDATE");locked.setObject(1,p.playerId());locked.executeQuery();
    var result=pool.submit(()->service.start(p,new LoungeService.StartRequest("sicbo",List.of(new LoungeRules.Bet("small",100))),"concurrent-bet"));
    long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
    boolean waiting=false;
    while(System.nanoTime()<deadline) {
     waiting=db.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%casino_lounge_wallets%' AND pid<>pg_backend_pid())",Boolean.class);
     if(waiting)break;
     Thread.sleep(20);
    }
    assertThat(waiting).as("lounge is waiting on the wallet row held by settlement").isTrue();
    var credit=other.prepareStatement("UPDATE casino_lounge_wallets SET balance=balance+200 WHERE player_id=?");credit.setObject(1,p.playerId());credit.executeUpdate();other.commit();
    var snapshot=result.get(10,TimeUnit.SECONDS).body();
    long payout=snapshot.path("lastRound").path("payoutTotal").asLong();
    assertThat(balance(p)).isEqualTo(10000+200-100+payout);
   } finally {other.rollback();}
  }
 }
 @Autowired LoungeService service;@Autowired JdbcTemplate db;@Autowired JsonMapper json;
 PlayerPrincipal player(){UUID a=UUID.randomUUID(),p=UUID.randomUUID();db.update("INSERT INTO accounts(id,role,status) VALUES(?,'USER','ACTIVE')",a);db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES(?,?,?,12345)",p,a,"l"+p.toString().substring(0,8));return new PlayerPrincipal(a,p,"라운지");}
 long balance(PlayerPrincipal p){return db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,p.playerId());}
 @Test void entry_creates_no_grant_and_preserves_existing_chips(){var p=player();service.enter(p,"enter1");assertThat(balance(p)).isZero();db.update("UPDATE casino_lounge_wallets SET balance=10500 WHERE player_id=?",p.playerId());service.enter(p,"enter2");assertThat(balance(p)).isEqualTo(10500);assertThat(json.valueToTree(service.state(p)).path("wallet").has("dailyAvailable")).isFalse();assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=?",Long.class,p.playerId())).isZero();}
 @Test void concurrent_replay_has_one_round_one_debit_and_one_settlement() throws Exception{var p=player();service.enter(p,"enter");db.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",p.playerId());var req=new LoungeService.StartRequest("roulette",List.of(new LoungeRules.Bet("red",500)));try(var pool=Executors.newFixedThreadPool(2)){var results=pool.invokeAll(List.<Callable<com.ssafy.seoulisland.mvp.BusinessOperations.Result>>of(()->service.start(p,req,"spin"),()->service.start(p,req,"spin")));assertThat(json.readTree(results.get(0).get().body().toString())).isEqualTo(json.readTree(results.get(1).get().body().toString()));}assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_rounds WHERE player_id=?",Long.class,p.playerId())).isEqualTo(1);assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason IN ('BET','SETTLEMENT')",Long.class,p.playerId())).isEqualTo(2);long expected=db.queryForObject("SELECT sum(amount) FROM casino_lounge_ledger WHERE player_id=?",Long.class,p.playerId());assertThat(balance(p)).isEqualTo(10000+expected);assertThatThrownBy(()->service.start(p,new LoungeService.StartRequest("sicbo",List.of(new LoungeRules.Bet("small",100))),"spin")).isInstanceOf(ApiProblem.class);}
 @Test void blackjack_double_replays_once_and_persisted_hidden_state_recovers(){var p=player();service.enter(p,"enter");db.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",p.playerId());LoungeRound r=LoungeRulesTest.rigged("blackjack",List.of(3,8,4,7,8));r.startedAt=java.time.Instant.now().toString();r.deal();db.update("INSERT INTO casino_lounge_rounds(id,player_id,game,state,data_json) VALUES(?,?,'blackjack','PLAYING',CAST(? AS jsonb))",r.id,p.playerId(),json.writeValueAsString(r));var before=json.valueToTree(service.state(p));assertThat(before.path("activeRound").path("visible").path("dealerCards").size()).isEqualTo(1);assertThat(before.toString()).doesNotContain("deck");assertThatThrownBy(()->service.action(p,r.id,new LoungeService.ActionRequest(null,1),"null-action")).isInstanceOf(ApiProblem.class);var req=new LoungeService.ActionRequest("DOUBLE",1);var first=service.action(p,r.id,req,"double");assertThat(json.readTree(service.action(p,r.id,req,"double").body().toString())).isEqualTo(json.readTree(first.body().toString()));assertThat(first.body().path("lastRound").path("wagerTotal").asLong()).isEqualTo(200);assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE round_id=? AND reason='DOUBLE'",Long.class,r.id)).isEqualTo(1);assertThatThrownBy(()->service.action(p,r.id,new LoungeService.ActionRequest("DOUBLE",2),"again")).isInstanceOf(ApiProblem.class);}
 @Test void insufficient_and_invalid_requests_never_debit(){var p=player();service.enter(p,"enter");db.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",p.playerId());db.update("UPDATE casino_lounge_wallets SET balance=50 WHERE player_id=?",p.playerId());assertThatThrownBy(()->service.start(p,new LoungeService.StartRequest("sicbo",List.of(new LoungeRules.Bet("small",100))),"low")).isInstanceOf(ApiProblem.class);assertThat(balance(p)).isEqualTo(50);assertThatThrownBy(()->service.start(p,new LoungeService.StartRequest("sicbo",List.of(new LoungeRules.Bet("small",99))),"invalid")).isInstanceOf(ApiProblem.class);assertThatThrownBy(()->service.enter(p,null)).isInstanceOf(ApiProblem.class);}
 @Test void leaving_blackjack_stands_once(){var p=player();service.enter(p,"enter");db.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",p.playerId());LoungeRound r=LoungeRulesTest.rigged("blackjack",List.of(3,8,4,7,8));r.startedAt=java.time.Instant.now().toString();r.deal();db.update("INSERT INTO casino_lounge_rounds(id,player_id,game,state,data_json) VALUES(?,?,'blackjack','PLAYING',CAST(? AS jsonb))",r.id,p.playerId(),json.writeValueAsString(r));service.leave(p,"leave");service.leave(p,"leave");assertThat(json.valueToTree(service.state(p)).path("activeRound").isNull()).isTrue();assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE round_id=? AND reason='SETTLEMENT'",Long.class,r.id)).isEqualTo(1);}
}
