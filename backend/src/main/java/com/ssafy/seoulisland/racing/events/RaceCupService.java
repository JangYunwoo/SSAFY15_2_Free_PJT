package com.ssafy.seoulisland.racing.events;

import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.IsoFields;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.global.error.ApiV1Exception;
import com.ssafy.seoulisland.global.error.ErrorCode;
import com.ssafy.seoulisland.kart.KartTracks;

/**
 * 일일 · 주간 카트 대회 (19단계). 표 없이 날짜로 정한다(서울 시간):
 * <ul>
 * <li>일일 {@code daily-YYYYMMDD}: 그날 00:00~24:00 · 트랙 = 트랙 목록[epochDay % 3]</li>
 * <li>주간 {@code weekly-YYYYWww}: 월~일 · 트랙 = 트랙 목록[(주 번호 + 1) % 3]</li>
 * </ul>
 * 순위는 그 기간 · 그 트랙의 <b>타임어택</b> 기록(아이템 없음 · 모두 같은 카트 성능)에서 플레이어마다 최고 1줄.
 * 기본 카트로 누구나 참가. 끝난 대회만 보상을 받고 (cup_key, player) 유일이라 한 번만:
 * 1위 300 · 2~3위 150 · 4~10위 80 · 그 밖 참가 20.
 */
@Service
public class RaceCupService {
    public static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");
    static final String OPERATION_TYPE = "RACE_CUP";
    private static final Pattern DAILY = Pattern.compile("^daily-(\\d{8})$"), WEEKLY = Pattern.compile("^weekly-(\\d{4})W(\\d{2})$");

    private final JdbcClient db;
    private final TransactionTemplate tx;
    Supplier<Instant> clock = Instant::now;

    public RaceCupService(JdbcClient db, PlatformTransactionManager txManager) {
        this.db = db;
        this.tx = new TransactionTemplate(txManager);
    }

    public record Cup(String key, String kind, String trackId, Instant startsAt, Instant endsAt) {
    }

    static List<String> tracks() { return new ArrayList<>(KartTracks.all().keySet()); }

    static Cup daily(LocalDate day) {
        String track = tracks().get((int) Math.floorMod(day.toEpochDay(), tracks().size()));
        return new Cup("daily-" + day.format(DateTimeFormatter.BASIC_ISO_DATE), "DAILY", track,
                day.atStartOfDay(SEOUL).toInstant(), day.plusDays(1).atStartOfDay(SEOUL).toInstant());
    }

