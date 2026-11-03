package com.ssafy.seoulisland.lottery;

import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.mvp.BusinessOperations;

import tools.jackson.databind.json.JsonMapper;

/**
 * 동글서울 은행 로또. 규칙은 {@link LotteryRules}.
 *
 * <p>잠금 순서는 언제나 회차 행(draw_at 오름차순) → players 행이다.
 * 구매는 회차를 FOR SHARE 로 잡아 추첨과 겹치지 않게 하고, 추첨은 회차를 FOR UPDATE 로 잡아
 * 진행 중인 구매가 끝나길 기다린다. 추첨은 players 를 건드리지 않고, 당첨금 받기는 players → 표 순서로 잠근다.
 *
 * <p>당첨금은 추첨할 때 표에 적어 두기만 하고, 회원이 은행에 와서 받는다({@link #claim}). 안 받은 당첨금은 status 의 unclaimed 로
 * 알려 주어 화면이 접속하자마자 축하 알림을 띄운다.
 */
@Service
public class LotteryService {
    /** 새 회차를 만들 때 겹치지 않게 잡는 advisory lock 번호 ("LOTTO"). */
    private static final long ROUND_LOCK = 0x4C4F54544FL;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcClient db;
    private final BusinessOperations operations;
    private final JsonMapper json;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final LocalTime drawTime;
    private final ZoneId zone;
    private final int roundMinutes;

    private final com.ssafy.seoulisland.mail.MailService mail;
    private final com.ssafy.seoulisland.notice.GameNoticeService notices;

    public LotteryService(JdbcClient db, BusinessOperations operations, JsonMapper json, PlatformTransactionManager txManager,
            com.ssafy.seoulisland.mail.MailService mail, com.ssafy.seoulisland.notice.GameNoticeService notices,
            @Value("${app.lottery.draw-time:17:00}") LocalTime drawTime,
            @Value("${app.lottery.zone:Asia/Seoul}") ZoneId zone,
            @Value("${app.lottery.round-minutes:1440}") int roundMinutes) {
        if (roundMinutes < 1) throw new IllegalArgumentException("app.lottery.round-minutes 는 1 이상이어야 합니다.");
        this.db = db;
        this.operations = operations;
        this.json = json;
        this.mail = mail;
        this.notices = notices;
        this.tx = new TransactionTemplate(txManager);
        this.clock = Clock.systemUTC();
        this.drawTime = drawTime;
        this.zone = zone;
        this.roundMinutes = roundMinutes;
    }

    // --- 조회 ----------------------------------------------------------------

    /** 지금 파는 회차 · 바로 전 추첨 결과 · 내 표. */
    @Transactional
    public Map<String, Object> status(UUID account) {
        UUID p = player(account, false);
        UUID current = openRound();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("rules", rules());
        body.put("serverTime", OffsetDateTime.now(clock).toString());
        body.put("current", currentView(current, p));
        body.put("last", db.sql("SELECT id FROM lottery_rounds WHERE status='DRAWN' ORDER BY draw_at DESC LIMIT 1")
                .query(UUID.class).optional().map(id -> drawnView(id, p)).orElse(null));
        body.put("unclaimed", unclaimed(p));
        return body;
    }

    /** 아직 은행에서 받지 않은 당첨금: { total, tickets: [{ roundNo, rank, prize }] } (오래된 회차부터). */
    private Map<String, Object> unclaimed(UUID p) {
        var tickets = db.sql("""
                SELECT r.round_no, t.match_count, t.prize FROM lottery_tickets t JOIN lottery_rounds r ON r.id = t.round_id
                WHERE t.player_id=? AND t.prize > 0 AND t.claimed_at IS NULL ORDER BY r.draw_at, t.created_at, t.id
                """).param(p).query((rs, i) -> {
            Map<String, Object> t = new LinkedHashMap<>();
            t.put("roundNo", rs.getInt("round_no"));
            t.put("rank", LotteryRules.rank(rs.getInt("match_count")));
            t.put("prize", rs.getLong("prize"));
            return t;
        }).list();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("total", tickets.stream().mapToLong(t -> (long) t.get("prize")).sum());
        m.put("tickets", tickets);
        return m;
    }

