package com.ssafy.seoulisland.casino.roulette;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import com.ssafy.seoulisland.casino.CasinoWallet;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

@Service
public class RouletteWheelService {
    static final int MAX_WAGER = Integer.MAX_VALUE / 20;
    private static final long INITIAL_BETTING_SECONDS = 15;
    private static final long BETTING_SECONDS = 15;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final Island island;
    private final CasinoWallet wallet;
    private final BusinessOperations operations;
    private final TransactionTemplate transactions;
    private final boolean enabled;
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    record Round(UUID id, long number, Instant closes, Instant result, Instant next,
            Integer segment, Integer multiplier, Instant settled) {
        String phase(Instant now) {
            if (now.isBefore(closes)) return "BETTING";
            if (now.isBefore(result)) return "SPINNING";
            return "RESULT";
        }
    }

    public RouletteWheelService(JdbcClient db, Island island, FarmInventory inventory,
            BusinessOperations operations, PlatformTransactionManager manager,
            @Value("${app.casino.enabled:false}") boolean enabled) {
        this.db = db;
        this.island = island;
        this.wallet = new CasinoWallet(db);
        this.operations = operations;
        this.transactions = new TransactionTemplate(manager);
        this.enabled = enabled;
    }

    @Transactional
    public Map<String, Object> presence(PlayerPrincipal me) {
        requireInside(me);
        Instant now = lock();
        db.sql("DELETE FROM casino_roulette_presence WHERE expires_at<=?").param(Timestamp.from(now)).update();
        boolean wasEmpty = occupants() == 0;
        Round pending = latest();
        if (pending != null && !now.isBefore(pending.result()) && pending.settled() == null) {
            var owners = db.sql("""
                    SELECT player_id FROM casino_roulette_wheel_bets WHERE round_id=?
                    UNION SELECT CAST(? AS uuid) AS player_id
                    ORDER BY player_id
                    """).params(pending.id(), me.playerId()).query(UUID.class).list();
            for (UUID player : owners) lockPlayer(player);
        } else lockPlayer(me.playerId());
        advance(now, wasEmpty);
        db.sql("""
                INSERT INTO casino_roulette_presence(player_id,expires_at) VALUES(?,?)
                ON CONFLICT(player_id) DO UPDATE SET expires_at=EXCLUDED.expires_at
                """).params(me.playerId(), Timestamp.from(now.plusSeconds(15))).update();
        if (wasEmpty) advance(now, true);
        return view(me.playerId(), now);
    }

    @Transactional
    public Map<String, Object> state(PlayerPrincipal me) {
        requireInside(me);
        Instant now = lock();
        advance(now);
        return view(me.playerId(), now);
    }

    @Transactional
    public Map<String, Object> leave(PlayerPrincipal me) {
        Instant now = lock();
        db.sql("DELETE FROM casino_roulette_presence WHERE player_id=?").param(me.playerId()).update();
        advance(now);
        return Map.of("ok", true);
    }

    @Transactional
    public Map<String, Object> seat(PlayerPrincipal me, Integer seat) {
        requireInside(me);
        if (seat != null && (seat < 1 || seat > 9)) throw problem(400, "INVALID_SEAT", "좌석은 1~9번이에요.");
        Instant now = lock();
        advance(now);
        requirePresent(me.playerId());
        if (seat != null && db.sql("SELECT count(*) FROM casino_roulette_presence WHERE seat_no=? AND player_id<>?")
                .params(seat, me.playerId()).query(Long.class).single() > 0)
            throw problem(409, "SEAT_TAKEN", "다른 주민이 앉아 있어요.");
        db.sql("UPDATE casino_roulette_presence SET seat_no=?,expires_at=? WHERE player_id=?")
                .params(seat, Timestamp.from(now.plusSeconds(15)), me.playerId()).update();
        return view(me.playerId(), now);
    }