    static Cup weekly(LocalDate anyDay) {
        LocalDate monday = anyDay.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        int week = monday.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR), year = monday.get(IsoFields.WEEK_BASED_YEAR);
        String track = tracks().get(Math.floorMod(week + 1, tracks().size()));
        return new Cup("weekly-%04dW%02d".formatted(year, week), "WEEKLY", track,
                monday.atStartOfDay(SEOUL).toInstant(), monday.plusWeeks(1).atStartOfDay(SEOUL).toInstant());
    }

    static Cup parse(String key) {
        Matcher d = DAILY.matcher(key == null ? "" : key);
        if (d.matches()) return daily(LocalDate.parse(d.group(1), DateTimeFormatter.BASIC_ISO_DATE));
        Matcher w = WEEKLY.matcher(key == null ? "" : key);
        if (w.matches()) {
            LocalDate monday = LocalDate.of(Integer.parseInt(w.group(1)), 1, 4).with(IsoFields.WEEK_OF_WEEK_BASED_YEAR, Integer.parseInt(w.group(2)))
                    .with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            Cup c = weekly(monday);
            if (c.key().equals(key)) return c;
        }
        throw ApiV1Exception.of(ErrorCode.INVALID_REQUEST);
    }

    static long reward(int rank) {
        return rank == 1 ? 300 : rank <= 3 ? 150 : rank <= 10 ? 80 : 20;
    }

    record Standing(UUID player, String nickname, int rank, BigDecimal time) {
    }

    List<Standing> standings(Cup c) {
        return db.sql("""
                WITH best AS (
                  SELECT DISTINCT ON (r.player_id) r.player_id, r.finish_time, r.created_at, r.race_id FROM kart_races r
                  WHERE r.track_id = ? AND r.mode = 'TIME_ATTACK' AND NOT r.dnf AND r.created_at >= ? AND r.created_at < ?
                  ORDER BY r.player_id, r.finish_time, r.created_at, r.race_id)
                SELECT b.player_id, p.nickname, RANK() OVER (ORDER BY b.finish_time) AS rnk, b.finish_time
                FROM best b JOIN players p ON p.id = b.player_id ORDER BY b.finish_time, b.created_at, b.race_id
                """).params(c.trackId(), c.startsAt().atOffset(ZoneOffset.UTC), c.endsAt().atOffset(ZoneOffset.UTC))
                .query((rs, i) -> new Standing(rs.getObject(1, UUID.class), rs.getString(2), rs.getInt(3), rs.getBigDecimal(4))).list();
    }

    Map<String, Object> view(Cup c, UUID me, Instant now) {
        List<Standing> all = standings(c);
        Standing mine = all.stream().filter(s -> s.player().equals(me)).findFirst().orElse(null);
        List<Map<String, Object>> top = new ArrayList<>();
        for (Standing s : all.subList(0, Math.min(10, all.size())))
            top.add(Map.of("rank", s.rank(), "nickname", s.nickname(), "time", s.time().doubleValue(), "me", s.player().equals(me)));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("key", c.key()); out.put("kind", c.kind()); out.put("trackId", c.trackId());
        out.put("startsAt", c.startsAt().toString()); out.put("endsAt", c.endsAt().toString());
        boolean ended = !now.isBefore(c.endsAt());
        out.put("ended", ended); out.put("entries", all.size()); out.put("top", top);
        out.put("mine", mine == null ? null : Map.of("rank", mine.rank(), "time", mine.time().doubleValue(), "reward", reward(mine.rank())));
        boolean claimed = db.sql("SELECT EXISTS (SELECT 1 FROM race_cup_claims WHERE cup_key=? AND player_id=?)").params(c.key(), me).query(Boolean.class).single();
        out.put("claimed", claimed); out.put("claimable", ended && mine != null && !claimed);
        return out;
    }

    /** 지금 열린 일일 · 주간 + 받을 수 있는 지난 대회(어제 · 지난주). */
    public Map<String, Object> current(UUID me) {
        Instant now = clock.get();
        LocalDate today = now.atZone(SEOUL).toLocalDate();
        return Map.of("now", now.toString(), "open", List.of(view(daily(today), me, now), view(weekly(today), me, now)),
                "previous", List.of(view(daily(today.minusDays(1)), me, now), view(weekly(today.minusWeeks(1)), me, now)));
    }

    /** 끝난 대회 보상 받기. 같은 대회 두 번째부터는 처음 결과(replay=true)만. */
    public Map<String, Object> claim(UUID me, String key) {
        Cup c = parse(key);
        Instant now = clock.get();
        if (now.isBefore(c.endsAt())) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "대회가 끝난 뒤에 받을 수 있어요.");
        if (now.isAfter(c.endsAt().plusSeconds(14L * 24 * 3600))) throw ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "보상 받을 기간이 지났어요.");
        var prior = previous(c.key(), me);
        if (prior != null) return prior;
        Standing mine = standings(c).stream().filter(s -> s.player().equals(me)).findFirst()
                .orElseThrow(() -> ApiV1Exception.of(ErrorCode.INVALID_STATE_TRANSITION, "이 대회 기록이 없어요."));
        long coins = reward(mine.rank());
        try {
            return tx.execute(status -> {
                Long balance = db.sql("SELECT coin_balance FROM players WHERE id=? FOR UPDATE").param(me).query(Long.class).single();
                var again = previous(c.key(), me);
                if (again != null) return again;
                UUID op = UUID.randomUUID(), row = UUID.randomUUID();
                var at = now.atOffset(ZoneOffset.UTC);
                db.sql("INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at) VALUES (?, ?, ?, ?, ?, 'COMMITTED', ?)")
                        .params(op, me, OPERATION_TYPE, c.key(), "0".repeat(64), at).update();
                db.sql("INSERT INTO race_cup_claims(id, cup_key, player_id, business_operation_id, rank, best_time, awarded_coins, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
                        .params(row, c.key(), me, op, mine.rank(), mine.time(), coins, at).update();
                long total = db.sql("UPDATE players SET coin_balance = coin_balance + ?, row_version = row_version + 1, updated_at = now() WHERE id = ? RETURNING coin_balance")
                        .params(coins, me).query(Long.class).single();
                db.sql("INSERT INTO coin_transactions(id, player_id, amount, balance_after, reason_type, reason_id, business_operation_id, leg_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                        .params(UUID.randomUUID(), me, coins, total, CoinReasonType.GAME_REWARD.name(), row, op, CoinLegType.PRIMARY.name(), at).update();
                return Map.<String, Object>of("key", c.key(), "rank", mine.rank(), "awardedCoins", coins, "totalCoins", total, "replay", false, "balanceBefore", balance);
            });
        } catch (DuplicateKeyException e) { // 동시에 두 번 → 먼저 들어간 결과
            var won = previous(c.key(), me);
            if (won != null) return won;
            throw e;
        }
    }

    private Map<String, Object> previous(String key, UUID me) {
        return db.sql("SELECT rank, awarded_coins FROM race_cup_claims WHERE cup_key=? AND player_id=?").params(key, me)
                .query((rs, i) -> Map.<String, Object>of("key", key, "rank", rs.getInt(1), "awardedCoins", rs.getLong(2), "replay", true))
                .optional().orElse(null);
    }
}
