package com.ssafy.seoulisland.casino.roulette;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ColumnMapRowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** One active four-seat roulette room per machine; archived room rows retain completed sessions. */
@Service
public class RouletteService {
    private static final String MACHINE = "gangwon-left-center";
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final TransactionTemplate transactions;
    private final boolean enabled;

    public RouletteService(JdbcClient db, BusinessOperations operations, Island island,
            PlatformTransactionManager transactionManager, @Value("${app.casino.enabled:false}") boolean enabled) {
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.transactions = new TransactionTemplate(transactionManager);
        this.enabled = enabled;
    }

    private List<Map<String, Object>> rows(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).list();
    }

    private Map<String, Object> required(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
                .orElseThrow(() -> new ApiProblem(404, "ROULETTE_NOT_FOUND", "룰렛 방을 찾지 못했어요."));
    }

    private Map<String, Object> room(boolean lock) {
        String sql = "SELECT * FROM casino_roulette_rooms WHERE machine_code=?" + (lock ? " FOR UPDATE" : "");
        if (!lock) return required(sql, MACHINE);
        // An empty room can be archived while this SELECT waits for its row lock.
        // A fresh statement then sees the newly inserted active room.
        for (int attempt = 0; attempt < 2; attempt++) {
            List<Map<String, Object>> found = rows(sql, MACHINE);
            if (!found.isEmpty()) return found.getFirst();
        }
        throw new ApiProblem(404, "ROULETTE_NOT_FOUND", "룰렛 방을 찾지 못했어요.");
    }

    static long displayRoundNo(String phase, long completedRoundNo) {
        return "START".equals(phase) ? completedRoundNo + 1 : completedRoundNo;
    }

    static String archivedMachineCode(UUID roomId) {
        return MACHINE + "-archive-" + roomId;
    }

    private Map<String, Object> rotateIfEmpty(Map<String, Object> room) {
        UUID roomId = id(room, "id");
        if (!MACHINE.equals(room.get("machine_code")) || !members(roomId).isEmpty()) return room;
        if ("START".equals(room.get("phase")) && ((Number) room.get("round_no")).longValue() == 0) return room;
        // Keep rounds, wagers, payouts and warnings under the old room ID.
        db.sql("UPDATE casino_roulette_rooms SET machine_code=?,updated_at=now() WHERE id=?")
                .params(archivedMachineCode(roomId), roomId).update();
        db.sql("INSERT INTO casino_roulette_rooms(machine_code) VALUES(?)").param(MACHINE).update();
        return room(true);
    }

    private static UUID id(Map<String, Object> row, String key) {
        return (UUID) row.get(key);
    }

    private void requireEnabled() {
        if (!enabled) throw new ApiProblem(503, "CASINO_DISABLED", "카지노가 잠시 닫혔어요.");
    }

    private void requireInside(PlayerPrincipal me) {
        requireEnabled();
        if (!island.atPokerCasino(me.accountId()))
            throw new ApiProblem(403, "ROULETTE_TOO_FAR", "강원 아일랜드 카지노 안의 룰렛에서 이용해 주세요.");
    }

    private List<Map<String, Object>> members(UUID roomId) {
        return rows("""
                SELECT m.player_id,m.seat_no,m.join_order,m.ready_at,p.nickname
                FROM casino_roulette_members m JOIN players p ON p.id=m.player_id
                WHERE m.room_id=? ORDER BY m.join_order
                """, roomId);
    }

    private Map<String, Object> latestRound(UUID roomId) {
        return rows("SELECT * FROM casino_roulette_rounds WHERE room_id=? ORDER BY round_no DESC LIMIT 1", roomId)
                .stream().findFirst().orElse(null);
    }

    private void requireMember(List<Map<String, Object>> members, UUID player) {
        if (members.stream().noneMatch(m -> player.equals(id(m, "player_id"))))
            throw new ApiProblem(409, "ROULETTE_NOT_MEMBER", "먼저 룰렛 방에 들어와 주세요.");
    }

    private static boolean host(List<Map<String, Object>> members, UUID player) {
        return !members.isEmpty() && player.equals(id(members.getFirst(), "player_id"));
    }

    long warningCount(UUID player) {
        return db.sql("""
                SELECT count(*) FROM casino_roulette_warnings w
                WHERE w.player_id=? AND w.warned_at > now()-interval '1 hour'
                  AND w.warned_at > coalesce((
                    SELECT max(blocked_until) FROM casino_roulette_warnings WHERE player_id=?
                  ), '-infinity'::timestamptz)
                """).params(player, player).query(Long.class).single();
    }

    private Map<String, Object> view(UUID player, Map<String, Object> room) {
        UUID roomId = id(room, "id");
        List<Map<String, Object>> members = members(roomId);
        Map<String, Object> round = latestRound(roomId);
        UUID roundId = round == null ? null : id(round, "id");
        List<Map<String, Object>> participants = round == null ? List.of() : rows("""
                SELECT rp.player_id,rp.wager,rp.bet_completed_at,rp.payout
                FROM casino_roulette_round_players rp WHERE rp.round_id=?
                """, roundId);
        Map<UUID, Map<String, Object>> byPlayer = new LinkedHashMap<>();
        for (Map<String, Object> entry : participants) byPlayer.put(id(entry, "player_id"), entry);
        List<Map<String, Object>> seats = new ArrayList<>();
        boolean showRoundWagers = "BETTING".equals(room.get("phase")) || "COMPLETE".equals(room.get("phase"));
        for (Map<String, Object> member : members) {
            UUID memberId = id(member, "player_id");
            Map<String, Object> p = byPlayer.get(memberId);
            Map<String, Object> seat = new LinkedHashMap<>();
            seat.put("playerId", memberId);
            seat.put("nickname", member.get("nickname"));
            seat.put("seatNo", member.get("seat_no"));
            seat.put("host", host(members, memberId));
            seat.put("ready", "START".equals(room.get("phase")) ? member.get("ready_at") != null
                    : p != null && p.get("bet_completed_at") != null);
            seat.put("playing", p != null);
            seat.put("wager", showRoundWagers && p != null ? p.get("wager") : null);
            seats.add(seat);
        }
        Map<String, Object> mine = byPlayer.get(player);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("roomId", roomId);
        result.put("phase", room.get("phase"));
        result.put("roundNo", displayRoundNo((String) room.get("phase"), ((Number) room.get("round_no")).longValue()));
        result.put("roundId", roundId);
        result.put("deadlineAt", round == null ? null : round.get("betting_deadline_at"));
        result.put("spunAt", round == null ? null : round.get("spun_at"));
        result.put("segment", round == null || round.get("winning_segment") == null ? null
                : RouletteRules.visualSegmentForMultiplier(roundId, ((Number) round.get("multiplier")).intValue()));
        result.put("multiplier", round == null ? null : round.get("multiplier"));
        result.put("recentResults", rows("""
                SELECT round_no,multiplier FROM casino_roulette_rounds
                WHERE room_id=? AND phase='COMPLETE' AND multiplier IS NOT NULL
                ORDER BY round_no DESC LIMIT 6
                """, roomId).stream().map(previous -> Map.of(
                        "roundNo", previous.get("round_no"),
                        "multiplier", previous.get("multiplier"))).toList());
        result.put("members", seats);
        result.put("joined", members.stream().anyMatch(m -> player.equals(id(m, "player_id"))));
        result.put("host", host(members, player));
        result.put("myReady", members.stream().anyMatch(m -> player.equals(id(m, "player_id")) && m.get("ready_at") != null));
        result.put("playing", mine != null);
        result.put("wager", mine == null ? null : mine.get("wager"));
        result.put("betReady", mine != null && mine.get("bet_completed_at") != null);
        result.put("payout", mine == null ? null : mine.get("payout"));
        result.put("betAmount", RouletteRules.WAGER);
        result.put("minBet", RouletteRules.MIN_WAGER);
        result.put("maxBet", RouletteRules.MAX_WAGER);
        result.put("expectedReturn", RouletteRules.expectedMultiplier());
        result.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?")
                .param(player).query(Long.class).single());
        result.put("warningCount", warningCount(player));
        result.put("blockedUntil", rows("""
                SELECT blocked_until FROM casino_roulette_warnings
                WHERE player_id=? AND blocked_until>now() ORDER BY blocked_until DESC LIMIT 1
                """, player).stream().findFirst().map(r -> r.get("blocked_until")).orElse(null));
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> state(PlayerPrincipal me) {
        requireEnabled();
        return view(me.playerId(), room(false));
    }

    @Transactional
    public Map<String, Object> join(PlayerPrincipal me) {
        requireInside(me);
        Map<String, Object> room = room(true);
        if (!rows("""
                SELECT 1 FROM casino_roulette_warnings
                WHERE player_id=? AND blocked_until>now() LIMIT 1
                """, me.playerId()).isEmpty())
            throw new ApiProblem(403, "ROULETTE_BLOCKED", "경고 누적으로 30분간 룰렛을 이용할 수 없어요.");
        UUID roomId = id(room, "id");
        // Recycle an empty pre-upgrade room the first time somebody enters it.
        if (((Number) room.get("round_no")).longValue() > 0 && members(roomId).isEmpty()) {
            room = rotateIfEmpty(room);
            roomId = id(room, "id");
        }
        List<Map<String, Object>> members = members(roomId);
        if (members.stream().anyMatch(m -> me.playerId().equals(id(m, "player_id")))) return view(me.playerId(), room);
        if (members.size() >= 4) throw new ApiProblem(409, "ROULETTE_FULL", "룰렛 방은 최대 4명까지예요.");
        int seat = 1;
        for (; seat <= 4; seat++) {
            int candidate = seat;
            if (members.stream().noneMatch(m -> ((Number) m.get("seat_no")).intValue() == candidate)) break;
        }
        db.sql("INSERT INTO casino_roulette_members(room_id,player_id,seat_no) VALUES(?,?,?)")
                .params(roomId, me.playerId(), seat).update();
        return view(me.playerId(), room);
    }

    @Transactional
    public Map<String, Object> leave(PlayerPrincipal me) {
        Map<String, Object> room = room(true);
        int removed = db.sql("DELETE FROM casino_roulette_members WHERE room_id=? AND player_id=?")
                .params(id(room, "id"), me.playerId()).update();
        if (removed > 0) room = rotateIfEmpty(room);
        return view(me.playerId(), room);
    }

    @Transactional
    public Map<String, Object> action(PlayerPrincipal me, String kind, String key, Long amount) {
        requireInside(me);
        if (kind == null) throw new ApiProblem(400, "ROULETTE_INVALID_ACTION", "룰렛 동작을 선택해 주세요.");
        Map<String, Object> room = room(true);
        UUID roomId = id(room, "id");
        List<Map<String, Object>> members = members(roomId);
        requireMember(members, me.playerId());
        String phase = (String) room.get("phase");
        switch (kind) {
            case "ready" -> {
                requirePhase(phase, "START");
                if (host(members, me.playerId())) throw conflict("방장은 시작 버튼을 눌러 주세요.");
                db.sql("UPDATE casino_roulette_members SET ready_at=now() WHERE room_id=? AND player_id=?")
                        .params(roomId, me.playerId()).update();
            }
            case "start" -> {
                requirePhase(phase, "START");
                requireHost(members, me.playerId());
                if (members.stream().skip(1).anyMatch(m -> m.get("ready_at") == null))
                    throw conflict("참가자 전원이 준비완료를 눌러야 시작할 수 있어요.");
                long roundNo = ((Number) room.get("round_no")).longValue() + 1;
                UUID roundId = UUID.randomUUID();
                db.sql("""
                        INSERT INTO casino_roulette_rounds(id,room_id,round_no,phase,betting_started_at,betting_deadline_at)
                        VALUES(?,?,?,'BETTING',now(),now()+interval '1 minute')
                        """).params(roundId, roomId, roundNo).update();
                db.sql("""
                        INSERT INTO casino_roulette_round_players(round_id,player_id)
                        SELECT ?,player_id FROM casino_roulette_members WHERE room_id=?
                        """).params(roundId, roomId).update();
                db.sql("UPDATE casino_roulette_rooms SET phase='BETTING',round_no=?,updated_at=now() WHERE id=?")
                        .params(roundNo, roomId).update();
            }
            case "bet" -> {
                requirePhase(phase, "BETTING");
                if (!RouletteRules.validWager(amount))
                    throw new ApiProblem(400, "ROULETTE_INVALID_WAGER", "베팅 금액은 1~10,000벨 정수로 입력해 주세요.");
                long wager = amount;
                Map<String, Object> round = latestRound(roomId);
                UUID roundId = id(round, "id");
                // The one-minute deadline is authoritative on the server, not the client clock.
                if (rows("SELECT 1 FROM casino_roulette_rounds WHERE id=? AND betting_deadline_at>now()", roundId).isEmpty())
                    throw conflict("베팅 시간이 끝났어요. 룰렛 결과를 기다려 주세요.");
                if (key == null) throw new ApiProblem(400, "INVALID_IDEMPOTENCY_KEY", "베팅 요청 키가 필요해요.");
                participant(roundId, me.playerId());
                db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE")
                        .param(me.playerId()).query(Long.class).single();
                operations.execute(me.playerId(), "ROULETTE_BET", key, roundId + ":" + wager, 200, operation -> {
                    if (participant(roundId, me.playerId()).get("wager") != null)
                        throw conflict("이번 판에는 이미 베팅했어요.");
                    long balance = db.sql("SELECT coin_balance FROM players WHERE id=?")
                            .param(me.playerId()).query(Long.class).single();
                    if (balance < wager)
                        throw new ApiProblem(422, "INSUFFICIENT_COIN", "벨이 모자랍니다.");
                    long after = balance - wager;
                    db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                            .params(after, me.playerId()).update();
                    db.sql("""
                            INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id)
                            VALUES(?,?,?,?,'CASINO_BET',?,?)
                            """).params(UUID.randomUUID(), me.playerId(), -wager, after, roundId, operation).update();
                    db.sql("""
                            UPDATE casino_roulette_round_players
                            SET wager=?,bet_operation_id=?,bet_at=now() WHERE round_id=? AND player_id=?
                            """).params(wager, operation, roundId, me.playerId()).update();
                    return Map.of("coinBalance", after);
                });
            }
            case "bet-ready" -> {
                requirePhase(phase, "BETTING");
                if (host(members, me.playerId())) throw conflict("방장은 시작 버튼을 눌러 주세요.");
                Map<String, Object> round = latestRound(roomId);
                if (rows("SELECT 1 FROM casino_roulette_rounds WHERE id=? AND betting_deadline_at>now()", id(round, "id")).isEmpty())
                    throw conflict("베팅 시간이 끝났어요. 룰렛 결과를 기다려 주세요.");
                if (participant(id(round, "id"), me.playerId()).get("wager") == null)
                    throw conflict("먼저 베팅해 주세요.");
                db.sql("""
                        UPDATE casino_roulette_round_players SET bet_completed_at=now()
                        WHERE round_id=? AND player_id=?
                        """).params(id(round, "id"), me.playerId()).update();
            }
            case "spin" -> {
                requirePhase(phase, "BETTING");
                requireHost(members, me.playerId());
                Map<String, Object> round = latestRound(roomId);
                UUID roundId = id(round, "id");
                if (participant(roundId, me.playerId()).get("wager") == null)
                    throw conflict("먼저 베팅해 주세요.");
                List<Map<String, Object>> participants = rows("""
                        SELECT rp.player_id,rp.bet_completed_at FROM casino_roulette_round_players rp
                        JOIN casino_roulette_members m ON m.player_id=rp.player_id AND m.room_id=?
                        WHERE rp.round_id=?
                        """, roomId, roundId);
                if (participants.stream().anyMatch(p -> !me.playerId().equals(id(p, "player_id"))
                        && p.get("bet_completed_at") == null))
                    throw conflict("이번 판 참가자 전원이 베팅 완료해야 바로 돌릴 수 있어요.");
                settle(room, round);
            }
            default -> throw new ApiProblem(400, "ROULETTE_INVALID_ACTION", "알 수 없는 룰렛 동작이에요.");
        }
        return view(me.playerId(), room(false));
    }

    private Map<String, Object> participant(UUID roundId, UUID playerId) {
        return rows("SELECT * FROM casino_roulette_round_players WHERE round_id=? AND player_id=?", roundId, playerId)
                .stream().findFirst().orElseThrow(() -> conflict("이번 판은 이미 시작했어요. 다음 판부터 참가할 수 있어요."));
    }

    private static ApiProblem conflict(String message) {
        return new ApiProblem(409, "ROULETTE_INVALID_ACTION", message);
    }

    private static void requirePhase(String actual, String expected) {
        if (!expected.equals(actual)) throw conflict("지금은 이 동작을 할 수 없어요.");
    }

    private static void requireHost(List<Map<String, Object>> members, UUID player) {
        if (!host(members, player)) throw conflict("방장만 시작할 수 있어요.");
    }

    /** A scheduled transaction keeps the 60-second deadline running even if every window closes. */
    @Scheduled(fixedDelay = 1000)
    public void tick() {
        if (!enabled) return;
        List<UUID> due = db.sql("""
                SELECT room_id FROM casino_roulette_rounds
                WHERE phase='BETTING' AND betting_deadline_at<=now()
                """).query(UUID.class).list();
        for (UUID roomId : due) {
            transactions.executeWithoutResult(status -> {
                Map<String, Object> room = required("SELECT * FROM casino_roulette_rooms WHERE id=? FOR UPDATE", roomId);
                Map<String, Object> round = latestRound(roomId);
                if ("BETTING".equals(room.get("phase")) && "BETTING".equals(round.get("phase"))
                        && !rows("SELECT 1 FROM casino_roulette_rounds WHERE id=? AND betting_deadline_at<=now()", id(round, "id")).isEmpty())
                    settle(room, round);
            });
        }
        List<UUID> finished = db.sql("""
                SELECT id FROM casino_roulette_rooms
                WHERE phase='COMPLETE' AND updated_at<=now()-interval '8 seconds'
                """).query(UUID.class).list();
        for (UUID roomId : finished) {
            transactions.executeWithoutResult(status -> {
                Map<String, Object> room = required("SELECT * FROM casino_roulette_rooms WHERE id=? FOR UPDATE", roomId);
                if ("COMPLETE".equals(room.get("phase"))
                        && !rows("SELECT 1 FROM casino_roulette_rooms WHERE id=? AND updated_at<=now()-interval '8 seconds'", roomId).isEmpty()) {
                    db.sql("UPDATE casino_roulette_members SET ready_at=NULL WHERE room_id=?").param(roomId).update();
                    db.sql("UPDATE casino_roulette_rooms SET phase='START',updated_at=now() WHERE id=?").param(roomId).update();
                }
            });
        }
    }

    private void settle(Map<String, Object> room, Map<String, Object> round) {
        UUID roundId = id(round, "id");
        UUID roomId = id(room, "id");
        int outcome = RouletteRules.weightedOutcome(RANDOM.nextInt(RouletteRules.TOTAL_WEIGHT));
        int segment = RouletteRules.visualSegment(roundId, outcome);
        int multiplier = RouletteRules.multiplier(segment);
        db.sql("""
                UPDATE casino_roulette_rounds
                SET phase='COMPLETE',winning_segment=?,multiplier=?,spun_at=now() WHERE id=? AND phase='BETTING'
                """).params(outcome, multiplier, roundId).update();
        for (Map<String, Object> p : rows("""
                SELECT player_id,wager FROM casino_roulette_round_players
                WHERE round_id=? ORDER BY player_id
                """, roundId)) {
            UUID player = id(p, "player_id");
            if (p.get("wager") == null) {
                long recent = warningCount(player);
                boolean block = recent >= 1;
                db.sql("""
                        INSERT INTO casino_roulette_warnings(round_id,player_id,blocked_until)
                        VALUES(?,?,CASE WHEN ? THEN now()+interval '30 minutes' ELSE NULL END)
                        """).params(roundId, player, block).update();
                if (block) db.sql("DELETE FROM casino_roulette_members WHERE room_id=? AND player_id=?")
                        .params(roomId, player).update();
                continue;
            }
            long wager = ((Number) p.get("wager")).longValue();
            long payout = Math.multiplyExact(wager, multiplier);
            db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(player).query(Long.class).single();
            operations.execute(player, "ROULETTE_SETTLEMENT", "round:" + roundId, roundId.toString(), 200, operation -> {
                long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(player).query(Long.class).single();
                long after = Math.addExact(balance, payout);
                if (payout > 0) {
                    db.sql("UPDATE players SET coin_balance=?,row_version=row_version+1,updated_at=now() WHERE id=?")
                            .params(after, player).update();
                    db.sql("""
                            INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id,leg_type)
                            VALUES(?,?,?,?,'CASINO_PRIZE',?,?,'PRIZE_CREDIT')
                            """).params(UUID.randomUUID(), player, payout, after, roundId, operation).update();
                }
                db.sql("""
                        UPDATE casino_roulette_round_players
                        SET payout=?,settlement_operation_id=?,settled_at=now()
                        WHERE round_id=? AND player_id=?
                        """).params(payout, operation, roundId, player).update();
                return Map.of("payout", payout, "coinBalance", after);
            });
        }
        db.sql("UPDATE casino_roulette_rooms SET phase='COMPLETE',updated_at=now() WHERE id=?").param(roomId).update();
        rotateIfEmpty(room);
    }
}
