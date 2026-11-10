package com.ssafy.seoulisland.casino;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.support.PostgresInitializer;

@SpringBootTest(properties = {"app.casino.enabled=true", "app.casino.blackjack-tick-ms=3600000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class BlackjackServiceTest {
    @Autowired BlackjackService blackjack;
    @Autowired JdbcTemplate db;
    @Autowired CasinoChipService cashier;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
    @MockitoBean Island island;

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,1000)",
                player, account, "b" + player.toString().substring(0, 8));
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,1000,CURRENT_DATE)", player);
        when(island.atPokerCasino(account)).thenReturn(true);
        return new PlayerPrincipal(account, player, "주민");
    }

    @Test void password_host_order_and_seat_limit_follow_roulette_lobby() {
        PlayerPrincipal host = player();
        Map<String, Object> created = blackjack.create(host, "블랙잭 방", "1234");
        UUID room = (UUID) created.get("roomId");
        PlayerPrincipal second = player();
        assertThatThrownBy(() -> blackjack.join(second, room, "wrong"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("비밀번호");
        blackjack.join(second, room, "1234");
        assertThat((List<?>) blackjack.state(host).get("members")).hasSize(2);
        blackjack.leave(host);
        assertThat(blackjack.state(second).get("host")).isEqualTo(true);
        for (int i = 0; i < 5; i++) blackjack.join(player(), room, "1234");
        assertThatThrownBy(() -> blackjack.join(player(), room, "1234"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("6명");
    }

    @Test void wager_is_debited_once_and_settlement_is_recorded_after_cards() {
        PlayerPrincipal me = player();
        blackjack.create(me, "테스트 테이블", null);
        blackjack.action(me, "start", null, null);
        blackjack.action(me, "bet", 100L, "bet-" + UUID.randomUUID());
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId()))
                .isEqualTo(900L);
        Map<String, Object> dealt = blackjack.action(me, "deal", null, null);
        if ("PLAYING".equals(dealt.get("phase"))) blackjack.action(me, "stand", null, null);
        Map<String, Object> result = blackjack.state(me);
        assertThat(result.get("phase")).isEqualTo("COMPLETE");
        Map<?, ?> seat = ((List<Map<?, ?>>) result.get("members")).getFirst();
        long payout = ((Number) seat.get("payout")).longValue();
        assertThat(payout).isIn(0L, 100L, 190L, 235L);
        long fee=((Number)seat.get("dealerFee")).longValue();
        assertThat(fee).isIn(0L,10L,15L);
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId()))
                .isEqualTo(900L + payout);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_round_players WHERE player_id=? AND settled_at IS NOT NULL", Long.class, me.playerId()))
                .isEqualTo(1L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(1000L);
        assertThat(result.get("chipBalance")).isEqualTo(900L + payout);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class, me.playerId())).isEqualTo(1L);
        long credited = db.queryForObject("SELECT coalesce(sum(amount),0) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_PAYOUT'", Long.class, me.playerId());
        assertThat(credited).isEqualTo(payout+fee);
        blackjack.state(me);
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(900L + payout);
    }

    @Test void insufficient_chips_and_duplicate_bet_do_not_change_the_shared_wallet() {
        PlayerPrincipal me = player();
        blackjack.create(me, "칩 테스트", null);
        blackjack.action(me, "start", null, null);
        db.update("UPDATE casino_lounge_wallets SET balance=50 WHERE player_id=?", me.playerId());
        assertThatThrownBy(() -> blackjack.action(me, "bet", 100L, "too-much"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("칩이 모자랍니다");
        db.update("UPDATE casino_lounge_wallets SET balance=1000 WHERE player_id=?", me.playerId());
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(1000L);
        String key = "bet-" + UUID.randomUUID();
        blackjack.action(me, "bet", 100L, key);
        assertThatThrownBy(() -> blackjack.action(me, "bet", 100L, key)).isInstanceOf(ApiProblem.class);
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(900L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class, me.playerId())).isEqualTo(1L);
    }

    @Test void late_joiner_waits_for_next_round_and_opponent_cards_stay_hidden() {
        PlayerPrincipal host = player();
        PlayerPrincipal second = player();
        PlayerPrincipal late = player();
        Map<String, Object> created = blackjack.create(host, "공개 테이블", null);
        UUID roomId = (UUID) created.get("roomId");
        blackjack.join(second, roomId, null);
        blackjack.action(host, "start", null, null);
        assertThat(blackjack.join(late, roomId, null).get("playing")).isEqualTo(false);
        blackjack.action(host, "bet", 100L, "bet-" + UUID.randomUUID());
        blackjack.action(second, "bet", 100L, "bet-" + UUID.randomUUID());
        Map<String, Object> dealt = blackjack.action(host, "deal", null, null);
        assertThat(dealt.get("playing")).isEqualTo(true);
        if ("PLAYING".equals(dealt.get("phase"))) {
            assertThat((List<?>) dealt.get("dealerCards")).hasSize(1);
            List<Map<String, Object>> seats = (List<Map<String, Object>>) dealt.get("members");
            Map<String, Object> opponent = seats.stream().filter(seat -> second.playerId().equals(seat.get("playerId")))
                    .findFirst().orElseThrow();
            assertThat((List<?>) opponent.get("cards")).isEmpty();
            assertThat(opponent.get("cardCount")).isEqualTo(2);
        }
        assertThat(blackjack.state(late).get("playing")).isEqualTo(false);
    }

    @Test void betting_deadline_completes_without_an_open_game_window() {
        PlayerPrincipal me = player();
        Map<String, Object> room = blackjack.create(me, "시간 제한 테이블", null);
        blackjack.action(me, "start", null, null);
        db.update("UPDATE casino_blackjack_rounds SET deadline_at=now()-interval '1 second' WHERE room_id=?",
                room.get("roomId"));
        blackjack.tick();
        assertThat(blackjack.state(me).get("phase")).isEqualTo("COMPLETE");
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId()))
                .isEqualTo(1000L);
    }

    @Test void solo_room_has_two_wallet_free_bots_and_deals_after_the_player_bets() {
        PlayerPrincipal me = player();
        Map<String, Object> created = blackjack.create(me, "ignored", null, true);
        UUID roomId = (UUID) created.get("roomId");
        assertThat(created.get("solo")).isEqualTo(true);
        assertThat(created.get("phase")).isEqualTo("BETTING");
        assertThat((List<?>) created.get("members")).hasSize(3);
        assertThat((List<Map<String, Object>>) blackjack.list(me).get("items"))
                .noneMatch(item -> roomId.equals(item.get("id")));
        assertThatThrownBy(() -> blackjack.join(player(), roomId, null))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("혼자 플레이");

        Map<String, Object> dealt = blackjack.action(me, "bet", 100L, "bet-" + UUID.randomUUID());
        assertThat(dealt.get("phase")).isIn("PLAYING", "COMPLETE");
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_round_bots WHERE round_id=?", Long.class,
                dealt.get("roundId"))).isEqualTo(2L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class,
                me.playerId())).isEqualTo(1L);
        if ("PLAYING".equals(dealt.get("phase"))) {
            List<Map<String, Object>> seats = (List<Map<String, Object>>) dealt.get("members");
            assertThat(seats.stream().filter(seat -> Boolean.TRUE.equals(seat.get("bot"))))
                    .allSatisfy(bot -> {
                        assertThat(bot.get("cardCount")).isInstanceOf(Integer.class);
                        assertThat((List<?>) bot.get("cards")).isEmpty();
                    });
            blackjack.action(me, "stand", null, null);
        }
        Map<String, Object> result = blackjack.state(me);
        assertThat(result.get("phase")).isEqualTo("COMPLETE");
        assertThat((List<Map<String, Object>>) result.get("members"))
                .filteredOn(seat -> Boolean.TRUE.equals(seat.get("bot")))
                .allSatisfy(bot -> assertThat(bot.get("payout")).isNotNull());
    }

    private UUID forceDecisionTimeout(PlayerPrincipal me) {
        Map<String, Object> created = blackjack.create(me, "시간 초과", null);
        UUID roomId = (UUID) created.get("roomId");
        blackjack.action(me, "start", null, null);
        blackjack.action(me, "bet", 100L, "bet-" + UUID.randomUUID());
        db.update("UPDATE casino_blackjack_round_players SET cards='8,9',status='PLAYING' WHERE player_id=? AND round_id=(SELECT id FROM casino_blackjack_rounds WHERE room_id=?)", me.playerId(), roomId);
        db.update("UPDATE casino_blackjack_rounds SET phase='PLAYING',deck_cards='2,3,4',dealer_cards='0,1',turn_player_id=?,deadline_at=now()-interval '1 second' WHERE room_id=?", me.playerId(), roomId);
        db.update("UPDATE casino_blackjack_rooms SET phase='PLAYING' WHERE id=?", roomId);
        return roomId;
    }

    @Test void decisionTimeoutStandsWithAnOpenWindowButForfeitsAndLeavesWhenClosed() {
        PlayerPrincipal open = player();
        UUID openRoom = forceDecisionTimeout(open);
        UUID openWindow = UUID.randomUUID();
        blackjack.state(open, openWindow);
        blackjack.tick();
        assertThat(db.queryForObject("SELECT p.status FROM casino_blackjack_round_players p JOIN casino_blackjack_rounds r ON r.id=p.round_id WHERE r.room_id=? AND p.player_id=?", String.class, openRoom, open.playerId())).isEqualTo("STAND");
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_members WHERE room_id=?", Long.class, openRoom)).isEqualTo(1L);

        PlayerPrincipal closed = player();
        UUID closedRoom = forceDecisionTimeout(closed);
        UUID closedWindow = UUID.randomUUID();
        blackjack.state(closed, closedWindow);
        blackjack.closeWindow(closed, closedWindow);
        blackjack.tick();
        assertThat(db.queryForObject("SELECT p.status FROM casino_blackjack_round_players p JOIN casino_blackjack_rounds r ON r.id=p.round_id WHERE r.room_id=? AND p.player_id=?", String.class, closedRoom, closed.playerId())).isEqualTo("FORFEIT");
        assertThat(db.queryForObject("SELECT p.payout FROM casino_blackjack_round_players p JOIN casino_blackjack_rounds r ON r.id=p.round_id WHERE r.room_id=? AND p.player_id=?", Long.class, closedRoom, closed.playerId())).isEqualTo(0L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_members WHERE room_id=?", Long.class, closedRoom)).isZero();
        assertThat(db.queryForObject("SELECT active FROM casino_blackjack_rooms WHERE id=?", Boolean.class, closedRoom)).isFalse();

        PlayerPrincipal reopened = player();
        UUID reopenedRoom = forceDecisionTimeout(reopened);
        UUID oldWindow = UUID.randomUUID();
        blackjack.state(reopened, oldWindow);
        blackjack.closeWindow(reopened, oldWindow);
        blackjack.state(reopened, UUID.randomUUID());
        blackjack.tick();
        assertThat(db.queryForObject("SELECT p.status FROM casino_blackjack_round_players p JOIN casino_blackjack_rounds r ON r.id=p.round_id WHERE r.room_id=? AND p.player_id=?", String.class, reopenedRoom, reopened.playerId())).isEqualTo("STAND");
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_members WHERE room_id=?", Long.class, reopenedRoom)).isEqualTo(1L);
    }
    private UUID legacyRound(PlayerPrincipal me, String phase, Long wager, String hand, String dealer) {
        db.update("DELETE FROM casino_lounge_wallets WHERE player_id=?",me.playerId());
        UUID room = UUID.randomUUID(), round = UUID.randomUUID();
        db.update("INSERT INTO casino_blackjack_rooms(id,room_name,phase,round_no) VALUES(?,'이전 판',?,1)", room, phase);
        db.update("INSERT INTO casino_blackjack_members(room_id,player_id,seat_no) VALUES(?,?,1)", room, me.playerId());
        db.update("""
                INSERT INTO casino_blackjack_rounds(id,room_id,round_no,phase,currency,deck_cards,dealer_cards,turn_player_id,deadline_at)
                VALUES(?,?,1,?,'COIN','0,1,7',?,?,now()+interval '1 hour')
                """, round, room, phase, dealer, me.playerId());
        db.update("INSERT INTO casino_blackjack_round_players(round_id,player_id,seat_no,wager,cards,status) VALUES(?,?,1,?,?,'PLAYING')",
                round, me.playerId(), wager, hand);
        if (wager != null) db.update("UPDATE players SET coin_balance=coin_balance-? WHERE id=?", wager, me.playerId());
        return round;
    }

    @Test void legacy_coin_round_settles_without_a_chip_wallet_and_retries_do_not_credit_twice() {
        PlayerPrincipal me = player();
        UUID round = legacyRound(me, "PLAYING", 100L, "8,9", "7,8");
        assertThat(blackjack.state(me).get("currency")).isEqualTo("COIN");
        Map<String, Object> result = blackjack.action(me, "stand", null, null);
        assertThat(result.get("coinBalance")).isEqualTo(1100L);
        assertThat(result.get("chipBalance")).isEqualTo(0L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isZero();
        db.update("UPDATE casino_blackjack_rounds SET phase='PLAYING',deadline_at=now()-interval '1 second' WHERE id=?", round);
        db.update("UPDATE casino_blackjack_rooms SET phase='PLAYING' WHERE id=?", result.get("roomId"));
        blackjack.tick();
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(1100L);
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_PRIZE'", Long.class, me.playerId())).isEqualTo(1L);
    }

    @Test void legacy_betting_and_double_use_the_coin_wallet_and_only_draw_and_debit_once() {
        PlayerPrincipal host = player(), me = player();
        UUID round = legacyRound(host, "BETTING", 100L, "", "");
        UUID room = db.queryForObject("SELECT room_id FROM casino_blackjack_rounds WHERE id=?", UUID.class, round);
        db.update("INSERT INTO casino_blackjack_members(room_id,player_id,seat_no) VALUES(?,?,2)", room, me.playerId());
        db.update("INSERT INTO casino_blackjack_round_players(round_id,player_id,seat_no) VALUES(?,?,2)", round, me.playerId());
        blackjack.action(me, "bet", 100L, "old-bet");
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(900L);
        db.update("UPDATE casino_blackjack_round_players SET cards='8,9',status='STAND' WHERE round_id=? AND player_id=?", round, host.playerId());
        db.update("UPDATE casino_blackjack_round_players SET cards='3,4',status='PLAYING' WHERE round_id=? AND player_id=?", round, me.playerId());
        db.update("UPDATE casino_blackjack_rounds SET phase='PLAYING',dealer_cards='7,8',turn_player_id=? WHERE id=?", me.playerId(), round);
        db.update("UPDATE casino_blackjack_rooms SET phase='PLAYING' WHERE id=?", room);
        Map<String, Object> result = blackjack.action(me, "double", null, "old-double");
        assertThat(result.get("coinBalance")).isEqualTo(1200L);
        assertThat(result.get("myWager")).isEqualTo(200L);
        assertThatThrownBy(() -> blackjack.action(me, "double", null, "old-double")).isInstanceOf(ApiProblem.class);
        assertThat(db.queryForObject("SELECT cards FROM casino_blackjack_round_players WHERE round_id=? AND player_id=?", String.class, round, me.playerId())).isEqualTo("3,4,7");
        assertThat(db.queryForObject("SELECT count(*) FROM coin_transactions WHERE player_id=? AND reason_type='CASINO_BET'", Long.class, me.playerId())).isEqualTo(2L);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=?", Long.class, me.playerId())).isZero();
    }

    @Test void the_round_after_legacy_settlement_uses_chips_and_preserves_coins() {
        PlayerPrincipal me = player();
        legacyRound(me, "PLAYING", 100L, "8,9", "7,8");
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,500,CURRENT_DATE)",me.playerId());
        blackjack.action(me, "stand", null, null);
        Map<String, Object> next = blackjack.action(me, "start", null, null);
        assertThat(next.get("currency")).isEqualTo("LOUNGE_CHIP");
        assertThat(next.get("chipBalance")).isEqualTo(500L);
        blackjack.action(me, "bet", 100L, "new-chips");
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(400L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(1100L);
    }

    @Test void legacy_naturals_pay_three_to_two_or_push_when_both_have_blackjack() {
        for (String dealer : List.of("7,8", "12,8")) {
            PlayerPrincipal me = player();
            legacyRound(me, "PLAYING", 100L, "12,8", dealer);
            Map<String, Object> result = blackjack.action(me, "stand", null, null);
            assertThat(result.get("coinBalance")).isEqualTo(dealer.equals("12,8") ? 1000L : 1150L);
            assertThat(result.get("phase")).isEqualTo("COMPLETE");
        }
    }

    @Test void a_legacy_round_cannot_spend_chips_when_its_coin_balance_is_insufficient() {
        PlayerPrincipal host = player(), me = player();
        UUID round = legacyRound(host, "BETTING", 100L, "", "");
        UUID room = db.queryForObject("SELECT room_id FROM casino_blackjack_rounds WHERE id=?", UUID.class, round);
        db.update("INSERT INTO casino_blackjack_members(room_id,player_id,seat_no) VALUES(?,?,2)", room, me.playerId());
        db.update("INSERT INTO casino_blackjack_round_players(round_id,player_id,seat_no) VALUES(?,?,2)", round, me.playerId());
        db.update("UPDATE players SET coin_balance=50 WHERE id=?", me.playerId());
        db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,1000,CURRENT_DATE) ON CONFLICT(player_id) DO UPDATE SET balance=1000", me.playerId());
        assertThatThrownBy(() -> blackjack.action(me, "bet", 100L, "not-chips")).isInstanceOf(ApiProblem.class).hasMessageContaining("벨이 모자랍니다");
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(1000L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(50L);
    }

    @Test void chip_double_debits_once_draws_once_and_settles_into_the_shared_wallet() {
        PlayerPrincipal me = player();
        Map<String, Object> room = blackjack.create(me, "칩 더블", null);
        blackjack.action(me, "start", null, null);
        Map<String, Object> bet = blackjack.action(me, "bet", 100L, "chip-bet");
        UUID round=(UUID) bet.get("roundId");
        db.update("UPDATE casino_blackjack_round_players SET cards='3,4',status='PLAYING' WHERE round_id=?", round);
        db.update("UPDATE casino_blackjack_rounds SET phase='PLAYING',deck_cards='0,1,7',dealer_cards='7,8',turn_player_id=?,deadline_at=now()+interval '1 hour' WHERE id=?", me.playerId(), round);
        db.update("UPDATE casino_blackjack_rooms SET phase='PLAYING' WHERE id=?", room.get("roomId"));
        Map<String, Object> result=blackjack.action(me, "double", null, "chip-double");
        assertThat(result.get("chipBalance")).isEqualTo(1180L);
        assertThat(db.queryForObject("SELECT sum(amount) FROM casino_lounge_ledger WHERE player_id=? AND reason='DEALER_FEE'",Long.class,me.playerId())).isEqualTo(-20L);
        assertThat(result.get("coinBalance")).isEqualTo(1000L);
        assertThat(result.get("myWager")).isEqualTo(200L);
        assertThatThrownBy(() -> blackjack.action(me, "double", null, "chip-double")).isInstanceOf(ApiProblem.class);
        assertThat(db.queryForObject("SELECT cards FROM casino_blackjack_round_players WHERE round_id=? AND player_id=?", String.class, round, me.playerId())).isEqualTo("3,4,7");
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_DOUBLE'", Long.class, me.playerId())).isEqualTo(1L);
    }

    @Test void insufficient_double_preserves_both_wallets_and_the_hand_in_each_currency() {
        for (String currency : List.of("COIN", "LOUNGE_CHIP")) {
            PlayerPrincipal me=player();
            UUID round=legacyRound(me, "PLAYING", 100L, "3,4", "7,8");
            db.update("UPDATE casino_blackjack_rounds SET currency=? WHERE id=?", currency, round);
            db.update("UPDATE players SET coin_balance=? WHERE id=?", currency.equals("COIN") ? 50 : 1000, me.playerId());
            db.update("INSERT INTO casino_lounge_wallets(player_id,balance,last_grant_date) VALUES(?,?,CURRENT_DATE)", me.playerId(), currency.equals("COIN") ? 1000 : 50);
            Map<String,Object> before=blackjack.state(me);
            assertThatThrownBy(() -> blackjack.action(me, "double", null, "insufficient-double")).isInstanceOf(ApiProblem.class).hasMessageContaining("모자랍니다");
            Map<String,Object> after=blackjack.state(me);
            assertThat(after.get("coinBalance")).isEqualTo(before.get("coinBalance"));
            assertThat(after.get("chipBalance")).isEqualTo(before.get("chipBalance"));
            assertThat(after.get("myWager")).isEqualTo(100L);
            assertThat(db.queryForObject("SELECT cards FROM casino_blackjack_round_players WHERE round_id=? AND player_id=?", String.class, round, me.playerId())).isEqualTo("3,4");
        }
    }

    @Test void table_bet_and_exchange_lock_the_player_before_the_shared_wallet() throws Exception {
        PlayerPrincipal me=player();
        blackjack.create(me, "동시 환전", null);
        blackjack.action(me, "start", null, null);
        cashier.exchange(me, new CasinoChipService.ExchangeRequest("BUY",10), "concurrent-exchange-buy");
        var playerLocked=new java.util.concurrent.CountDownLatch(1);
        var releaseExchange=new java.util.concurrent.CountDownLatch(1);
        var exchangePid=new java.util.concurrent.atomic.AtomicInteger();
        var betPid=new java.util.concurrent.atomic.AtomicInteger();
        var tx=new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        try (var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            try {
                var exchange=pool.submit(() -> tx.execute(status -> {
                    exchangePid.set(db.queryForObject("SELECT pg_backend_pid()", Integer.class));
                    db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE", UUID.class, me.playerId());
                    playerLocked.countDown();
                    try {
                        if (!releaseExchange.await(15, java.util.concurrent.TimeUnit.SECONDS)) throw new IllegalStateException("exchange was not released");
                    } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException(e); }
                    return cashier.exchange(me, new CasinoChipService.ExchangeRequest("SELL",10), "concurrent-exchange");
                }));
                assertThat(playerLocked.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                var bet=pool.submit(() -> tx.execute(status -> {
                    betPid.set(db.queryForObject("SELECT pg_backend_pid()", Integer.class));
                    return blackjack.action(me, "bet",100L,"concurrent-table-bet");
                }));
                boolean waiting=false;
                long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
                while (System.nanoTime()<deadline && !waiting) {
                    if (betPid.get()!=0) waiting=Boolean.TRUE.equals(db.queryForObject("SELECT ? = ANY(pg_blocking_pids(?))", Boolean.class,exchangePid.get(),betPid.get()));
                    if (!waiting) Thread.sleep(10);
                }
                assertThat(waiting).as("table bet waits for the exchange player lock").isTrue();
                releaseExchange.countDown();
                exchange.get(10,java.util.concurrent.TimeUnit.SECONDS);
                bet.get(10,java.util.concurrent.TimeUnit.SECONDS);
                assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?",Long.class,me.playerId())).isEqualTo(900L);
                assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?",Long.class,me.playerId())).isEqualTo(1000L);
                assertThat(blackjack.state(me).get("myWager")).isEqualTo(100L);
            } finally { releaseExchange.countDown(); }
        }
    }

    @Test void final_double_waits_for_lower_uuid_before_locking_higher_uuid_wallet() throws Exception {
        PlayerPrincipal first = player(), second = player();
        List<UUID> sorted = db.queryForList("SELECT id FROM players WHERE id IN (?,?) ORDER BY id", UUID.class,
                first.playerId(), second.playerId());
        PlayerPrincipal low = first.playerId().equals(sorted.getFirst()) ? first : second;
        PlayerPrincipal high = low == first ? second : first;
        UUID roomId = (UUID) blackjack.create(low, "잠금 순서 검증", null).get("roomId");
        blackjack.join(high, roomId, null);
        blackjack.action(low, "start", null, null);
        blackjack.action(low, "bet", 100L, "low-bet-" + UUID.randomUUID());
        blackjack.action(high, "bet", 100L, "high-bet-" + UUID.randomUUID());
        blackjack.action(low, "deal", null, null);
        UUID roundId = db.queryForObject("SELECT id FROM casino_blackjack_rounds WHERE room_id=? ORDER BY round_no DESC LIMIT 1", UUID.class, roomId);
        db.update("UPDATE casino_blackjack_round_players SET cards='2,3',status='STAND' WHERE round_id=? AND player_id=?", roundId, low.playerId());
        db.update("UPDATE casino_blackjack_round_players SET cards='4,5',status='PLAYING' WHERE round_id=? AND player_id=?", roundId, high.playerId());
        db.update("UPDATE casino_blackjack_rounds SET phase='PLAYING',turn_player_id=?,dealer_cards='0,1',deck_cards='6,7,8,9',deadline_at=now()+interval '5 minutes' WHERE id=?", high.playerId(), roundId);
        db.update("UPDATE casino_blackjack_rooms SET phase='PLAYING' WHERE id=?", roomId);

        var lowLocked = new java.util.concurrent.CountDownLatch(1);
        var releaseLow = new java.util.concurrent.CountDownLatch(1);
        var actorReady = new java.util.concurrent.CountDownLatch(1);
        var actorPid = new java.util.concurrent.atomic.AtomicInteger();
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var hold = pool.submit(() -> new org.springframework.transaction.support.TransactionTemplate(transactionManager).execute(status -> {
                db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE", UUID.class, low.playerId());
                lowLocked.countDown();
                try { releaseLow.await(10, java.util.concurrent.TimeUnit.SECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new RuntimeException(e); }
                return null;
            }));
            assertThat(lowLocked.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            var actor = pool.submit(() -> new org.springframework.transaction.support.TransactionTemplate(transactionManager).execute(status -> {
                actorPid.set(db.queryForObject("SELECT pg_backend_pid()", Integer.class));
                actorReady.countDown();
                return blackjack.action(high, "double", null, "high-double-" + UUID.randomUUID());
            }));
            assertThat(actorReady.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            boolean waitingOnPlayer = false;
            for (int attempt = 0; attempt < 100; attempt++) {
                waitingOnPlayer = Boolean.TRUE.equals(db.queryForObject("SELECT wait_event_type='Lock' AND query LIKE '%players%FOR UPDATE%' FROM pg_stat_activity WHERE pid=?", Boolean.class, actorPid.get()));
                if (waitingOnPlayer) break;
                Thread.sleep(25);
            }
            assertThat(waitingOnPlayer).as("double waits for the lower UUID player lock").isTrue();
            try {
                new org.springframework.transaction.support.TransactionTemplate(transactionManager).execute(status ->
                        db.queryForObject("SELECT id FROM players WHERE id=? FOR UPDATE NOWAIT", UUID.class, high.playerId()));
            } finally { releaseLow.countDown(); }
            actor.get(10, java.util.concurrent.TimeUnit.SECONDS);
            hold.get(10, java.util.concurrent.TimeUnit.SECONDS);
        }
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_DOUBLE'", Long.class, high.playerId())).isEqualTo(1L);
    }

}