    @Transactional
    public Map<String, Object> bet(PlayerPrincipal me, UUID roundId, Long amount, String key) {
        requireInside(me);
        if (roundId == null || amount == null || amount < 1 || amount > MAX_WAGER)
            throw problem(400, "INVALID_WAGER", "베팅할 칩 수를 안전한 양의 정수로 입력해 주세요.");
        Instant now = lock();
        lockPlayer(me.playerId());
        operations.execute(me.playerId(), "ROULETTE_WHEEL_BET", key, roundId + ":" + amount, 200, operation -> {
            Instant acceptedAt = databaseNow();
            Round round = latest();
            if (round == null || !round.id().equals(roundId) || !acceptedAt.isBefore(round.closes()))
                throw problem(409, "BETTING_CLOSED", "베팅 시간이 끝났어요. 다음 판을 기다려 주세요.");
            if (db.sql("SELECT count(*) FROM casino_roulette_presence WHERE player_id=? AND seat_no IS NOT NULL AND expires_at>?")
                    .params(me.playerId(), Timestamp.from(acceptedAt)).query(Long.class).single() == 0)
                throw problem(409, "SEAT_REQUIRED", "좌석에 앉아 베팅해 주세요.");
            if (db.sql("SELECT count(*) FROM casino_roulette_wheel_bets WHERE round_id=? AND player_id=?")
                    .params(roundId, me.playerId()).query(Long.class).single() > 0)
                throw problem(409, "ALREADY_BET", "이번 판에는 이미 베팅했어요.");
            long held = chips(me.playerId());
            if (held + 19L * amount > Integer.MAX_VALUE)
                throw problem(400, "CHIP_LIMIT", "당첨금을 보관할 수 있는 범위로 베팅해 주세요.");
            wallet.change(me.playerId(), -amount, "ROULETTE_WHEEL_BET", operation);
            db.sql("INSERT INTO casino_roulette_wheel_bets(round_id,player_id,amount,bet_operation_id) VALUES(?,?,?,?)")
                    .params(roundId, me.playerId(), amount.intValue(), operation).update();
            return Map.of("roundId", roundId, "wager", amount);
        });
        return view(me.playerId(), now);
    }

    @Scheduled(fixedDelayString="${app.casino.wheel-tick-ms:250}")
    public void tick() {
        if (!enabled || (mainJobGate != null && !mainJobGate.enabled())) return;
        com.ssafy.seoulisland.ops.role.MainJobGate.run(mainJobGate, "casino-roulette-wheel",
                () -> transactions.executeWithoutResult(status -> advance(lock())));
    }

    private Instant lock() {
        db.sql("SELECT id FROM casino_roulette_wheel WHERE id=1 FOR UPDATE").query(Integer.class).single();
        return databaseNow();
    }

    private Instant databaseNow() {
        return db.sql("SELECT clock_timestamp()").query((rs, row) -> rs.getTimestamp(1).toInstant()).single();
    }

    private void advance(Instant now) {
        advance(now, false);
    }

    private void advance(Instant now, boolean restarted) {
        db.sql("DELETE FROM casino_roulette_presence WHERE expires_at<=?").param(Timestamp.from(now)).update();
        Round round = latest();
        if (round != null && !now.isBefore(round.closes()) && round.segment() == null) {
            int outcome = RouletteRules.weightedOutcome(RANDOM.nextInt(RouletteRules.TOTAL_WEIGHT));
            int segment = RouletteRules.visualSegment(round.id(), outcome);
            db.sql("UPDATE casino_roulette_wheel_rounds SET segment=?,multiplier=? WHERE id=?")
                    .params(segment, RouletteRules.multiplier(segment), round.id()).update();
            round = latest();
        }
        if (round != null && !now.isBefore(round.result()) && round.settled() == null) settle(round, now);
        if ((round == null || !now.isBefore(round.next())) && occupants() > 0) {
            // Recover one live round after downtime instead of replaying unattended rounds.
            boolean fresh = restarted || round == null || !now.isBefore(round.next().plusSeconds(BETTING_SECONDS));
            Instant start = fresh ? now : round.next();
            long bettingSeconds = fresh ? INITIAL_BETTING_SECONDS : BETTING_SECONDS;
            long number = db.sql("UPDATE casino_roulette_wheel SET round_no=round_no+1 WHERE id=1 RETURNING round_no")
                    .query(Long.class).single();
            db.sql("""
                    INSERT INTO casino_roulette_wheel_rounds(id,round_no,started_at,betting_closes_at,result_at,next_round_at)
                    VALUES(?,?,?,?,?,?)
                    """).params(UUID.randomUUID(), number, Timestamp.from(start), Timestamp.from(start.plusSeconds(bettingSeconds)),
                            Timestamp.from(start.plusMillis(bettingSeconds*1000+5200)), Timestamp.from(start.plusSeconds(bettingSeconds+6))).update();
        }
    }

    private void settle(Round round, Instant now) {
        var wagers = db.sql("SELECT player_id,amount FROM casino_roulette_wheel_bets WHERE round_id=? ORDER BY player_id")
                .param(round.id()).query((rs, row) -> Map.entry(rs.getObject(1, UUID.class), rs.getInt(2))).list();
        for (var bet : wagers) {
            UUID player = bet.getKey();
            lockPlayer(player);
            operations.execute(player, "ROULETTE_WHEEL_SETTLEMENT", "round:" + round.id(), round.id().toString(), 200, operation -> {
                int payout = Math.multiplyExact(bet.getValue(), round.multiplier());
                if (payout > 0) wallet.change(player, payout, "ROULETTE_WHEEL_PRIZE", operation);
                db.sql("UPDATE casino_roulette_wheel_bets SET payout=?,settlement_operation_id=? WHERE round_id=? AND player_id=?")
                        .params(payout, operation, round.id(), player).update();
                return Map.of("payout", payout);
            });
        }
        db.sql("UPDATE casino_roulette_wheel_rounds SET settled_at=? WHERE id=?").params(Timestamp.from(now), round.id()).update();
    }

