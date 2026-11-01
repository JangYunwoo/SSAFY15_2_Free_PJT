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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.identity.auth.PlayerPrincipal;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

/** Durable eight-seat roulette rooms; empty rooms retain their completed rounds but leave the lobby. */
@Service
public class RouletteService {
    /** 지표 (S0): tick 지연 · 처리 시간. 테스트에서 직접 만들면 기록 안 함 */
    private com.ssafy.seoulisland.ops.RealtimeMeters.Tick tickMeter = com.ssafy.seoulisland.ops.RealtimeMeters.Tick.NOOP;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void realtimeMeters(com.ssafy.seoulisland.ops.RealtimeMeters meters) {
        this.tickMeter = meters.tick("roulette", 1000, false);
    }

    /** 카지노 하루 순손실 한도 (13번 6장). 옛 냥 룰렛 베팅도 센다 */
    private com.ssafy.seoulisland.casino.CasinoDailyLossCap lossCap;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void lossCap(com.ssafy.seoulisland.casino.CasinoDailyLossCap value) { this.lossCap = value; }

    /** 배포 drain (S8): 이 프로세스가 drain 중이면 새 판(start)만 거절. 베팅 · 결과는 DB 라 다른 색에서도 이어진다 */
    private com.ssafy.seoulisland.game.room.RoomDrain drain;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void drain(com.ssafy.seoulisland.game.room.RoomDrain drain) {
        this.drain = drain;
    }

    private static final String MACHINE = "gangwon-left-center";
    private static final int MAX_PLAYERS = 8;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcClient db;
    private final BusinessOperations operations;
    private final Island island;
    private final TransactionTemplate transactions;
    private final boolean enabled;
    private final PasswordEncoder passwordEncoder;

    public RouletteService(JdbcClient db, BusinessOperations operations, Island island,
            PlatformTransactionManager transactionManager, PasswordEncoder passwordEncoder,
            @Value("${app.casino.enabled:false}") boolean enabled) {
        this.db = db;
        this.operations = operations;
        this.island = island;
        this.transactions = new TransactionTemplate(transactionManager);
        this.enabled = enabled;
        this.passwordEncoder = passwordEncoder;
    }