    private Map<String, Object> rules() {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("pick", LotteryRules.PICK);
        r.put("maxNumber", LotteryRules.MAX_NUMBER);
        r.put("ticketPrice", LotteryRules.TICKET_PRICE);
        r.put("maxTicketsPerRound", LotteryRules.MAX_TICKETS_PER_ROUND);
        r.put("firstPrize", LotteryRules.FIRST_PRIZE);
        r.put("shares", Map.of("bank", LotteryRules.BANK_BPS / 100, "second", LotteryRules.SECOND_BPS / 100, "third", LotteryRules.THIRD_BPS / 100));
        r.put("roundMinutes", roundMinutes);
        return r;
    }

    private Map<String, Object> currentView(UUID round, UUID p) {
        return db.sql("""
                SELECT r.round_no, r.draw_at, r.ticket_price, r.seed_hash, r.carryover,
                       COALESCE(SUM(t.price), 0) AS sales, COUNT(t.id) AS tickets
                FROM lottery_rounds r LEFT JOIN lottery_tickets t ON t.round_id = r.id
                WHERE r.id = ? GROUP BY r.id
                """).param(round).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            long sales = rs.getLong("sales"), carry = rs.getLong("carryover");
            m.put("roundNo", rs.getInt("round_no"));
            m.put("drawAt", rs.getObject("draw_at", OffsetDateTime.class).toString());
            m.put("ticketPrice", rs.getLong("ticket_price"));
            m.put("seedHash", rs.getString("seed_hash"));
            m.put("ticketCount", rs.getLong("tickets"));
            m.put("sales", sales);
            m.put("carryover", carry);
            m.put("firstPrize", LotteryRules.FIRST_PRIZE);
            m.put("myTickets", myTickets(round, p, false));
            return m;
        }).single();
    }

    private Map<String, Object> drawnView(UUID round, UUID p) {
        return db.sql("""
                SELECT round_no, draw_at, drawn_at, seed, seed_hash, winning_numbers, sales, carryover,
                       bank_cut, leftover, prizes_json::text AS prizes, picked_ticket_index,
                       (SELECT count(*) FROM lottery_tickets t WHERE t.round_id = lottery_rounds.id) AS ticket_count
                FROM lottery_rounds WHERE id = ?
                """).param(round).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("roundNo", rs.getInt("round_no"));
            m.put("drawAt", rs.getObject("draw_at", OffsetDateTime.class).toString());
            m.put("drawnAt", rs.getObject("drawn_at", OffsetDateTime.class).toString());
            m.put("numbers", numbers(rs, "winning_numbers"));
            m.put("seed", rs.getString("seed"));
            m.put("seedHash", rs.getString("seed_hash"));
            m.put("sales", rs.getLong("sales"));
            m.put("carryover", rs.getLong("carryover"));
            m.put("bankCut", rs.getLong("bank_cut"));
            m.put("leftover", rs.getLong("leftover"));
            m.put("tiers", json.readTree(rs.getString("prizes")));
            // 1등 표 고르기 검증용: pickIndex(seed, ticketCount) == pickedIndex 이고 당첨 번호 = 그 표의 번호
            m.put("ticketCount", rs.getLong("ticket_count"));
            m.put("pickedIndex", rs.getObject("picked_ticket_index"));
            m.put("myTickets", myTickets(round, p, true));
            return m;
        }).single();
    }

    private List<Map<String, Object>> myTickets(UUID round, UUID p, boolean drawn) {
        return db.sql("SELECT id, numbers, match_count, prize, claimed_at FROM lottery_tickets WHERE round_id=? AND player_id=? ORDER BY created_at, id")
                .params(round, p).query((rs, i) -> {
                    Map<String, Object> t = new LinkedHashMap<>();
                    t.put("ticketId", rs.getObject("id"));
                    t.put("numbers", numbers(rs, "numbers"));
                    if (drawn) {
                        int match = rs.getInt("match_count");
                        t.put("matchCount", match);
                        t.put("rank", LotteryRules.rank(match));
                        t.put("prize", rs.getLong("prize"));
                        t.put("claimed", rs.getObject("claimed_at") != null);
                    }
                    return t;
                }).list();
    }

    // --- 구매 ----------------------------------------------------------------

    /** 표 한 장. 회차 번호는 화면이 보고 있던 회차 — 그사이 마감됐으면 사지 않고 409. */
    @Transactional
    public BusinessOperations.Result buy(UUID account, int roundNo, List<Integer> picked, String key) {
        List<Integer> numbers = LotteryRules.normalize(picked);
        if (numbers == null)
            throw new ApiProblem(400, "INVALID_NUMBERS", "1~" + LotteryRules.MAX_NUMBER + " 중 서로 다른 번호 " + LotteryRules.PICK + "개를 골라 주세요.");
        var round = db.sql("SELECT id, status, draw_at > now() AS selling, ticket_price FROM lottery_rounds WHERE round_no=? FOR SHARE")
                .param(roundNo).query((rs, i) -> new Object[] {rs.getObject("id", UUID.class), rs.getString("status"), rs.getBoolean("selling"), rs.getLong("ticket_price")})
                .optional().orElseThrow(() -> new ApiProblem(404, "ROUND_NOT_FOUND", "없는 회차입니다."));
        UUID roundId = (UUID) round[0];
        long price = (long) round[3];
        UUID p = player(account, true);
        String request = "lottery:" + roundNo + ":" + numbers.stream().map(String::valueOf).collect(Collectors.joining(","));
        return operations.execute(p, "LOTTERY_TICKET", key, request, 201, op -> {
            if (!"OPEN".equals(round[1]) || !(boolean) round[2])
                throw new ApiProblem(409, "ROUND_CLOSED", "이번 회차 판매가 끝났어요. 다음 회차로 다시 사 주세요.");
            long mine = db.sql("SELECT count(*) FROM lottery_tickets WHERE round_id=? AND player_id=?").params(roundId, p).query(Long.class).single();
            if (mine >= LotteryRules.MAX_TICKETS_PER_ROUND)
                throw new ApiProblem(409, "TICKET_LIMIT", "한 회차에 " + LotteryRules.MAX_TICKETS_PER_ROUND + "장까지 살 수 있어요.",
                        Map.of("maxTicketsPerRound", LotteryRules.MAX_TICKETS_PER_ROUND));
            long balance = db.sql("SELECT coin_balance FROM players WHERE id=?").param(p).query(Long.class).single();
            if (balance < price)
                throw new ApiProblem(422, "INSUFFICIENT_COIN", "냥이 모자랍니다.", Map.of("price", price, "coinBalance", balance));
            long after = db.sql("UPDATE players SET coin_balance=coin_balance-?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                    .params(price, p).query(Long.class).single();
            UUID ticket = UUID.randomUUID();
            db.sql("INSERT INTO lottery_tickets(id,round_id,player_id,numbers,price,business_operation_id) VALUES(?,?,?,CAST(? AS integer[]),?,?)")
                    .params(ticket, roundId, p, pgArray(numbers), price, op).update();
            db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id,business_operation_id) VALUES(?,?,?,?,'LOTTERY_TICKET',?,?)")
                    .params(UUID.randomUUID(), p, -price, after, ticket, op).update();
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("ticketId", ticket);
            body.put("roundNo", roundNo);
            body.put("numbers", numbers);
            body.put("price", price);
            body.put("myTicketCount", mine + 1);
            body.put("coinBalance", after);
            return body;
        });
    }

    // --- 당첨금 받기 (은행 창구) -----------------------------------------------

    /** 아직 받지 않은 당첨금을 한 번에 받는다. 같은 Idempotency-Key 로 다시 보내면 한 번만 들어간다. 받을 게 없으면 409. */
    @Transactional
    public BusinessOperations.Result claim(UUID account, String key) {
        UUID p = player(account, true);
        return operations.execute(p, "LOTTERY_CLAIM", key, "lottery:claim", 201, op -> {
            record Won(UUID ticket, UUID round, int roundNo, long prize) {}
            List<Won> won = db.sql("""
                    SELECT t.id, t.round_id, r.round_no, t.prize FROM lottery_tickets t JOIN lottery_rounds r ON r.id = t.round_id
                    WHERE t.player_id=? AND t.prize > 0 AND t.claimed_at IS NULL ORDER BY r.draw_at, t.id FOR UPDATE OF t
                    """).param(p).query((rs, i) -> new Won(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getInt(3), rs.getLong(4))).list();
            if (won.isEmpty()) throw new ApiProblem(409, "NOTHING_TO_CLAIM", "받을 로또 당첨금이 없어요.");
            // 잠근 표만 (그사이 추첨이 끝난 표는 다음에 받는다)
            db.sql("UPDATE lottery_tickets SET claimed_at=now() WHERE id = ANY(CAST(? AS uuid[]))").param(pgArray(won.stream().map(Won::ticket).toList())).update();
            // 회차마다 원장 한 줄 (reason_id = 회차)
            Map<UUID, Long> byRound = new LinkedHashMap<>();
            for (Won w : won) byRound.merge(w.round(), w.prize(), Long::sum);
            long after = 0, total = 0;
            for (var e : byRound.entrySet()) {
                after = db.sql("UPDATE players SET coin_balance=coin_balance+?,row_version=row_version+1,updated_at=now() WHERE id=? RETURNING coin_balance")
                        .params(e.getValue(), p).query(Long.class).single();
                db.sql("INSERT INTO coin_transactions(id,player_id,amount,balance_after,reason_type,reason_id) VALUES(?,?,?,?,'LOTTERY_PRIZE',?)")
                        .params(UUID.randomUUID(), p, e.getValue(), after, e.getKey()).update();
                total += e.getValue();
            }
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("operationId", op);
            body.put("claimed", total);
            body.put("rounds", won.stream().map(Won::roundNo).distinct().toList());
            body.put("coinBalance", after);
            return body;
        });
    }

    // --- 추첨 ----------------------------------------------------------------

    /** 추첨 결과 한 회차 (섬 알림용). */
    public record Drawn(int roundNo, List<Integer> numbers, LotteryRules.Split split) {}

    /** 추첨 시각이 지난 회차를 오래된 것부터 하나씩 (회차마다 따로 커밋). 스케줄러와 테스트가 부른다. */
    public List<Drawn> drawDue() {
        List<UUID> due = db.sql("SELECT id FROM lottery_rounds WHERE status='OPEN' AND draw_at <= now() ORDER BY draw_at")
                .query(UUID.class).list();
        var done = new ArrayList<Drawn>();
        for (UUID id : due) {
            Drawn d = tx.execute(s -> draw(id).orElse(null));
            if (d != null) done.add(d);
        }
        // 추첨이 끝나면 다음 회차가 늘 열려 있게
        tx.executeWithoutResult(s -> openRound());
        return done;
    }

    private Optional<Drawn> draw(UUID id) {
        var round = db.sql("""
                SELECT round_no, draw_at, seed, carryover FROM lottery_rounds
                WHERE id=? AND status='OPEN' AND draw_at <= now() FOR UPDATE SKIP LOCKED
                """).param(id).query((rs, i) -> new Object[] {rs.getInt(1), rs.getObject(2, OffsetDateTime.class), rs.getString(3), rs.getLong(4)})
                .optional();
        if (round.isEmpty()) return Optional.empty(); // 다른 인스턴스가 추첨 중이거나 이미 끝남
        int roundNo = (int) round.get()[0];
        Instant drawAt = ((OffsetDateTime) round.get()[1]).toInstant();
        String seed = (String) round.get()[2];
        long carryover = (long) round.get()[3];

        record Sold(UUID id, UUID player, long price, List<Integer> numbers) {}
        List<Sold> sold = db.sql("SELECT id, player_id, price, numbers FROM lottery_tickets WHERE round_id=? ORDER BY created_at, id")
                .param(id).query((rs, i) -> new Sold(rs.getObject("id", UUID.class), rs.getObject("player_id", UUID.class), rs.getLong("price"),
                        numbers(rs, "numbers"))).list();
        // 산 사람이 있으면 그중 한 장을 seed 로 골라 그 번호가 당첨 번호 → 1등이 꼭 나온다. 아무도 안 샀으면 당첨자 없음
        Integer picked = sold.isEmpty() ? null : LotteryRules.pickIndex(seed, sold.size());
        List<Integer> winning = picked == null ? LotteryRules.winningNumbers(seed) : sold.get(picked).numbers();

        record Ticket(UUID id, UUID player, long price, int match) {}
        List<Ticket> tickets = sold.stream().map(t -> new Ticket(t.id(), t.player(), t.price(), LotteryRules.matches(t.numbers(), winning))).toList();
        long sales = tickets.stream().mapToLong(Ticket::price).sum();
        int[] winners = new int[3];
        for (Ticket t : tickets) {
            int rank = LotteryRules.rank(t.match());
            if (rank > 0) winners[rank - 1]++;
        }
        LotteryRules.Split split = LotteryRules.split(sales, carryover, winners);

        // 추첨이 끝나면 바로 다음 회차가 있게 (이월은 없음)
        nextRoundAfter(drawAt);

        Map<UUID, Long> prizeByPlayer = new LinkedHashMap<>();
        for (Ticket t : tickets) {
            int rank = LotteryRules.rank(t.match());
            long prize = rank > 0 ? split.tiers().get(rank - 1).each() : 0;
            db.sql("UPDATE lottery_tickets SET match_count=?, prize=? WHERE id=?").params(t.match(), prize, t.id()).update();
            if (prize > 0) prizeByPlayer.merge(t.player(), prize, Long::sum);
        }
        // 당첨금은 여기서 지갑에 넣지 않는다 — 은행에 와서 받는다 (claim)
        db.sql("""
                UPDATE lottery_rounds SET status='DRAWN', sales=?, winning_numbers=CAST(? AS integer[]), prizes_json=CAST(? AS jsonb),
                       bank_cut=?, leftover=?, picked_ticket_index=?, drawn_at=now()
                WHERE id=?
                """).params(sales, pgArray(winning), prizesJson(split), split.bankCut(), split.leftover(), picked, id).update();
        // 📱 표를 산 회원마다 메일 한 통 (같은 추첨 트랜잭션 · 회차마다 한 번)
        Map<UUID, int[]> byPlayer = new LinkedHashMap<>(); // [산 표, 당첨 표]
        for (Ticket t : tickets) {
            int[] c = byPlayer.computeIfAbsent(t.player(), k -> new int[2]);
            c[0]++;
            if (LotteryRules.rank(t.match()) > 0) c[1]++;
        }
        String numbers = String.join(" · ", winning.stream().map(String::valueOf).toList());
        byPlayer.forEach((p, c) -> {
            long prize = prizeByPlayer.getOrDefault(p, 0L);
            boolean won = prize > 0;
            mail.send(p, com.ssafy.seoulisland.mail.MailService.Kind.LOTTERY_RESULT,
                    won ? "🎉 로또 " + roundNo + "회 당첨!" : "로또 " + roundNo + "회 결과",
                    won ? c[0] + "장 중 " + c[1] + "장이 당첨됐어요! 동글서울 은행에 가서 " + prize + "냥을 받아 가세요. 당첨 번호 " + numbers
                        : "아쉽게도 " + c[0] + "장 모두 당첨되지 않았어요. 당첨 번호 " + numbers,
                    Map.of("roundNo", roundNo, "numbers", winning, "tickets", c[0], "won", c[1], "prize", prize), "lotto:" + id);
        });
        // 📢 게임 공지 (같은 추첨 트랜잭션 · 회차마다 한 번): 섬에 있으면 바로, 없던 회원은 다음에 들어올 때 뜬다
        StringBuilder result = new StringBuilder("당첨 번호 " + numbers);
        for (LotteryRules.Tier t : split.tiers()) {
            result.append(t.rank() == 1 ? " · " : ", ").append(t.rank()).append("등 ").append(t.winners()).append("명");
        }
        if (split.tiers().get(0).winners() > 0) result.append(" · 1등은 동글서울 은행에서 ").append(LotteryRules.FIRST_PRIZE).append("냥을 받아요");
        notices.post(com.ssafy.seoulisland.notice.GameNoticeService.Kind.LOTTO, "로또 " + roundNo + "회 추첨 결과", result.toString(),
                Map.of("roundNo", roundNo, "numbers", winning, "winners", split.tiers().stream().map(LotteryRules.Tier::winners).toList()),
                "lotto:" + roundNo);
        return Optional.of(new Drawn(roundNo, winning, split));
    }

    private String prizesJson(LotteryRules.Split split) {
        return json.writeValueAsString(split.tiers());
    }

    // --- 회차 만들기 ---------------------------------------------------------

    /** 지금 파는 회차. 없으면 다음 추첨 시각으로 하나 만든다. 호출자 트랜잭션 안에서 부른다. */
    private UUID openRound() {
        var found = findOpen();
        if (found.isPresent()) return found.get();
        lockRounds();
        return findOpen().orElseGet(() -> create(LotteryRules.nextDrawAfter(clock.instant(), drawTime, zone, roundMinutes)));
    }

    /** 회차 만들기를 한 번에 하나만 (round_no = MAX + 1 이 겹치지 않게). 트랜잭션이 끝나면 풀린다. */
    private void lockRounds() {
        db.sql("SELECT pg_advisory_xact_lock(?)").param(ROUND_LOCK).query((rs, i) -> 1).single();
    }

    private Optional<UUID> findOpen() {
        return db.sql("SELECT id FROM lottery_rounds WHERE status='OPEN' AND draw_at > now() ORDER BY draw_at LIMIT 1").query(UUID.class).optional();
    }

    /** drawAt 바로 다음 회차. 아직 없으면 만든다. */
    private UUID nextRoundAfter(Instant drawAt) {
        var sql = "SELECT id FROM lottery_rounds WHERE draw_at > ? ORDER BY draw_at LIMIT 1";
        OffsetDateTime at = drawAt.atOffset(ZoneOffset.UTC);
        var found = db.sql(sql).param(at).query(UUID.class).optional();
        if (found.isPresent()) return found.get();
        lockRounds();
        Instant after = clock.instant().isAfter(drawAt) ? clock.instant() : drawAt;
        return db.sql(sql).param(at).query(UUID.class).optional()
                .orElseGet(() -> create(LotteryRules.nextDrawAfter(after, drawTime, zone, roundMinutes)));
    }

    private UUID create(Instant drawAt) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String seed = HexFormat.of().formatHex(bytes);
        UUID id = UUID.randomUUID();
        db.sql("""
                INSERT INTO lottery_rounds(id, round_no, draw_at, ticket_price, seed, seed_hash)
                VALUES (?, (SELECT COALESCE(MAX(round_no), 0) + 1 FROM lottery_rounds), ?, ?, ?, ?)
                """).params(id, drawAt.atOffset(ZoneOffset.UTC), LotteryRules.TICKET_PRICE, seed, LotteryRules.sha256Hex(seed)).update();
        return id;
    }

    // --- 도우미 --------------------------------------------------------------

    private UUID player(UUID account, boolean lock) {
        return db.sql("SELECT id FROM players WHERE account_id=?" + (lock ? " FOR UPDATE" : "")).param(account).query(UUID.class).optional()
                .orElseThrow(() -> new ApiProblem(401, "AUTH_REQUIRED", "플레이어를 찾을 수 없습니다."));
    }

    private static List<Integer> numbers(ResultSet rs, String column) throws SQLException {
        return Arrays.asList((Integer[]) rs.getArray(column).getArray());
    }

    private static String pgArray(Iterable<?> values) {
        var b = new StringBuilder("{");
        for (Object v : values) b.append(b.length() > 1 ? "," : "").append(v);
        return b.append('}').toString();
    }
}
