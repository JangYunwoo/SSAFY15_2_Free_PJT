package com.ssafy.seoulisland.casino.marble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;

import com.ssafy.seoulisland.casino.CasinoEscrow;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.support.PostgresInitializer;

/**
 * 동글마블 냥 예치 · 정산 (실제 PostgreSQL): 시작할 때 전원이 한 번에 예치되고, 끝나면 낸 만큼만 돌아오며,
 * 서버가 죽거나 방이 닫히면 마지막 확정 값으로 한 번만 돌려준다. 수수료 0 → 지급 합 = 예치 합.
 */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class MarbleEscrowTest {
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcClient db;
    @Autowired CasinoEscrow escrow;
    @Autowired PlatformTransactionManager txManager;
    final Island island = mock(Island.class);

    MarbleService service() {
        when(island.atPokerCasino(any())).thenReturn(true);
        MarbleService s = new MarbleService(island);
        s.ledger(escrow, txManager, db);
        return s;
    }
    PlayerPrincipal player(long coins) {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        jdbc.update("INSERT INTO accounts (id, role, status) VALUES (?, 'USER', 'ACTIVE')", account);
        jdbc.update("INSERT INTO players (id, account_id, nickname, coin_balance) VALUES (?, ?, ?, ?)", player, account, "m" + player.toString().substring(0, 8), coins);
        return new PlayerPrincipal(account, player, "주민");
    }
    long coins(PlayerPrincipal p) { return jdbc.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, p.playerId()); }
    String statuses(PlayerPrincipal p) { return jdbc.queryForObject("SELECT string_agg(status, ',' ORDER BY created_at) FROM casino_escrows WHERE player_id=?", String.class, p.playerId()); }
    MarbleService.Action act(String kind, MarbleService.Room r) { return new MarbleService.Action(kind, r.settingsVersion, null, null, true, null, null, null, null); }

    MarbleService.Room start(MarbleService s, List<PlayerPrincipal> people, int rounds, long stake) {
        s.create(people.get(0), "원장", people.size(), rounds, stake, null);
        var r = s.rooms.values().iterator().next();
        for (var p : people.subList(1, people.size())) { s.join(p, r.id, null); s.action(p, r.id, act("ready", r)); }
        s.action(people.get(0), r.id, act("start", r));
        return r;
    }

    void chips(PlayerPrincipal player, long amount) {
        jdbc.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,?,CURRENT_DATE)", player.playerId(), amount);
    }
    long chips(PlayerPrincipal player) {
        return jdbc.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, player.playerId());
    }
    MarbleService.Room chipRoom(MarbleService s, List<PlayerPrincipal> people) {
        s.create(people.get(0), "칩 방", people.size(), 5, 1_000, null, MarbleRules.Currency.LOUNGE_CHIP);
        var r = s.rooms.values().iterator().next();
        for (var p : people.subList(1, people.size())) { s.join(p, r.id, null); s.action(p, r.id, act("ready", r)); }
        return r;
    }

    @Test void chipsUseOnlyTheChipWalletAndSettleWithoutFees() {
        var s = service(); var people = List.of(player(0), player(0), player(0), player(0));
        people.forEach(p -> chips(p, 2_000));
        var r = chipRoom(s, people);
        assertThat(s.state(people.get(0), r.id, null)).containsEntry("chipBalance", 2_000L).containsEntry("coinBalance", 0L);
        s.action(people.get(0), r.id, act("start", r));
        assertThat(people.stream().map(this::chips)).containsOnly(1_000L);
        int guard = 0;
        while (r.playing()) {
            assertThat(guard++).isLessThan(200);
            if ("choice".equals(r.game.phase)) for (var p : r.game.players) {
                if (r.game.needsChoice(p)) r.game.choose(p.id, r.game.round, "toll".equals(p.offer.kind()) ? "pay" : p.offer.kind());
            }
            r.game.deadline = 0; s.tick();
            for (var p : people) s.state(p, r.id, null);
        }
        for (int i = 0; i < people.size(); i++) assertThat(chips(people.get(i))).isEqualTo(1_000 + r.game.payouts[i]);
        assertThat(people.stream().mapToLong(this::chips).sum()).isEqualTo(8_000);
        assertThat(people.stream().map(this::coins)).containsOnly(0L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id IN (SELECT player_id FROM casino_escrows WHERE table_id=?) AND reason='DEALER_FEE'", Long.class, r.id)).isZero();
        assertThat(r.game.log.toString()).contains("칩").doesNotContain("냥");
        s.tick(); s.tick();
        assertThat(people.stream().mapToLong(this::chips).sum()).isEqualTo(8_000);
    }

    @Test void insufficientChipsNeverFallBackToCoinsOrPartiallyDebitOthers() {
        var s = service(); var people = List.of(player(100_000), player(100_000));
        chips(people.get(0), 2_000); chips(people.get(1), 999);
        var r = chipRoom(s, people);
        assertThatThrownBy(() -> s.action(people.get(0), r.id, act("start", r))).hasMessageContaining("칩이 부족");
        assertThat(people.stream().map(this::chips)).containsExactly(2_000L, 999L);
        assertThat(people.stream().map(this::coins)).containsOnly(100_000L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_escrows WHERE table_id=?", Long.class, r.id)).isZero();
    }

    @Test void chipEscrowsRefundOnceAfterRestart() {
        var s = service(); var people = List.of(player(0), player(0));
        people.forEach(p -> chips(p, 2_000));
        var r = chipRoom(s, people);
        s.action(people.get(0), r.id, act("start", r));
        escrow.refundOpen();
        assertThat(people.stream().map(this::chips)).containsOnly(2_000L);
        assertThat(people.stream().map(this::statuses)).containsOnly("REFUNDED");
        assertThat(escrow.refundOpen()).isZero();
        assertThat(people.stream().map(this::chips)).containsOnly(2_000L);
    }

    @Test void chipWinningsArePaidWithoutDealerFee() {
        var winner = player(0); chips(winner, 2_000);
        String key = escrow.openLounge("marble", UUID.randomUUID(), winner.playerId(), UUID.randomUUID(), 1_000);
        assertThat(escrow.settle(key, 1_500)).isEqualTo(1_500);
        assertThat(chips(winner)).isEqualTo(2_500);
        assertThat(coins(winner)).isZero();
        assertThat(escrow.settle(key, 1_500)).isZero();
        assertThat(chips(winner)).isEqualTo(2_500);
    }

    @Test void 한_명이라도_냥이_모자라면_아무도_차감되지_않는다() {
        var s = service();
        var people = List.of(player(10_000), player(10_000), player(4_999));
        s.create(people.get(0), "부족", 3, 5, 5_000, null);
        var r = s.rooms.values().iterator().next();
        for (var p : people.subList(1, 3)) { s.join(p, r.id, null); s.action(p, r.id, act("ready", r)); }
        assertThatThrownBy(() -> s.action(people.get(0), r.id, act("start", r))).hasMessageContaining("냥이 부족");
        assertThat(r.playing()).isFalse();
        assertThat(people.stream().map(this::coins)).containsExactly(10_000L, 10_000L, 4_999L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM casino_escrows WHERE table_id=?", Long.class, r.id)).isZero();
    }

    @Test void 경기가_끝나면_지급_합이_예치_합과_같고_두_번_지급하지_않는다() {
        var s = service();
        var people = List.of(player(10_000), player(10_000), player(10_000), player(10_000));
        var r = start(s, people, 5, 5_000);
        assertThat(people.stream().map(this::coins)).containsOnly(5_000L); // 베팅액만 차감, 한 번만
        assertThatThrownBy(() -> s.action(people.get(0), r.id, act("start", r))).hasMessageContaining("이미 시작");
        assertThat(people.stream().map(this::coins)).containsOnly(5_000L);
        int guard = 0;
        while (r.playing()) {
            assertThat(guard++).isLessThan(200);
            if ("choice".equals(r.game.phase)) for (var p : people) { // 살 수 있으면 사고, 강탈할 수 있으면 강탈
                var me = r.game.players.get(r.game.index(p.playerId()));
                if (r.game.needsChoice(me)) r.game.choose(p.playerId(), r.game.round, "toll".equals(me.offer.kind()) ? "steal" : me.offer.kind());
            }
            r.game.deadline = 0;
            s.tick();
            for (var p : people) s.state(p, r.id, null);
        }
        long[] payouts = r.game.payouts;
        for (int i = 0; i < 4; i++) assertThat(coins(people.get(i))).isEqualTo(5_000 + payouts[i]);
        assertThat(people.stream().mapToLong(this::coins).sum()).isEqualTo(40_000);
        assertThat(people.stream().map(this::statuses)).containsOnly("SETTLED");
        s.tick(); s.tick(); // 다시 돌아도 추가 지급 없음
        for (var p : people) s.leave(p, r.id);
        assertThat(people.stream().mapToLong(this::coins).sum()).isEqualTo(40_000);
        // 원장: 예치는 CASINO_BET 한 줄, 반환은 CASINO_PRIZE 한 줄 이하
        for (var p : people) {
            assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_BET'", Long.class, p.playerId())).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_PRIZE'", Long.class, p.playerId())).isLessThanOrEqualTo(1);
        }
    }

    @Test void 경기_도중_방이_닫히면_마지막_확정_값으로_돌려준다() {
        var s = service();
        var people = List.of(player(8_000), player(8_000));
        var r = start(s, people, 10, 3_000);
        // 1라운드를 끝까지: 확정 값이 원장에 적힌다
        while (r.game.round == 1) { r.game.deadline = 0; s.tick(); for (var p : people) s.state(p, r.id, null); }
        long confirmed = jdbc.queryForObject("SELECT sum(confirmed_chips) FROM casino_escrows WHERE table_id=?", Long.class, r.id);
        assertThat(confirmed).isEqualTo(6_000);
        s.endAll("test", null); // drain: 진행 중인 라운드는 없던 일
        assertThat(people.stream().mapToLong(this::coins).sum()).isEqualTo(16_000);
        assertThat(people.stream().map(this::statuses)).containsOnly("SETTLED");
        assertThat(s.rooms).isEmpty();
    }

    @Test void 서버가_죽은_뒤_기동하면_열린_예치를_한_번만_돌려준다() {
        var s = service();
        var people = List.of(player(8_000), player(8_000));
        start(s, people, 10, 3_000);
        assertThat(people.stream().map(this::coins)).containsOnly(5_000L);
        escrow.refundOpen(); // 메모리 상태 없이 원장만으로 복구
        assertThat(people.stream().map(this::coins)).containsOnly(8_000L);
        assertThat(people.stream().map(this::statuses)).containsOnly("REFUNDED");
        assertThat(escrow.refundOpen()).isZero();
        assertThat(people.stream().map(this::coins)).containsOnly(8_000L);
    }
}