    private Round latest() {
        return db.sql("SELECT * FROM casino_roulette_wheel_rounds ORDER BY round_no DESC LIMIT 1").query((rs, row) ->
                new Round(rs.getObject("id", UUID.class), rs.getLong("round_no"),
                        rs.getTimestamp("betting_closes_at").toInstant(), rs.getTimestamp("result_at").toInstant(),
                        rs.getTimestamp("next_round_at").toInstant(), (Integer)rs.getObject("segment"),
                        (Integer)rs.getObject("multiplier"), rs.getTimestamp("settled_at") == null ? null : rs.getTimestamp("settled_at").toInstant()))
                .optional().orElse(null);
    }

    private Map<String, Object> view(UUID player, Instant now) {
        Round round = latest();
        var members = db.sql("SELECT m.player_id,m.seat_no,p.nickname FROM casino_roulette_presence m JOIN players p ON p.id=m.player_id ORDER BY m.seat_no NULLS LAST,p.id")
                .query((rs, row) -> {
                    Map<String, Object> member = new LinkedHashMap<>();
                    member.put("playerId", rs.getObject(1, UUID.class));
                    member.put("seatNo", rs.getObject(2));
                    member.put("nickname", rs.getString(3));
                    return member;
                }).list();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("serverNow", now.toString());
        out.put("phase", round == null || (members.isEmpty() && !now.isBefore(round.next())) ? "IDLE" : round.phase(now));
        out.put("roundId", round == null ? null : round.id());
        out.put("roundNo", round == null ? 0L : round.number());
        out.put("bettingClosesAt", round == null ? null : round.closes().toString());
        out.put("spinStartedAt", round == null ? null : round.closes().toString());
        out.put("resultAt", round == null ? null : round.result().toString());
        out.put("nextRoundAt", round == null ? null : round.next().toString());
        out.put("segment", round == null ? null : round.segment());
        out.put("multiplier", round == null ? null : round.multiplier());
        out.put("members", members);
        out.put("occupantCount", members.size());
        out.put("mySeatNo", members.stream().filter(m -> player.equals(m.get("playerId"))).findFirst().map(m -> m.get("seatNo")).orElse(null));
        out.put("chipBalance", chips(player));
        out.put("maxWager", MAX_WAGER);
        var mine = round == null ? List.<Map<String,Object>>of() : db.sql("SELECT amount,payout FROM casino_roulette_wheel_bets WHERE round_id=? AND player_id=?")
                .params(round.id(), player).query(new org.springframework.jdbc.core.ColumnMapRowMapper()).list();
        out.put("wager", mine.isEmpty() ? null : mine.getFirst().get("amount"));
        out.put("payout", mine.isEmpty() ? null : mine.getFirst().get("payout"));
        out.put("lastSettlement", db.sql("""
                SELECT r.round_no,b.amount,b.payout,r.multiplier,r.segment
                FROM casino_roulette_wheel_bets b JOIN casino_roulette_wheel_rounds r ON r.id=b.round_id
                WHERE b.player_id=? AND b.payout IS NOT NULL ORDER BY r.round_no DESC LIMIT 1
                """).param(player).query((rs,row) -> Map.of("roundNo", rs.getLong(1), "wager", rs.getInt(2),
                        "payout", rs.getInt(3), "multiplier", rs.getInt(4), "segment", rs.getInt(5))).optional().orElse(null));
        out.put("recentResults", db.sql("SELECT round_no,multiplier,segment FROM casino_roulette_wheel_rounds WHERE settled_at IS NOT NULL ORDER BY round_no DESC LIMIT 6")
                .query((rs, row) -> Map.of("roundNo", rs.getLong(1), "multiplier", rs.getInt(2), "segment", rs.getInt(3))).list());
        return out;
    }

    private long occupants() { return db.sql("SELECT count(*) FROM casino_roulette_presence").query(Long.class).single(); }
    private void lockPlayer(UUID player) { db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(player).query(UUID.class).single(); }
    private long chips(UUID player) { return wallet.balance(player); }
    private void requirePresent(UUID player) {
        if (db.sql("SELECT count(*) FROM casino_roulette_presence WHERE player_id=?").param(player).query(Long.class).single() == 0)
            throw problem(409, "PRESENCE_REQUIRED", "카지노에 다시 입장해 주세요.");
    }
    private void requireInside(PlayerPrincipal me) {
        if (!enabled) throw problem(503, "CASINO_DISABLED", "카지노가 잠시 닫혔어요.");
        if (!island.atPokerCasino(me.accountId())) throw problem(403, "TOO_FAR", "카지노 안에서 이용해 주세요.");
    }
    private static ApiProblem problem(int status, String code, String message) {
        return new ApiProblem(status, "ROULETTE_" + code, message);
    }
}
