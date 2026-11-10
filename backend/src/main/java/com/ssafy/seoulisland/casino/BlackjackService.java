package com.ssafy.seoulisland.casino;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;
import com.ssafy.seoulisland.casino.lounge.LoungeService;

/** DB-backed six-seat blackjack. A room lock serializes card draws and turns. */
@Service
public class BlackjackService {
    private static final int MAX_PLAYERS = 6;
    public static final long MIN_WAGER = 10;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final LoungeService lounge;
    private final Island island;
    private final PasswordEncoder encoder;
    private final TransactionTemplate transactions;
    private final boolean enabled;
    private RoomDrain drain;

    public BlackjackService(JdbcClient db, BusinessOperations operations, LoungeService lounge, Island island,
            PasswordEncoder encoder, PlatformTransactionManager transactionManager,
            @Value("${app.casino.enabled:false}") boolean enabled) {
        this.db = db; this.operations = operations; this.lounge = lounge; this.island = island; this.encoder = encoder;
        this.transactions = new TransactionTemplate(transactionManager); this.enabled = enabled;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void drain(RoomDrain value) { drain = value; }


    private List<Map<String, Object>> rows(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).list();
    }
    private Map<String, Object> required(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
                .orElseThrow(() -> new ApiProblem(404, "BLACKJACK_NOT_FOUND", "블랙잭 방을 찾지 못했어요."));
    }
    private static UUID id(Map<String, Object> row, String key) { return (UUID) row.get(key); }
    private static long number(Object value) { return ((Number) value).longValue(); }
    private static ApiProblem conflict(String message) { return new ApiProblem(409, "BLACKJACK_INVALID_ACTION", message); }
    private enum Currency {
        COIN("coinBalance"), LOUNGE_CHIP("chipBalance");
        final String balanceKey;
        Currency(String balanceKey) { this.balanceKey = balanceKey; }
    }
    private static Currency currency(Map<String, Object> round) {
        return round == null ? Currency.LOUNGE_CHIP : Currency.valueOf((String) round.get("currency"));
    }
    private long balance(UUID player, Currency currency) {
        return currency == Currency.COIN
                ? db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single()
                : chipBalance(player);
    }
    private void lockFunds(UUID player, Currency currency) {
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single();
        if (currency == Currency.LOUNGE_CHIP) lockWallet(player);
    }
    private void lockRoundFunds(UUID roundId, Currency currency) {
        List<UUID> owners = db.sql("SELECT player_id FROM casino_blackjack_round_players WHERE round_id=? AND wager IS NOT NULL ORDER BY player_id")
                .param(roundId).query(UUID.class).list();
        for (UUID player : owners) lockFunds(player, currency);
    }
    private long changeFunds(UUID player, UUID round, UUID operation, Currency currency, String reason, long delta) {
        if (currency == Currency.LOUNGE_CHIP) return changeChips(player, operation, reason, delta);
        long after = Math.addExact(balance(player, currency), delta);
        if (after < 0) throw new ApiProblem(422, "INSUFFICIENT_COIN", "기존 판에 사용할 벨이 모자랍니다.");
        db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                .params(after, player).update();
        if (delta > 0) db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type)
                VALUES(?,?,?,?,'CASINO_PRIZE',?,?,'PRIZE_CREDIT')
                """).params(UUID.randomUUID(), player, delta, after, round, operation).update();
        else db.sql("""
                INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                VALUES(?,?,?,?,'CASINO_BET',?,?)
                """).params(UUID.randomUUID(), player, delta, after, round, operation).update();
        return after;
    }
    private static ApiProblem insufficient(Currency currency, boolean doubling) {
        return new ApiProblem(422, currency == Currency.COIN ? "INSUFFICIENT_COIN" : "INSUFFICIENT_CHIPS",
                (doubling ? "더블할 " : "") + (currency == Currency.COIN ? "벨이 모자랍니다." : "카지노 칩이 모자랍니다."));
    }
    private long chipBalance(UUID player) {
        return db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=?")
                .param(player).query(Long.class).optional()
                .orElseThrow(() -> new ApiProblem(409, "LOUNGE_NOT_ENTERED", "먼저 카지노 로비에 입장해 주세요."));
    }
    private void lockWallet(UUID player) {
        db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=? FOR UPDATE")
                .param(player).query(Long.class).optional()
                .orElseThrow(() -> new ApiProblem(409, "LOUNGE_NOT_ENTERED", "먼저 카지노 로비에 입장해 주세요."));
    }
    private long changeChips(UUID player, UUID operation, String reason, long delta) {
        long after = Math.addExact(chipBalance(player), delta);
        if (after < 0) throw new ApiProblem(422, "INSUFFICIENT_CHIPS", "카지노 칩이 모자랍니다.");
        db.sql("UPDATE casino_lounge_wallets SET balance=? WHERE player_id=?").params(after, player).update();
        db.sql("""
                INSERT INTO casino_lounge_ledger(id,player_id,round_id,operation_id,reason,amount,balance_after)
                VALUES(?,?,NULL,?,?,?,?)
                """).params(UUID.randomUUID(), player, operation, reason, delta, after).update();
        return after;
    }
    private static List<Integer> cards(Object value) {
        String encoded = value == null ? "" : value.toString();
        if (encoded.isBlank()) return new ArrayList<>();
        List<Integer> result = new ArrayList<>();
        for (String card : encoded.split(",")) result.add(Integer.parseInt(card));
        return result;
    }
    private static String encode(List<Integer> cards) {
        return String.join(",", cards.stream().map(String::valueOf).toList());
    }
    private void requireInside(PlayerPrincipal me) {
        if (!enabled) throw new ApiProblem(503, "CASINO_DISABLED", "카지노가 잠시 닫혔어요.");
        if (!island.atPokerCasino(me.accountId()))
            throw new ApiProblem(403, "BLACKJACK_TOO_FAR", "카지노 안의 블랙잭 테이블에서 이용해 주세요.");
    }
    private UUID myRoom(UUID player) {
        return rows("SELECT room_id FROM casino_blackjack_members WHERE player_id=?", player).stream()
                .findFirst().map(row -> id(row, "room_id")).orElse(null);
    }
    private Map<String, Object> room(UUID roomId, boolean lock) {
        return required("SELECT * FROM casino_blackjack_rooms WHERE id=?" + (lock ? " FOR UPDATE" : ""), roomId);
    }
    private List<Map<String, Object>> members(UUID roomId) {
        return rows("""
                SELECT m.player_id,m.seat_no,m.join_order,p.nickname FROM casino_blackjack_members m
                JOIN players p ON p.id=m.player_id WHERE m.room_id=? ORDER BY m.join_order
                """, roomId);
    }
    private Map<String, Object> latest(UUID roomId) {
        return rows("SELECT * FROM casino_blackjack_rounds WHERE room_id=? ORDER BY round_no DESC LIMIT 1", roomId)
                .stream().findFirst().orElse(null);
    }
    private List<Map<String, Object>> players(UUID roundId) {
        return rows("SELECT * FROM casino_blackjack_round_players WHERE round_id=? ORDER BY seat_no", roundId);
    }
    private List<Map<String, Object>> bots(UUID roundId) {
        return rows("SELECT * FROM casino_blackjack_round_bots WHERE round_id=? ORDER BY seat_no", roundId);
    }
    private void requireHost(List<Map<String, Object>> members, UUID player) {
        if (members.isEmpty() || !player.equals(id(members.getFirst(), "player_id")))
            throw conflict("방장만 시작할 수 있어요.");
    }
    private static boolean active(Map<String, Object> player) {
        return player.get("wager") != null && "PLAYING".equals(player.get("status"));
    }

    private Map<String, Object> view(UUID viewer, Map<String, Object> room) {
        UUID roomId = id(room, "id");
        List<Map<String, Object>> members = members(roomId);
        Map<String, Object> round = latest(roomId);
        List<Map<String, Object>> participants = round == null ? List.of() : players(id(round, "id"));
        Map<UUID, Map<String, Object>> byPlayer = new HashMap<>();
        for (Map<String, Object> p : participants) byPlayer.put(id(p, "player_id"), p);
        boolean complete = "COMPLETE".equals(room.get("phase"));
        List<Map<String, Object>> seats = new ArrayList<>();
        for (Map<String, Object> member : members) {
            UUID player = id(member, "player_id");
            Map<String, Object> hand = byPlayer.get(player);
            List<Integer> handCards = hand == null ? List.of() : cards(hand.get("cards"));
            Map<String, Object> seat = new LinkedHashMap<>();
            seat.put("playerId", player); seat.put("nickname", member.get("nickname"));
            seat.put("seatNo", member.get("seat_no"));
            seat.put("host", !members.isEmpty() && player.equals(id(members.getFirst(), "player_id")));
            seat.put("playing", hand != null); seat.put("wager", hand == null ? null : hand.get("wager"));
            seat.put("status", hand == null ? "NEXT" : hand.get("status"));
            seat.put("cardCount", handCards.size());
            seat.put("cards", player.equals(viewer) || complete ? handCards : List.of());
            seat.put("total", player.equals(viewer) || complete || handCards.isEmpty() ?
                    (handCards.isEmpty() ? null : BlackjackRules.value(handCards)) : null);
            seat.put("payout", complete && hand != null ? hand.get("payout") : null);
            if(complete && hand != null && hand.get("wager") != null && hand.get("payout") != null){
                long gross="FORFEIT".equals(hand.get("status"))?0:BlackjackRules.payout(handCards,cards(round.get("dealer_cards")),number(hand.get("wager")));
                seat.put("dealerFee",Math.max(0,gross-number(hand.get("payout"))));
            }
            seats.add(seat);
        }
        if (round != null) for (Map<String, Object> bot : bots(id(round, "id"))) {
            List<Integer> handCards = cards(bot.get("cards"));
            Map<String, Object> seat = new LinkedHashMap<>();
            seat.put("playerId", "bot-" + bot.get("seat_no"));
            seat.put("nickname", bot.get("nickname"));
            seat.put("seatNo", bot.get("seat_no"));
            seat.put("bot", true); seat.put("host", false); seat.put("playing", true);
            seat.put("wager", bot.get("wager")); seat.put("status", bot.get("status"));
            seat.put("cardCount", handCards.size());
            seat.put("cards", complete ? handCards : List.of());
            seat.put("total", complete && !handCards.isEmpty() ? BlackjackRules.value(handCards) : null);
            seat.put("payout", complete ? bot.get("payout") : null);
            seats.add(seat);
        }
        Map<String, Object> mine = byPlayer.get(viewer);
        List<Integer> dealer = round == null ? List.of() : cards(round.get("dealer_cards"));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("roomId", roomId); result.put("roomName", room.get("room_name"));
        result.put("solo", room.get("solo"));
        result.put("phase", room.get("phase")); result.put("roundNo", number(room.get("round_no")));
        result.put("roundId", round == null ? null : round.get("id"));
        result.put("deadlineAt", round == null ? null : round.get("deadline_at"));
        result.put("members", seats);
        result.put("me", viewer);
        result.put("host", !members.isEmpty() && viewer.equals(id(members.getFirst(), "player_id")));
        result.put("playing", mine != null);
        result.put("myWager", mine == null ? null : mine.get("wager"));
        result.put("myStatus", mine == null ? null : mine.get("status"));
        result.put("turnPlayerId", round == null ? null : round.get("turn_player_id"));
        result.put("dealerCards", complete ? dealer : dealer.isEmpty() ? List.of() : List.of(dealer.getFirst()));
        result.put("dealerCardCount", dealer.size());
        result.put("dealerTotal", complete && !dealer.isEmpty() ? BlackjackRules.value(dealer) : null);
        result.put("currency", currency(round).name());
        result.put("minWager", MIN_WAGER);
        result.put("coinBalance", balance(viewer, Currency.COIN));
        result.put("chipBalance", db.sql("SELECT balance FROM casino_lounge_wallets WHERE player_id=?")
                .param(viewer).query(Long.class).optional().orElse(0L));
        return result;
    }

    @Transactional
    public Map<String, Object> state(PlayerPrincipal me) {
        return state(me, null);
    }

    @Transactional
    public Map<String, Object> state(PlayerPrincipal me, UUID windowId) {
        requireInside(me);
        UUID roomId = myRoom(me.playerId());
        if (roomId == null) return null;
        if (windowId == null) db.sql("""
                UPDATE casino_blackjack_members SET window_seen_at=now()
                WHERE room_id=? AND player_id=? AND window_id IS NULL
                """).params(roomId, me.playerId()).update();
        else db.sql("""
                UPDATE casino_blackjack_members SET window_id=?,window_open=true,window_seen_at=now()
                WHERE room_id=? AND player_id=? AND (window_id IS DISTINCT FROM ? OR window_open=true)
                """).params(windowId, roomId, me.playerId(), windowId).update();
        return view(me.playerId(), room(roomId, false));
    }

    @Transactional
    public void closeWindow(PlayerPrincipal me, UUID windowId) {
        if (windowId == null) return;
        db.sql("UPDATE casino_blackjack_members SET window_open=false WHERE player_id=? AND window_id=?")
                .params(me.playerId(), windowId).update();
    }

    private boolean windowOpen(UUID roomId, UUID player) {
        return db.sql("""
                SELECT window_open AND window_seen_at>now()-interval '5 seconds'
                FROM casino_blackjack_members WHERE room_id=? AND player_id=?
                """).params(roomId, player).query(Boolean.class).optional().orElse(false);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(PlayerPrincipal me) {
        requireInside(me);
        List<Map<String, Object>> items = rows("""
                SELECT r.id,r.room_name AS name,r.phase,r.round_no,
                       (r.password_hash IS NOT NULL) AS has_password,count(m.player_id) AS member_count
                FROM casino_blackjack_rooms r LEFT JOIN casino_blackjack_members m ON m.room_id=r.id
                WHERE r.active=true AND r.solo=false GROUP BY r.id
                ORDER BY (r.password_hash IS NOT NULL) ASC,count(m.player_id) DESC,r.created_at ASC
                """).stream().map(row -> Map.<String, Object>of(
                    "id", row.get("id"), "name", row.get("name"), "phase", row.get("phase"),
                    "roundNo", row.get("round_no"), "hasPassword", row.get("has_password"),
                    "count", row.get("member_count"))).toList();
        return Map.of("items", items);
    }

    @Transactional
    public Map<String, Object> create(PlayerPrincipal me, String name, String password) {
        return create(me, name, password, false);
    }

    @Transactional
    public Map<String, Object> create(PlayerPrincipal me, String name, String password, boolean solo) {
        requireInside(me);
        lounge.enter(me, "blackjack-table-entry");
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(me.playerId()).query(UUID.class).single();
        UUID current = myRoom(me.playerId());
        if (current != null) return view(me.playerId(), room(current, false));
        if (drain != null) drain.refuseIfDraining();
        String title = solo ? "AI와 혼자 하는 블랙잭" : name == null || name.isBlank() ? me.nickname() + "의 블랙잭" : name.strip();
        if (title.isBlank() || title.codePointCount(0, title.length()) > 30)
            throw new ApiProblem(400, "BLACKJACK_INVALID_NAME", "방 이름은 1~30자로 입력해 주세요.");
        if (password != null && (password.length() < 4 || password.length() > 30))
            throw new ApiProblem(400, "BLACKJACK_INVALID_PASSWORD", "비밀번호는 4~30자로 입력해 주세요.");
        long count = db.sql("SELECT count(*) FROM casino_blackjack_rooms WHERE active=true").query(Long.class).single();
        if (count >= 40) throw conflict("블랙잭 방이 많아요. 잠시 뒤 다시 시도해 주세요.");
        UUID roomId = UUID.randomUUID();
        db.sql("INSERT INTO casino_blackjack_rooms(id,room_name,password_hash,solo) VALUES(?,?,?,?)")
                .params(roomId, title, solo || password == null ? null : encoder.encode(password), solo).update();
        db.sql("INSERT INTO casino_blackjack_members(room_id,player_id,seat_no) VALUES(?,?,1)")
                .params(roomId, me.playerId()).update();
        if (solo) startRound(roomId, 1, true);
        return view(me.playerId(), room(roomId, false));
    }

    @Transactional
    public Map<String, Object> join(PlayerPrincipal me, UUID roomId, String password) {
        requireInside(me);
        lounge.enter(me, "blackjack-table-entry");
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(me.playerId()).query(UUID.class).single();
        UUID current = myRoom(me.playerId());
        if (current != null) {
            if (!current.equals(roomId)) throw conflict("먼저 참여 중인 방에서 나와 주세요.");
            return view(me.playerId(), room(current, false));
        }
        if (drain != null) drain.refuseIfDraining();
        Map<String, Object> room = room(roomId, true);
        if (!Boolean.TRUE.equals(room.get("active"))) throw conflict("종료된 블랙잭 방이에요.");
        if (Boolean.TRUE.equals(room.get("solo"))) throw conflict("혼자 플레이 방에는 참가할 수 없어요.");
        String hash = (String) room.get("password_hash");
        if (hash != null && (password == null || !encoder.matches(password, hash)))
            throw new ApiProblem(403, "BLACKJACK_PASSWORD", "방 비밀번호가 맞지 않아요.");
        List<Map<String, Object>> members = members(roomId);
        if (members.size() >= MAX_PLAYERS) throw conflict("블랙잭 방은 최대 6명까지예요.");
        int seat = 1;
        while (seat <= MAX_PLAYERS) {
            int candidate = seat;
            if (members.stream().noneMatch(m -> number(m.get("seat_no")) == candidate)) break;
            seat++;
        }
        db.sql("INSERT INTO casino_blackjack_members(room_id,player_id,seat_no) VALUES(?,?,?)")
                .params(roomId, me.playerId(), seat).update();
        return view(me.playerId(), room);
    }

    @Transactional
    public void leave(PlayerPrincipal me) {
        UUID roomId = myRoom(me.playerId());
        if (roomId == null) return;
        Map<String, Object> room = room(roomId, true);
        Map<String, Object> round = latest(roomId);
        db.sql("DELETE FROM casino_blackjack_members WHERE room_id=? AND player_id=?")
                .params(roomId, me.playerId()).update();
        if (round != null && "PLAYING".equals(room.get("phase"))) {
            db.sql("UPDATE casino_blackjack_round_players SET status='STAND' WHERE round_id=? AND player_id=? AND status='PLAYING'")
                    .params(id(round, "id"), me.playerId()).update();
            if (me.playerId().equals(round.get("turn_player_id"))) advance(room, round);
        }
        if (members(roomId).isEmpty()) db.sql("UPDATE casino_blackjack_rooms SET active=false,updated_at=now() WHERE id=?")
                .param(roomId).update();
    }

    @Transactional
    public Map<String, Object> action(PlayerPrincipal me, String kind, Long amount, String key) {
        requireInside(me);
        UUID roomId = myRoom(me.playerId());
        if (roomId == null) throw conflict("먼저 블랙잭 방에 들어와 주세요.");
        Map<String, Object> room = room(roomId, true);
        List<Map<String, Object>> members = members(roomId);
        if (members.stream().noneMatch(m -> me.playerId().equals(id(m, "player_id")))) throw conflict("방에 참가해 주세요.");
        String phase = (String) room.get("phase");
        switch (kind == null ? "" : kind) {
            case "start" -> {
                if (drain != null) drain.refuseIfDraining();
                if (!"START".equals(phase) && !"COMPLETE".equals(phase)) throw conflict("이미 판이 진행 중이에요.");
                requireHost(members, me.playerId());
                startRound(roomId, number(room.get("round_no")) + 1, Boolean.TRUE.equals(room.get("solo")));
            }
            case "bet" -> bet(me.playerId(), roomId, amount, key, phase);
            case "deal" -> {
                if (!"BETTING".equals(phase)) throw conflict("지금은 카드를 나눌 수 없어요.");
                requireHost(members, me.playerId());
                Map<String, Object> round = latest(roomId);
                if (players(id(round, "id")).stream().anyMatch(p -> p.get("wager") == null))
                    throw conflict("모든 참가자가 베팅하거나 제한 시간이 끝나야 해요.");
                deal(room, round);
            }
            case "hit", "stand", "double" -> play(room, me.playerId(), kind, key, phase);
            default -> throw new ApiProblem(400, "BLACKJACK_INVALID_ACTION", "알 수 없는 블랙잭 동작이에요.");
        }
        return view(me.playerId(), room(roomId, false));
    }

    private void startRound(UUID roomId, long number, boolean solo) {
        UUID roundId = UUID.randomUUID();
        db.sql("""
                INSERT INTO casino_blackjack_rounds(id,room_id,round_no,deadline_at)
                VALUES(?,?,?,now()+interval '30 seconds')
                """).params(roundId, roomId, number).update();
        db.sql("""
                INSERT INTO casino_blackjack_round_players(round_id,player_id,seat_no)
                SELECT ?,player_id,seat_no FROM casino_blackjack_members WHERE room_id=?
                """).params(roundId, roomId).update();
        if (solo) {
            db.sql("""
                    INSERT INTO casino_blackjack_round_bots(round_id,seat_no,nickname,wager)
                    VALUES (?,2,'AI 민트',100),(?,3,'AI 구름',100)
                    """).params(roundId, roundId).update();
        }
        db.sql("UPDATE casino_blackjack_rooms SET phase='BETTING',round_no=?,updated_at=now() WHERE id=?")
                .params(number, roomId).update();
    }

    private void bet(UUID player, UUID roomId, Long amount, String key, String phase) {
        if (!"BETTING".equals(phase)) throw conflict("지금은 베팅할 수 없어요.");
        if (amount == null || amount < MIN_WAGER || amount > Long.MAX_VALUE / 5)
            throw new ApiProblem(400, "BLACKJACK_INVALID_WAGER", "베팅은 " + MIN_WAGER + "칩 이상이며 배당을 계산할 수 있는 정수 범위여야 해요.",
                    Map.of("minWager", MIN_WAGER));
        if (key == null || key.isBlank()) throw new ApiProblem(400, "INVALID_IDEMPOTENCY_KEY", "베팅 요청 키가 필요해요.");
        Map<String, Object> round = latest(roomId);
        UUID roundId = id(round, "id");
        if (rows("SELECT 1 FROM casino_blackjack_rounds WHERE id=? AND deadline_at>now()", roundId).isEmpty())
            throw conflict("베팅 시간이 끝났어요.");
        Map<String, Object> entry = rows("SELECT * FROM casino_blackjack_round_players WHERE round_id=? AND player_id=?", roundId, player)
                .stream().findFirst().orElseThrow(() -> conflict("이번 판은 이미 시작했어요. 다음 판부터 참여할 수 있어요."));
        if (entry.get("wager") != null) throw conflict("이번 판에는 이미 베팅했어요.");
        Currency currency = currency(round);
        lockFunds(player, currency);
        operations.execute(player, "BLACKJACK_BET", key, roundId + ":" + amount, 200, operation -> {
            if (!rows("SELECT wager FROM casino_blackjack_round_players WHERE round_id=? AND player_id=? AND wager IS NOT NULL", roundId, player).isEmpty())
                throw conflict("이번 판에는 이미 베팅했어요.");
            long balance = balance(player, currency);
            if (balance < amount) throw insufficient(currency, false);
            if (balance > Long.MAX_VALUE - 3 * amount)
                throw new ApiProblem(400, "BLACKJACK_INVALID_WAGER", "당첨금이 잔액 저장 범위를 넘지 않게 베팅해 주세요.");
            long after = changeFunds(player, roundId, operation, currency, "BLACKJACK_BET", -amount);
            db.sql("UPDATE casino_blackjack_round_players SET wager=?,bet_operation_id=? WHERE round_id=? AND player_id=?")
                    .params(amount, operation, roundId, player).update();
            return Map.of(currency.balanceKey, after);
        });
        Map<String, Object> room = room(roomId, false);
        if (Boolean.TRUE.equals(room.get("solo"))) deal(room, latest(roomId));
    }

    private void deal(Map<String, Object> room, Map<String, Object> round) {
        UUID roundId = id(round, "id");
        List<Integer> deck = new ArrayList<>();
        for (int shoe = 0; shoe < 6; shoe++) for (int card = 0; card < 52; card++) deck.add(card);
        Collections.shuffle(deck, RANDOM);
        List<Map<String, Object>> participants = players(roundId).stream().filter(p -> p.get("wager") != null).toList();
        List<Integer> dealer = new ArrayList<>();
        dealer.add(deck.removeLast()); dealer.add(deck.removeLast());
        for (Map<String, Object> p : participants) {
            List<Integer> hand = List.of(deck.removeLast(), deck.removeLast());
            String status = BlackjackRules.natural(hand) ? "BLACKJACK" : "PLAYING";
            if (members(id(room, "id")).stream().noneMatch(m -> id(m, "player_id").equals(id(p, "player_id")))) status = "STAND";
            db.sql("UPDATE casino_blackjack_round_players SET cards=?,status=? WHERE round_id=? AND player_id=?")
                    .params(encode(hand), status, roundId, id(p, "player_id")).update();
        }
        for (Map<String, Object> bot : bots(roundId)) {
            List<Integer> hand = new ArrayList<>(List.of(deck.removeLast(), deck.removeLast()));
            String status = BlackjackRules.natural(hand) ? "BLACKJACK" : "STAND";
            if (!"BLACKJACK".equals(status)) {
                while (BlackjackRules.value(hand) < 17) hand.add(deck.removeLast());
                if (BlackjackRules.value(hand) > 21) status = "BUST";
            }
            db.sql("UPDATE casino_blackjack_round_bots SET cards=?,status=? WHERE round_id=? AND seat_no=?")
                    .params(encode(hand), status, roundId, bot.get("seat_no")).update();
        }
        db.sql("""
                UPDATE casino_blackjack_rounds SET phase='PLAYING',deck_cards=?,dealer_cards=?,deadline_at=now()+interval '25 seconds'
                WHERE id=?
                """).params(encode(deck), encode(dealer), roundId).update();
        db.sql("UPDATE casino_blackjack_rooms SET phase='PLAYING',updated_at=now() WHERE id=?")
                .param(id(room, "id")).update();
        advance(room, required("SELECT * FROM casino_blackjack_rounds WHERE id=?", roundId));
    }

    private void play(Map<String, Object> room, UUID player, String kind, String key, String phase) {
        if (!"PLAYING".equals(phase)) throw conflict("지금은 카드를 선택할 수 없어요.");
        Map<String, Object> round = latest(id(room, "id"));
        if (!player.equals(round.get("turn_player_id"))) throw conflict("지금은 내 차례가 아니에요.");
        if (rows("SELECT 1 FROM casino_blackjack_rounds WHERE id=? AND deadline_at>now()", id(round, "id")).isEmpty())
            throw conflict("선택 시간이 끝났어요.");
        Map<String, Object> p = required("SELECT * FROM casino_blackjack_round_players WHERE round_id=? AND player_id=?",
                id(round, "id"), player);
        if (!active(p)) throw conflict("이번 판은 이미 마쳤어요.");
        List<Integer> hand = cards(p.get("cards"));
        if ("double".equals(kind)) {
            if (hand.size() != 2 || BlackjackRules.natural(hand)) throw conflict("처음 두 장에서만 더블할 수 있어요.");
            if (key == null || key.isBlank()) throw new ApiProblem(400, "INVALID_IDEMPOTENCY_KEY", "더블 요청 키가 필요해요.");
            long wager = number(p.get("wager"));
            Currency currency = currency(round);
            lockRoundFunds(id(round, "id"), currency);
            operations.execute(player, "BLACKJACK_DOUBLE", key, id(round, "id") + ":" + wager, 200, operation -> {
                long balance = balance(player, currency);
                if (balance < wager) throw insufficient(currency, true);
                long after = changeFunds(player, id(round, "id"), operation, currency, "BLACKJACK_DOUBLE", -wager);
                db.sql("UPDATE casino_blackjack_round_players SET wager=wager*2 WHERE round_id=? AND player_id=?")
                        .params(id(round, "id"), player).update();
                return Map.of(currency.balanceKey, after);
            });
        }
        if (!"stand".equals(kind)) {
            List<Integer> deck = cards(round.get("deck_cards"));
            hand.add(deck.removeLast());
            db.sql("UPDATE casino_blackjack_rounds SET deck_cards=? WHERE id=?")
                    .params(encode(deck), id(round, "id")).update();
        }
        String status = "stand".equals(kind) || "double".equals(kind) || BlackjackRules.value(hand) >= 21
                ? BlackjackRules.value(hand) > 21 ? "BUST" : "STAND" : "PLAYING";
        db.sql("UPDATE casino_blackjack_round_players SET cards=?,status=? WHERE round_id=? AND player_id=?")
                .params(encode(hand), status, id(round, "id"), player).update();
        if (!"PLAYING".equals(status)) advance(room, required("SELECT * FROM casino_blackjack_rounds WHERE id=?", id(round, "id")));
        else db.sql("UPDATE casino_blackjack_rounds SET deadline_at=now()+interval '25 seconds' WHERE id=?")
                .param(id(round, "id")).update();
    }

    private void advance(Map<String, Object> room, Map<String, Object> round) {
        UUID roundId = id(round, "id");
        UUID current = (UUID) round.get("turn_player_id");
        List<Map<String, Object>> participants = players(roundId);
        int currentSeat = participants.stream().filter(p -> current != null && current.equals(id(p, "player_id")))
                .mapToInt(p -> ((Number) p.get("seat_no")).intValue()).findFirst().orElse(0);
        Map<String, Object> next = participants.stream().filter(BlackjackService::active)
                .filter(p -> number(p.get("seat_no")) > currentSeat).findFirst().orElse(null);
        if (next != null) {
            db.sql("UPDATE casino_blackjack_rounds SET turn_player_id=?,deadline_at=now()+interval '25 seconds' WHERE id=?")
                    .params(id(next, "player_id"), roundId).update();
        } else settle(room, round);
    }

    private void settle(Map<String, Object> room, Map<String, Object> round) {
        UUID roundId = id(round, "id");
        List<Integer> dealer = cards(round.get("dealer_cards"));
        List<Integer> deck = cards(round.get("deck_cards"));
        List<Map<String, Object>> participants = players(roundId).stream().filter(p -> p.get("wager") != null).toList();
        Currency roundCurrency = currency(round);
        lockRoundFunds(roundId, roundCurrency);
        boolean needsDealer = participants.stream().anyMatch(p -> !"FORFEIT".equals(p.get("status")) && BlackjackRules.value(cards(p.get("cards"))) <= 21
                && !BlackjackRules.natural(cards(p.get("cards"))))
                || bots(roundId).stream().anyMatch(bot -> BlackjackRules.value(cards(bot.get("cards"))) <= 21
                && !BlackjackRules.natural(cards(bot.get("cards"))));
        if (needsDealer && !BlackjackRules.natural(dealer))
            while (BlackjackRules.dealerHits(dealer)) dealer.add(deck.removeLast());
        db.sql("UPDATE casino_blackjack_rounds SET deck_cards=?,dealer_cards=? WHERE id=?")
                .params(encode(deck), encode(dealer), roundId).update();
        for (Map<String, Object> p : participants) {
            UUID player = id(p, "player_id");
            long wager = number(p.get("wager"));
            long gross = "FORFEIT".equals(p.get("status")) ? 0 : BlackjackRules.payout(cards(p.get("cards")), dealer, wager);
            // Persisted legacy coin rounds finish with the odds they started with.
            long fee = roundCurrency==Currency.LOUNGE_CHIP ? CasinoDealerFee.amount(wager,gross) : 0;
            long payout = gross-fee;
            Currency currency = roundCurrency;
            operations.execute(player, "BLACKJACK_SETTLEMENT", "round:" + roundId, roundId.toString(), 200, operation -> {
                long balance = balance(player, currency);
                long after = Math.addExact(balance, payout);
                if (payout > 0) {
                    changeFunds(player, roundId, operation, currency, "BLACKJACK_PAYOUT", currency==Currency.LOUNGE_CHIP?gross:payout);
                    if(currency==Currency.LOUNGE_CHIP && fee>0)changeChips(player,operation,"DEALER_FEE",-fee);
                }
                db.sql("""
                        UPDATE casino_blackjack_round_players SET payout=?,settlement_operation_id=?,settled_at=now()
                        WHERE round_id=? AND player_id=?
                        """).params(payout, operation, roundId, player).update();
                return Map.of("payout", payout, currency.balanceKey, after);
            });
        }
        for (Map<String, Object> bot : bots(roundId)) {
            long wager = number(bot.get("wager"));
            long gross = BlackjackRules.payout(cards(bot.get("cards")), dealer,wager);
            long payout = roundCurrency==Currency.LOUNGE_CHIP ? CasinoDealerFee.payout(wager,gross) : gross;
            db.sql("UPDATE casino_blackjack_round_bots SET payout=? WHERE round_id=? AND seat_no=?")
                    .params(payout, roundId, bot.get("seat_no")).update();
        }
        db.sql("UPDATE casino_blackjack_rounds SET phase='COMPLETE',turn_player_id=NULL,completed_at=now() WHERE id=?")
                .param(roundId).update();
        db.sql("UPDATE casino_blackjack_rooms SET phase='COMPLETE',updated_at=now() WHERE id=?")
                .param(id(room, "id")).update();
    }

    /** Timeouts continue on the server even when all game windows are closed. */

    /** 카지노 판 진행(DB)은 main 노드에서만. arena · racing 노드는 건너뜀. new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    // DB 를 읽고 쓰는 판 진행이라 게임 tick 풀이 아니라 일반 작업 풀(taskScheduler)에서 돈다 (TickDbGuard 경고 원인, 1번 추가할 일 3)
    @Scheduled(fixedDelayString = "${app.casino.blackjack-tick-ms:1000}")
    public void tick() {
        if (!enabled || (mainJobGate != null && !mainJobGate.enabled())) return; // DB 판 진행은 main 노드만 (1번 작업)
        List<UUID> due = db.sql("""
                SELECT room_id FROM casino_blackjack_rounds
                WHERE phase IN ('BETTING','PLAYING') AND deadline_at<=now()
                """).query(UUID.class).list();
        for (UUID roomId : due) transactions.executeWithoutResult(status -> {
            Map<String, Object> room = room(roomId, true);
            Map<String, Object> round = latest(roomId);
            if (round == null || rows("SELECT 1 FROM casino_blackjack_rounds WHERE id=? AND deadline_at<=now()", id(round, "id")).isEmpty()) return;
            if ("BETTING".equals(room.get("phase"))) deal(room, round);
            else if ("PLAYING".equals(room.get("phase"))) {
                UUID turn = (UUID) round.get("turn_player_id");
                if (turn != null) db.sql("UPDATE casino_blackjack_round_players SET status=? WHERE round_id=? AND player_id=? AND status='PLAYING'")
                        .params(windowOpen(roomId, turn) ? "STAND" : "FORFEIT", id(round, "id"), turn).update();
                advance(room, round);
            }
        });
        List<UUID> closedRooms = db.sql("""
                SELECT DISTINCT r.id FROM casino_blackjack_rooms r
                JOIN casino_blackjack_members m ON m.room_id=r.id
                WHERE r.active=true AND r.phase IN ('START','COMPLETE')
                  AND (m.window_open=false OR m.window_seen_at<=now()-interval '5 seconds')
                """).query(UUID.class).list();
        for (UUID roomId : closedRooms) transactions.executeWithoutResult(status -> {
            Map<String, Object> room = room(roomId, true);
            if (!Boolean.TRUE.equals(room.get("active")) || !List.of("START", "COMPLETE").contains(room.get("phase"))) return;
            db.sql("""
                    DELETE FROM casino_blackjack_members WHERE room_id=?
                      AND (window_open=false OR window_seen_at<=now()-interval '5 seconds')
                    """).param(roomId).update();
            if (members(roomId).isEmpty()) db.sql("UPDATE casino_blackjack_rooms SET active=false,updated_at=now() WHERE id=?")
                    .param(roomId).update();
        });
    }
}