    private List<Map<String, Object>> rows(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).list();
    }

    private Map<String, Object> required(String sql, Object... args) {
        return db.sql(sql).params(args).query(new ColumnMapRowMapper()).optional()
                .orElseThrow(() -> new ApiProblem(404, "ROULETTE_NOT_FOUND", "룰렛 방을 찾지 못했어요."));
    }

    private Map<String, Object> room(UUID roomId, boolean lock) {
        return required("SELECT * FROM casino_roulette_rooms WHERE id=?" + (lock ? " FOR UPDATE" : ""), roomId);
    }

    private UUID myRoom(UUID player) {
        return rows("SELECT room_id FROM casino_roulette_members WHERE player_id=?", player).stream()
                .findFirst().map(row -> id(row, "room_id")).orElse(null);
    }

    static long displayRoundNo(String phase, long completedRoundNo) {
        return "START".equals(phase) ? completedRoundNo + 1 : completedRoundNo;
    }

    private void closeIfEmpty(Map<String, Object> room) {
        UUID roomId = id(room, "id");
        if (members(roomId).isEmpty()) db.sql("UPDATE casino_roulette_rooms SET active=false,updated_at=now() WHERE id=?")
                .param(roomId).update();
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

    private Object blockedUntil(UUID player) {
        return rows("""
                SELECT blocked_until FROM casino_roulette_warnings
                WHERE player_id=? AND blocked_until>now() ORDER BY blocked_until DESC LIMIT 1
                """, player).stream().findFirst().map(row -> row.get("blocked_until")).orElse(null);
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
        result.put("roomName", room.get("room_name"));
        result.put("hasPassword", room.get("password_hash") != null);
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
        result.put("expectedReturn", RouletteRules.expectedMultiplier());
        result.put("coinBalance", db.sql("SELECT coin_balance FROM players WHERE id=?")
                .param(player).query(Long.class).single());
        result.put("warningCount", warningCount(player));
        result.put("blockedUntil", blockedUntil(player));
        return result;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> state(PlayerPrincipal me) {
        requireEnabled();
        UUID roomId = myRoom(me.playerId());
        return roomId == null ? null : view(me.playerId(), room(roomId, false));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> list(PlayerPrincipal me) {
        requireInside(me);
        List<Map<String, Object>> items = rows("""
                SELECT r.id,r.room_name AS name,r.phase,r.round_no,
                       (r.password_hash IS NOT NULL) AS has_password,count(m.player_id) AS member_count
                FROM casino_roulette_rooms r
                LEFT JOIN casino_roulette_members m ON m.room_id=r.id
                WHERE r.active=true
                GROUP BY r.id
                ORDER BY (r.password_hash IS NOT NULL) ASC,count(m.player_id) DESC,r.created_at ASC,r.id ASC
                """).stream().map(row -> Map.<String, Object>of(
                    "id", id(row, "id"), "name", row.get("name"), "phase", row.get("phase"),
                    "roundNo", displayRoundNo((String) row.get("phase"), ((Number) row.get("round_no")).longValue()),
                    "hasPassword", row.get("has_password"), "count", row.get("member_count"))).toList();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", items);
        result.put("warningCount", warningCount(me.playerId()));
        result.put("blockedUntil", blockedUntil(me.playerId()));
        return result;
    }

    private void requireNotBlocked(UUID player) {
        if (!rows("""
                SELECT 1 FROM casino_roulette_warnings
                WHERE player_id=? AND blocked_until>now() LIMIT 1
                """, player).isEmpty())
            throw new ApiProblem(403, "ROULETTE_BLOCKED", "경고 누적으로 30분간 룰렛을 이용할 수 없어요.");
    }

    static String roomName(String name, String nickname) {
        String value = name == null || name.isBlank() ? nickname + "의 룰렛" : name.strip();
        if (value.isBlank() || value.codePointCount(0, value.length()) > 30)
            throw new ApiProblem(400, "ROULETTE_INVALID_NAME", "방 이름은 1~30자로 입력해 주세요.");
        return value;
    }

    private static void validatePassword(String password) {
        if (password != null && (password.length() < 4 || password.length() > 30))
            throw new ApiProblem(400, "ROULETTE_INVALID_PASSWORD", "비밀번호는 4~30자로 입력해 주세요.");
    }

    @Transactional
    public Map<String, Object> create(PlayerPrincipal me, String name, String password) {
        requireInside(me);
        requireNotBlocked(me.playerId());
        String title = roomName(name, me.nickname());
        validatePassword(password);
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(me.playerId()).query(UUID.class).single();
        UUID current = myRoom(me.playerId());
        if (current != null) return view(me.playerId(), room(current, false));
        long count = db.sql("SELECT count(*) FROM casino_roulette_rooms WHERE active=true").query(Long.class).single();
        if (count >= 40) throw new ApiProblem(409, "ROULETTE_ROOM_LIMIT", "룰렛 방이 많아요. 잠시 뒤 다시 시도해 주세요.");
        UUID roomId = UUID.randomUUID();
        db.sql("INSERT INTO casino_roulette_rooms(id,machine_code,room_name,password_hash) VALUES(?,?,?,?)")
                .params(roomId, MACHINE + "-room-" + roomId, title,
                        password == null ? null : passwordEncoder.encode(password)).update();
        db.sql("INSERT INTO casino_roulette_members(room_id,player_id,seat_no) VALUES(?,?,1)")
                .params(roomId, me.playerId()).update();
        return view(me.playerId(), room(roomId, false));
    }

    @Transactional
    public Map<String, Object> join(PlayerPrincipal me, UUID roomId, String password) {
        requireInside(me);
        requireNotBlocked(me.playerId());
        db.sql("SELECT id FROM players WHERE id=? FOR UPDATE").param(me.playerId()).query(UUID.class).single();
        UUID current = myRoom(me.playerId());
        if (current != null) {
            if (!current.equals(roomId)) throw new ApiProblem(409, "ROULETTE_ALREADY_JOINED", "먼저 참여 중인 방에서 나와 주세요.");
            return view(me.playerId(), room(current, false));
        }
        Map<String, Object> room = room(roomId, true);
        if (!Boolean.TRUE.equals(room.get("active"))) throw new ApiProblem(404, "ROULETTE_NOT_FOUND", "종료된 룰렛 방이에요.");
        String hash = (String) room.get("password_hash");
        if (hash != null && (password == null || !passwordEncoder.matches(password, hash)))
            throw new ApiProblem(403, "ROULETTE_PASSWORD", "방 비밀번호가 맞지 않아요.");
        List<Map<String, Object>> members = members(roomId);
        if (members.size() >= MAX_PLAYERS) throw new ApiProblem(409, "ROULETTE_FULL", "룰렛 방은 최대 8명까지예요.");
        int seat = 1;
        for (; seat <= MAX_PLAYERS; seat++) {
            int candidate = seat;
            if (members.stream().noneMatch(m -> ((Number) m.get("seat_no")).intValue() == candidate)) break;
        }
        db.sql("INSERT INTO casino_roulette_members(room_id,player_id,seat_no) VALUES(?,?,?)")
                .params(roomId, me.playerId(), seat).update();
        return view(me.playerId(), room);
    }

    @Transactional
    public Map<String, Object> leave(PlayerPrincipal me) {
        UUID roomId = myRoom(me.playerId());
        if (roomId == null) return null;
        Map<String, Object> room = room(roomId, true);
        int removed = db.sql("DELETE FROM casino_roulette_members WHERE room_id=? AND player_id=?")
                .params(roomId, me.playerId()).update();
        if (removed > 0) closeIfEmpty(room);
        return null;
    }

    @Transactional
    public Map<String, Object> action(PlayerPrincipal me, String kind, String key, Long amount) {
        requireInside(me);
        if (kind == null) throw new ApiProblem(400, "ROULETTE_INVALID_ACTION", "룰렛 동작을 선택해 주세요.");
        UUID current = myRoom(me.playerId());
        if (current == null) throw conflict("먼저 룰렛 방에 들어와 주세요.");
        Map<String, Object> room = room(current, true);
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
                if (drain != null) drain.refuseIfDraining();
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
                    throw new ApiProblem(400, "ROULETTE_INVALID_WAGER", "베팅 금액은 1냥 이상이며 지급 가능한 정수 범위여야 해요.");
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
                        throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.");
                    if (lossCap != null) lossCap.requireRoom(me.playerId(), wager, java.time.Instant.now());
                    // A ×20 win must fit both the prize transaction and the player's BIGINT balance.
                    if (balance > Long.MAX_VALUE - 19 * wager)
                        throw new ApiProblem(400, "ROULETTE_INVALID_WAGER", "당첨금이 잔액의 저장 범위를 넘지 않게 베팅해 주세요.");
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
        return view(me.playerId(), room(roomId, false));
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

    /** 카지노 판 진행(DB)은 main 노드에서만. arena · racing 노드는 건너뜀. new 로 만든 테스트에서는 null */
    private com.ssafy.seoulisland.ops.role.MainJobGate mainJobGate;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void mainJobGate(com.ssafy.seoulisland.ops.role.MainJobGate gate) { this.mainJobGate = gate; }

    // DB 를 읽고 쓰는 판 진행이라 게임 tick 풀이 아니라 일반 작업 풀(taskScheduler)에서 돈다 (TickDbGuard 경고 원인, 1번 추가할 일 3)
    @Scheduled(fixedDelay = 1000)
    public void tick() {
        long started = tickMeter.begin();
        try {
            tickNow();
        } finally {
            tickMeter.end(started);
        }
    }

    private void tickNow() {
        if (!enabled || (mainJobGate != null && !mainJobGate.enabled())) return; // DB 판 진행은 main 노드만 (1번 작업)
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
        closeIfEmpty(room);
    }
}
