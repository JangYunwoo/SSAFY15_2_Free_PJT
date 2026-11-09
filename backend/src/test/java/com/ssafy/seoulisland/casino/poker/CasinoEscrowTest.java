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
    static final long BUY_IN = 100;

    @Autowired JdbcTemplate jdbc;
    @Autowired CasinoEscrow escrow;
    @Autowired LoungeService lounge;
    final Island island = mock(Island.class);

    PokerService service() {
        when(island.atPokerCasino(any())).thenReturn(true);
        PokerService s = new PokerService(island);
        s.escrow(escrow, BUY_IN);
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

    @Test
    void 바이인_0_이면_냥은_안_움직이고_원장만_남는다() {
        when(island.atPokerCasino(any())).thenReturn(true);
        PokerService free = new PokerService(island);
        free.escrow(escrow, 0);
        var a = player(100);
        free.create(a, "무료 포커");
        PokerTable t = free.rooms.values().iterator().next();
        assertThat(coins(a)).isEqualTo(100);
        assertThat(status(a)).isEqualTo("OPEN");
        free.leave(a, t.id);
        assertThat(coins(a)).isEqualTo(100);
        assertThat(status(a)).isEqualTo("SETTLED");
    }

    @Test
    void 싱글_포커도_공유_카지노_지갑에서_바이인하고_한_번만_정산한다() {
        PokerService s=service();s.lounge(lounge);
        var player=player(0);
        lounge.enter(player,"seed-entry-"+player.playerId());
        jdbc.update("UPDATE casino_lounge_wallets SET balance=100 WHERE player_id=?",player.playerId());
        var roomState=(java.util.Map<String,Object>)s.create(player,"",true);
        PokerTable table=s.rooms.values().iterator().next();
        assertThat(roomState.get("chipBalance")).isEqualTo(0L);
        assertThat(roomState.get("buyIn")).isEqualTo(100);
        assertThat(coins(player)).isZero();
        assertThat(jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,player.playerId())).isEqualTo(0L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='POKER_BUYIN'",Long.class,player.playerId())).isEqualTo(1L);
        s.leave(player,table.id);
        s.leave(player,table.id);
        assertThat(jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,player.playerId())).isEqualTo(100L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='POKER_SETTLEMENT'",Long.class,player.playerId())).isEqualTo(1L);
        assertThat(coins(player)).isZero();
    }

    @Test
    void 공유_카지노_칩이_모자라면_포커_방과_예치_원장을_만들지_않는다() {
        PokerService s=service();s.lounge(lounge);
        var player=player(5000);
        lounge.enter(player,"poker-init-"+player.playerId());
        jdbc.update("UPDATE casino_lounge_wallets SET balance=99 WHERE player_id=?",player.playerId());
        assertThatThrownBy(() -> s.create(player,"칩 부족",true))
            .isInstanceOf(ApiProblem.class).hasMessageContaining("카지노 칩이 부족");
        assertThat(s.rooms).isEmpty();
        assertThat(s.membership).isEmpty();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_escrows WHERE player_id=?",Long.class,player.playerId())).isZero();
        assertThat(jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,player.playerId())).isEqualTo(99L);
        assertThat(coins(player)).isEqualTo(5000L);
    }

    @Test
    void 멀티_포커는_100칩으로_방을_만들고_참가하며_99칩은_거절한다() {
        PokerService s=service();s.lounge(lounge);
        var host=player(0);var guest=player(0);
        for(var player:java.util.List.of(host,guest)){
            lounge.enter(player,"poker-init-"+player.playerId());
            jdbc.update("UPDATE casino_lounge_wallets SET balance=100 WHERE player_id=?",player.playerId());
        }
        var state=(java.util.Map<String,Object>)s.create(host,"100칩 포커");
        PokerTable table=s.rooms.values().iterator().next();
        assertThat(state.get("buyIn")).isEqualTo(100);
        assertThat(state.get("chipBalance")).isEqualTo(0L);
        jdbc.update("UPDATE casino_lounge_wallets SET balance=99 WHERE player_id=?",guest.playerId());
        assertThatThrownBy(()->s.join(guest,table.id)).isInstanceOf(ApiProblem.class).hasMessageContaining("카지노 칩이 부족");
        assertThat(s.membership).doesNotContainKey(guest.playerId());
        assertThat(escrow.loungeBalance(guest.playerId())).isEqualTo(99L);
        jdbc.update("UPDATE casino_lounge_wallets SET balance=100 WHERE player_id=?",guest.playerId());
        s.join(guest,table.id);
        assertThat(escrow.loungeBalance(guest.playerId())).isZero();
        assertThat(table.seats.stream().filter(p->!p.left)).hasSize(2).allMatch(p->p.chips==100);
        s.leave(guest,table.id);s.leave(host,table.id);
        assertThat(escrow.loungeBalance(host.playerId())).isEqualTo(100L);
        assertThat(escrow.loungeBalance(guest.playerId())).isEqualTo(100L);
    }

    @Test
    void 서버_재시작_환불도_공유_카지노_지갑에_한_번만_입금한다() {
        PokerService s=service();s.lounge(lounge);
        var player=player(0);
        lounge.enter(player,"seed-entry-"+player.playerId());
        jdbc.update("UPDATE casino_lounge_wallets SET balance=10000 WHERE player_id=?",player.playerId());
        s.create(player,"",true);
        PokerTable table=s.rooms.values().iterator().next();
        assertThat(escrow.refundOpen()).isGreaterThanOrEqualTo(1);
        assertThat(escrow.refundOpen()).isZero();
        assertThat(jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,player.playerId())).isEqualTo(10000L);
        s.leave(player,table.id);
        assertThat(jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,player.playerId())).isEqualTo(10000L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='POKER_SETTLEMENT'",Long.class,player.playerId())).isEqualTo(1L);
        assertThat(coins(player)).isZero();
    }
}
