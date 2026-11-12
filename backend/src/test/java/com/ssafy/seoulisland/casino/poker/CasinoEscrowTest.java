package com.ssafy.seoulisland.casino.poker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.casino.lounge.LoungeService;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 포커 칩 escrow (S8, 설계 D-3, 실제 PostgreSQL): 앉으면 바이인을 원장에 잡고(냥 차감) · 일어나면 남은 칩만큼 정산 ·
 * 판이 끝날 때 확정 칩 · 프로세스가 죽은 뒤 기동하면 열린 자리를 마지막 확정 칩으로 돌려줌 (한 번만).
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class CasinoEscrowTest {
    @Test void 칩_방에서_냥으로_변경하면_칩을_돌려주고_냥을_예치한다(){
        var service=service();var host=player(1000);var guest=player(1000);
        for(var p:java.util.List.of(host,guest)){lounge.enter(p,"reverse-"+p.playerId());jdbc.update("UPDATE casino_lounge_wallets SET balance=500 WHERE player_id=?",p.playerId());}
        service.create(host,"칩 방",false,3,200,"LOUNGE_CHIP");var table=service.rooms.values().iterator().next();service.join(guest,table.id);
        assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(300);assertThat(coins(host)).isEqualTo(1000);
        service.settings(host,table.id,"냥 방",3,200,"COIN");
        assertThat(table.currency).isEqualTo("COIN");
        for(var p:java.util.List.of(host,guest)){assertThat(escrow.loungeBalance(p.playerId())).isEqualTo(500);assertThat(coins(p)).isEqualTo(800);}
        service.leave(guest,table.id);service.leave(host,table.id);
    }
    @Test void 카지노_지갑이_없으면_잔액은_0이고_칩_방을_만들수_없다(){
        var service=service();var host=player(1000);
        assertThat(escrow.loungeBalance(host.playerId())).isZero();
        assertThatThrownBy(()->service.create(host,"칩 방",false,3,200,"LOUNGE_CHIP")).isInstanceOf(ApiProblem.class);
        assertThat(service.rooms).isEmpty();assertThat(coins(host)).isEqualTo(1000);
    }
    @Test void 재화_변경은_기존_세트_정산_후_새_지갑에서_예치한다(){
        var service=service();var host=player(1000);var guest=player(1000);
        for(var p:java.util.List.of(host,guest)){lounge.enter(p,"currency-"+p.playerId());jdbc.update("UPDATE casino_lounge_wallets SET balance=800 WHERE player_id=?",p.playerId());}
        service.create(host,"냥 방",false,1,200,"COIN");var table=service.rooms.values().iterator().next();service.join(guest,table.id);
        service.action(host,table.id,table.revision,"start",null);service.settings(host,table.id,"칩 방",3,500,"LOUNGE_CHIP");
        assertThat(table.currency).isEqualTo("COIN");assertThat(table.nextSettings.currency()).isEqualTo("LOUNGE_CHIP");
        var actor=table.seats.get(table.turn).id.equals(host.playerId())?host:guest;service.action(actor,table.id,table.revision,"fold",null);
        assertThat(table.currency).isEqualTo("LOUNGE_CHIP");assertThat(table.handCurrency).isEqualTo("COIN");
        assertThat(table.settlements).allMatch(row->row.get("currency").equals("COIN")&&row.get("buyIn").equals(200));
        assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(800);service.action(host,table.id,table.revision,"start",null);
        assertThat(table.handCurrency).isEqualTo("LOUNGE_CHIP");assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(300);assertThat(escrow.loungeBalance(guest.playerId())).isEqualTo(300);
        service.leave(guest,table.id);service.leave(host,table.id);
    }
    @Test void 첫_게임_전_재화_전환은_잔액_부족시_모든_예치를_보존한다(){
        var service=service();var host=player(1000);var guest=player(1000);
        for(var p:java.util.List.of(host,guest)){lounge.enter(p,"replace-"+p.playerId());jdbc.update("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?",p==host?500:99,p.playerId());}
        service.create(host,"기존",false,3,200,"COIN");var table=service.rooms.values().iterator().next();service.join(guest,table.id);
        assertThatThrownBy(()->service.settings(host,table.id,"칩",3,100,"LOUNGE_CHIP")).isInstanceOf(ApiProblem.class);
        assertThat(table.currency).isEqualTo("COIN");assertThat(coins(host)).isEqualTo(800);assertThat(coins(guest)).isEqualTo(800);assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(500);
        jdbc.update("UPDATE casino_lounge_wallets SET balance=100 WHERE player_id=?",guest.playerId());service.settings(host,table.id,"칩",3,100,"LOUNGE_CHIP");
        assertThat(table.currency).isEqualTo("LOUNGE_CHIP");assertThat(coins(host)).isEqualTo(1000);assertThat(coins(guest)).isEqualTo(1000);assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(400);assertThat(escrow.loungeBalance(guest.playerId())).isZero();
        service.leave(guest,table.id);service.leave(host,table.id);
    }
    @Test void 대기중_변경은_예치금을_함께_바꾸고_잔액_부족시_모두_유지한다(){
        PokerService service=service();var host=player(1000);var guest=player(300);
        service.create(host,"기존",false,3,200);var table=service.rooms.values().iterator().next();service.join(guest,table.id);
        assertThatThrownBy(()->service.settings(host,table.id,"변경",5,500)).isInstanceOf(ApiProblem.class);
        assertThat(table.stack).isEqualTo(200);assertThat(coins(host)).isEqualTo(800);assertThat(coins(guest)).isEqualTo(100);
        service.settings(host,table.id,"변경",5,100);
        assertThat(table.stack).isEqualTo(100);assertThat(table.seats).allMatch(p->p.chips==100);
        assertThat(coins(host)).isEqualTo(900);assertThat(coins(guest)).isEqualTo(200);
        service.settings(host,table.id,"증액",1,200);
        assertThat(table.stack).isEqualTo(200);assertThat(coins(host)).isEqualTo(800);assertThat(coins(guest)).isEqualTo(100);
        service.leave(host,table.id);service.leave(guest,table.id);
    }
    @Test void 예약_설정은_기존_냥_정산_뒤_반영되고_잔액이_부족하면_다음_세트에서_대기한다(){
        PokerService service=service();var host=player(1000);var guest=player(1000);var poor=player(300);
        service.create(host,"기존 방",false,1,200);var table=service.rooms.values().iterator().next();
        service.join(guest,table.id);service.join(poor,table.id);service.action(host,table.id,table.revision,"start",null);
        service.settings(host,table.id,"새 방",3,500);
        assertThat(table.stack).isEqualTo(200);assertThat(table.rounds).isEqualTo(1);
        var people=java.util.List.of(host,guest,poor);
        while(table.phase.equals("playing")){UUID actor=table.seats.get(table.turn).id;var principal=people.stream().filter(p->p.playerId().equals(actor)).findFirst().orElseThrow();service.action(principal,table.id,table.revision,"fold",null);}
        assertThat(table.settlements).allMatch(row->row.get("buyIn").equals(200));
        assertThat(table.name).isEqualTo("새 방");assertThat(table.stack).isEqualTo(500);assertThat(table.rounds).isEqualTo(3);
        assertThat(coins(poor)).isLessThan(500);service.action(host,table.id,table.revision,"start",null);
        assertThat(table.member(poor.playerId()).chips).isZero();assertThat(table.member(poor.playerId()).inHand).isFalse();
        assertThat(table.member(host.playerId()).escrow).isNotNull();assertThat(table.member(guest.playerId()).escrow).isNotNull();
        for(var person:people)service.leave(person,table.id);
    }
    @Test void 여섯_명이_세트를_끝내면_정산하고_새_세트는_재예치하며_잔액_부족은_대기한다(){
        PokerService service=service();
        java.util.List<PlayerPrincipal> people=new java.util.ArrayList<>();
        for(int i=0;i<6;i++){var p=player(1000);people.add(p);}
        var host=people.getFirst();service.create(host,"여섯 친구",false,3,200);var table=service.rooms.values().iterator().next();
        for(int i=1;i<6;i++)service.join(people.get(i),table.id);
        for(int hand=1;hand<=3;hand++){
            service.action(host,table.id,table.revision,"start",null);
            for(var viewer:people){var state=service.state(viewer,table.id);var players=(java.util.List<java.util.Map<String,Object>>)state.get("players");
                for(var seat:players)assertThat((java.util.List<?>)seat.get("cards")).hasSize(viewer.playerId().equals(seat.get("id"))?2:0);
            }
            int guard=0;
            while(table.phase.equals("playing")&&guard++<10){UUID actor=table.seats.get(table.turn).id;var principal=people.stream().filter(p->p.playerId().equals(actor)).findFirst().orElseThrow();service.action(principal,table.id,table.revision,"fold",null);}
            assertThat(table.phase).isEqualTo("showdown");
            assertThat(table.setComplete).isEqualTo(hand==3);
            if(hand<3)for(var p:people)assertThat(coins(p)).isEqualTo(800);
        }
        long fees=table.settlements.stream().mapToLong(row->((Number)row.get("fee")).longValue()).sum();
        assertThat(people.stream().mapToLong(p->coins(p)).sum()).isEqualTo(6000-fees);
        assertThat(table.seats).allMatch(p->p.escrow==null);
        var waiting=people.getLast();jdbc.update("UPDATE players SET coin_balance=0 WHERE id=?",waiting.playerId());
        service.action(host,table.id,table.revision,"start",null);
        assertThat(table.setNumber).isEqualTo(2);assertThat(table.member(waiting.playerId()).inHand).isFalse();assertThat(table.member(waiting.playerId()).chips).isZero();
        assertThat(table.seats.stream().filter(p->p.escrow!=null).count()).isEqualTo(5);
        for(var p:people)service.leave(p,table.id);
    }
    @Test void 공유_칩_세트_수수료는_한번만_차감하고_재예치는_원자적이다(){
        var a=player(0);var b=player(0);
        for(var p:java.util.List.of(a,b)){lounge.enter(p,"fee-seed-"+p.playerId());jdbc.update("UPDATE casino_lounge_wallets SET balance=1000 WHERE player_id=?",p.playerId());}
        UUID table=UUID.randomUUID(),session=UUID.randomUUID();
        String key=escrow.openLounge("poker",table,a.playerId(),session,200);
        assertThat(escrow.settle(key,240)).isEqualTo(236);
        assertThat(escrow.settle(key,240)).isZero();
        assertThat(escrow.loungeBalance(a.playerId())).isEqualTo(1036);
        assertThat(jdbc.queryForObject("SELECT sum(amount) FROM casino_lounge_ledger WHERE player_id=? AND reason='DEALER_FEE'",Long.class,a.playerId())).isEqualTo(-4L);
        var first=a.playerId().compareTo(b.playerId())<0?a:b;var second=first==a?b:a;
        jdbc.update("UPDATE casino_lounge_wallets SET balance=1036 WHERE player_id=?",first.playerId());
        jdbc.update("UPDATE casino_lounge_wallets SET balance=0 WHERE player_id=?",second.playerId());
        UUID firstSession=UUID.randomUUID(),secondSession=UUID.randomUUID();
        assertThatThrownBy(()->escrow.reserveSet(java.util.List.of(new CasinoEscrow.Reservation(table,first.playerId(),firstSession,200),new CasinoEscrow.Reservation(table,second.playerId(),secondSession,200)))).isInstanceOf(ApiProblem.class);
        assertThat(escrow.loungeBalance(first.playerId())).isEqualTo(1036);
        assertThat(escrow.loungeBalance(second.playerId())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_escrows WHERE session_id IN (?,?)",Long.class,firstSession,secondSession)).isZero();
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired CasinoEscrow escrow;
    @Autowired LoungeService lounge;
    final Island island = mock(Island.class);

    PokerService service() {
        when(island.atPokerCasino(any())).thenReturn(true);
        PokerService s = new PokerService(island);
        s.escrow(escrow);
        return s;
    }

    PlayerPrincipal player(long coins) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, ?)", player, account, "p" + player.toString().substring(0, 8), coins);
        return new PlayerPrincipal(account, player, "주민");
    }

    long coins(PlayerPrincipal p) {
        return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p.playerId());
    }

    String status(PlayerPrincipal p) {
        return jdbc.queryForObject("SELECT string_agg(status, ',' ORDER BY created_at) FROM casino_escrows WHERE player_id=?", String.class, p.playerId());
    }

    @Test
    void 앉으면_바이인을_잡고_일어나면_남은_칩만큼_정산한다() {
        PokerService s = service();
        var a = player(5000);
        var b = player(5000);
        s.create(a, "친구 포커");
        PokerTable t = s.rooms.values().iterator().next();
        s.join(b, t.id);
        s.join(b, t.id); // 다시 눌러도 한 번만
        assertThat(coins(a)).isEqualTo(4900);
        assertThat(coins(b)).isEqualTo(4900);
        assertThat(status(b)).isEqualTo("OPEN");

        // 한 판: 먼저 차례인 사람이 폴드 → 블라인드만 오감. 판이 끝나면 확정 칩이 원장에
        s.action(a, t.id, t.revision, "start", null);
        UUID turn = t.seats.get(t.turn).id;
        s.action(turn.equals(a.playerId()) ? a : b, t.id, t.revision, "fold", null);
        int chipsA = t.seats.stream().filter(p -> p.id.equals(a.playerId())).findFirst().orElseThrow().chips;
        int chipsB = t.seats.stream().filter(p -> p.id.equals(b.playerId())).findFirst().orElseThrow().chips;
        assertThat(chipsA + chipsB).isEqualTo(2 * PokerTable.STACK);
        assertThat(jdbc.queryForObject("SELECT confirmed_chips FROM casino_escrows WHERE player_id=?", Integer.class, a.playerId())).isEqualTo(chipsA);

        s.leave(b, t.id);
        assertThat(coins(b)).isEqualTo(4900 + chipsB);
        assertThat(status(b)).isEqualTo("SETTLED");
        s.leave(a, t.id); // 마지막 사람 → 테이블 닫힘
        assertThat(coins(a)).isEqualTo(4900 + chipsA);
        assertThat(coins(a) + coins(b)).isEqualTo(10_000); // 냥 합은 그대로
        assertThat(escrow.settle(CasinoEscrow.key(t.id, a.playerId(), UUID.randomUUID()), 999)).isZero(); // 없는 줄
    }

    @Test
    void 냥이_모자라면_앉지_못하고_원장도_없다() {
        PokerService s = service();
        var a = player(5000);
        var poor = player(10);
        s.create(a, "친구 포커");
        PokerTable t = s.rooms.values().iterator().next();
        assertThatThrownBy(() -> s.join(poor, t.id)).isInstanceOf(ApiProblem.class).hasMessageContaining("냥이 모자");
        assertThat(coins(poor)).isEqualTo(10);
        assertThat(status(poor)).isNull();
        assertThat(t.seats.stream().filter(p -> !p.left)).hasSize(1);
        assertThatThrownBy(() -> service().create(poor, "방")).isInstanceOf(ApiProblem.class);
        assertThat(s.membership).doesNotContainKey(poor.playerId());
        s.leave(a, t.id);
    }

    @Test
    void 판_도중_프로세스가_죽으면_기동_때_마지막_확정_칩으로_한_번만_돌려준다() {
        PokerService crashed = service();
        var a = player(5000);
        var b = player(5000);
        crashed.create(a, "친구 포커");
        PokerTable t = crashed.rooms.values().iterator().next();
        crashed.join(b, t.id);
        crashed.action(a, t.id, t.revision, "start", null);
        UUID turn = t.seats.get(t.turn).id;
        crashed.action(turn.equals(a.playerId()) ? a : b, t.id, t.revision, "fold", null); // 1판 끝 → 확정
        int chipsA = t.seats.stream().filter(p -> p.id.equals(a.playerId())).findFirst().orElseThrow().chips;
        int chipsB = 2 * PokerTable.STACK - chipsA;
        crashed.action(a, t.id, t.revision, "start", null); // 2판 도중 (블라인드가 걸린 채) 죽음
        assertThat(t.phase).isEqualTo("playing");

        // 새 프로세스 기동 (메모리 테이블은 사라짐)
        int refunded = escrow.refundOpen();
        assertThat(refunded).isGreaterThanOrEqualTo(2);
        assertThat(coins(a)).isEqualTo(4900 + chipsA);
        assertThat(coins(b)).isEqualTo(4900 + chipsB);
        assertThat(status(a)).isEqualTo("REFUNDED");

        escrow.refundOpen(); // 두 번 기동해도 그대로
        for (var seat : t.seats) {
            if (seat.escrow != null) {
                assertThat(escrow.settle(seat.escrow, seat.chips)).isZero(); // 죽은 줄 알았던 프로세스가 늦게 정산해도 한 번만
            }
        }
        assertThat(coins(a)).isEqualTo(4900 + chipsA);
        assertThat(coins(b)).isEqualTo(4900 + chipsB);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_PRIZE'", Long.class, a.playerId())).isEqualTo(1);
    }

    @Test void 냥_예치와_정산은_수수료를_한번만_반영한다() {
        var player=player(1000); UUID table=UUID.randomUUID();
        String key=escrow.openPokerCoin(table,player.playerId(),UUID.randomUUID(),200);
        assertThat(coins(player)).isEqualTo(800);
        assertThat(escrow.settle(key,240)).isEqualTo(236);
        assertThat(escrow.settle(key,240)).isZero();
        assertThat(coins(player)).isEqualTo(1036);
    }
    @Test void 냥_수수료는_양의_순이익에만_붙고_1냥_미만을_버린다() {
        var player=player(1000);UUID table=UUID.randomUUID();
        String win=escrow.openPokerCoin(table,player.playerId(),UUID.randomUUID(),200);
        assertThat(escrow.settle(win,219)).isEqualTo(218);
        String loss=escrow.openPokerCoin(table,player.playerId(),UUID.randomUUID(),200);
        assertThat(escrow.settle(loss,180)).isEqualTo(180);
        String draw=escrow.openPokerCoin(table,player.playerId(),UUID.randomUUID(),200);
        assertThat(escrow.settle(draw,200)).isEqualTo(200);
        assertThat(coins(player)).isEqualTo(998);
    }
    @Test void 냥_재예치는_잔액이_부족하면_전체_취소된다() {
        var a=player(500);var b=player(0);UUID table=UUID.randomUUID();
        UUID aSession=UUID.randomUUID(),bSession=UUID.randomUUID();
        assertThatThrownBy(()->escrow.reserveCoinSet(java.util.List.of(new CasinoEscrow.Reservation(table,a.playerId(),aSession,200),new CasinoEscrow.Reservation(table,b.playerId(),bSession,200)))).isInstanceOf(ApiProblem.class);
        assertThat(coins(a)).isEqualTo(500);assertThat(coins(b)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_escrows WHERE session_id IN (?,?)",Long.class,aSession,bSession)).isZero();
    }
    @Test void 이전_칩_예치는_냥_전환_후에도_칩으로_반환된다() {
        var player=player(500);lounge.enter(player,"legacy-"+player.playerId());
        jdbc.update("UPDATE casino_lounge_wallets SET balance=200 WHERE player_id=?",player.playerId());
        String key=escrow.openLounge("poker",UUID.randomUUID(),player.playerId(),UUID.randomUUID(),200);
        assertThat(escrow.settle(key,240)).isEqualTo(236);
        assertThat(escrow.loungeBalance(player.playerId())).isEqualTo(236);
        assertThat(coins(player)).isEqualTo(500);
    }
    @Test void 이전_냥_원장은_기존_수수료_규칙을_유지한다() {
        var player=player(500);
        String key=escrow.open("poker",UUID.randomUUID(),player.playerId(),UUID.randomUUID(),200,200);
        assertThat(escrow.settle(key,240)).isEqualTo(240);
        assertThat(coins(player)).isEqualTo(540);
    }
}
