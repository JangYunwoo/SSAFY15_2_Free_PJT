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

@SpringBootTest(properties = {"app.casino.enabled=true", "app.casino.lounge.initial-grant=1000"})
@ActiveProfiles("test")
@ContextConfiguration(initializers = PostgresInitializer.class)
class BlackjackServiceTest {
    @Autowired BlackjackService blackjack;
    @Autowired JdbcTemplate db;
    @MockitoBean Island island;

    private PlayerPrincipal player() {
        UUID account = UUID.randomUUID(), player = UUID.randomUUID();
        db.update("INSERT INTO accounts(id,role,status) VALUES (?,'USER','ACTIVE')", account);
        db.update("INSERT INTO players(id,account_id,nickname,coin_balance) VALUES (?,?,?,1000)",
                player, account, "b" + player.toString().substring(0, 8));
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
        assertThat(payout).isIn(0L, 100L, 200L, 250L);
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId()))
                .isEqualTo(900L + payout);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_blackjack_round_players WHERE player_id=? AND settled_at IS NOT NULL", Long.class, me.playerId()))
                .isEqualTo(1L);
        assertThat(db.queryForObject("SELECT coin_balance FROM players WHERE id=?", Long.class, me.playerId())).isEqualTo(1000L);
        assertThat(result.get("chipBalance")).isEqualTo(900L + payout);
        assertThat(db.queryForObject("SELECT count(*) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_BET'", Long.class, me.playerId())).isEqualTo(1L);
        long credited = db.queryForObject("SELECT coalesce(sum(amount),0) FROM casino_lounge_ledger WHERE player_id=? AND reason='BLACKJACK_PAYOUT'", Long.class, me.playerId());
        assertThat(credited).isEqualTo(payout);
        blackjack.state(me);
        assertThat(db.queryForObject("SELECT balance FROM casino_lounge_wallets WHERE player_id=?", Long.class, me.playerId())).isEqualTo(900L + payout);
    }

    @Test void insufficient_chips_and_duplicate_bet_do_not_change_the_shared_wallet() {
        PlayerPrincipal me = player();
        blackjack.create(me, "칩 테스트", null);
        blackjack.action(me, "start", null, null);
        assertThatThrownBy(() -> blackjack.action(me, "bet", 1001L, "too-much"))
                .isInstanceOf(ApiProblem.class).hasMessageContaining("칩이 모자랍니다");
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
}
