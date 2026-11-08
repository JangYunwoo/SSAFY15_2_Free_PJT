package com.ssafy.seoulisland.attendance;

import java.sql.Date;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.attendance.AttendanceRewards.Reward;
import com.ssafy.seoulisland.economy.CoinLedger;
import com.ssafy.seoulisland.economy.CoinLegType;
import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.game.title.PlayerTitleService;
import com.ssafy.seoulisland.mvp.CustomizationCatalog;

/**
 * 📅 7일 연속 출석 보상 (회원만). 규칙 · 보상표는 {@link AttendanceRewards}.
 *
 * <ul>
 *   <li>{@link #view}: 14칸 달력 (n일째 보상 · 도장 찍힌 칸 · 오늘 받을 수 있는지)</li>
 *   <li>{@link #claim}: 오늘 칸 받기. attendance_claims (player_id, claim_date) 기본 키가 같은 날 두 번 받기를 막는다.
 *       냥은 원장(QUEST_REWARD) · 옷 · 얼굴 · 머리는 customization_stock · 칭호는 player_titles. 이미 가진 것은 냥으로 바꿔 준다.</li>
 * </ul>
 */
@Service
public class AttendanceService {
    static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final JdbcClient db;
    private final CoinLedger ledger;
    private final PlayerTitleService titles;
    private final CustomizationCatalog items;

    public AttendanceService(JdbcClient db, CoinLedger ledger, PlayerTitleService titles, CustomizationCatalog items) {
        this.db = db;
        this.ledger = ledger;
        this.titles = titles;
        this.items = items;
        // 보상표 아이템 · 머리가 카탈로그에 없으면 시작할 때 바로 실패 (없는 아이템이면 CustomizationCatalog 가 던짐)
        for (Reward r : AttendanceRewards.REWARDS) {
            r.items().forEach(items::item);
            if (r.hairMale() != null) items.item(r.hairMale());
            if (r.hairFemale() != null) items.item(r.hairFemale());
        }
    }

    private record State(int streak, LocalDate last) {}

    /** 캐릭터 성별 · 사람인지 (base_look · 캐릭터를 아직 안 만들었으면 남자 사람) */
    private record Look(String gender, boolean human) {}

    private Look look(UUID player) {
        return db.sql("SELECT base_look->>'gender', base_look->>'type' FROM player_customization WHERE player_id=?").param(player)
                .query((rs, i) -> new Look("f".equals(rs.getString(1)) ? "f" : "m", rs.getString(2) == null || "human".equals(rs.getString(2))))
                .optional().orElse(new Look("m", true));
    }

    /** 이 주민이 받는 아이템: 정해진 아이템 + 성별에 맞는 머리 */
    private static List<String> itemsFor(Reward r, Look look) {
        String hair = r.hairFor(look.gender());
        if (hair == null) return r.items();
        List<String> out = new ArrayList<>(r.items());
        out.add(hair);
        return out;
    }

    private Optional<State> state(UUID player, boolean lock) {
        return db.sql("SELECT streak, last_date FROM player_attendance WHERE player_id=?" + (lock ? " FOR UPDATE" : ""))
                .param(player).query((rs, i) -> new State(rs.getInt(1), rs.getDate(2).toLocalDate())).optional();
    }

    public Map<String, Object> view(UUID player) {
        return view(player, LocalDate.now(KST));
    }

    /** { today, day(오늘 받을 · 받은 칸), claimedToday, stamped(도장 찍힌 칸 수), days: [{ day, coins, items(성별 머리 포함), title, big }] } */
    Map<String, Object> view(UUID player, LocalDate today) {
        State s = state(player, false).orElse(new State(0, null));
        Look look = look(player);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("today", today.toString());
        m.put("day", AttendanceRewards.dayFor(s.streak(), s.last(), today));
        m.put("claimedToday", today.equals(s.last()));
        m.put("stamped", AttendanceRewards.stamped(s.streak(), s.last(), today));
        List<Map<String, Object>> days = new ArrayList<>();
        for (Reward r : AttendanceRewards.REWARDS) {
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("day", r.day());
            d.put("coins", r.coins());
            d.put("items", itemsFor(r, look).stream().map(this::item).toList());
            d.put("title", r.titleLabel());
            d.put("big", r.big());
            days.add(d);
        }
        m.put("days", days);
        return m;
    }

    private Map<String, Object> item(String id) {
        return Map.of("id", id, "name", items.item(id).path("name").asString());
    }

    @Transactional
    public Map<String, Object> claim(UUID player) {
        return claim(player, LocalDate.now(KST));
    }

    /**
     * 오늘 칸 받기 → view + claimed { day, coins, items: [{ id, name }], title, swapped(이미 있어 냥으로 바꾼 개수) } + coinBalance.
     * 오늘 이미 받았으면 claimed = null (두 번 주지 않음).
     */
    @Transactional
    Map<String, Object> claim(UUID player, LocalDate today) {
        State s = state(player, true).orElse(new State(0, null));
        int day = AttendanceRewards.dayFor(s.streak(), s.last(), today);
        Reward r = AttendanceRewards.of(day);
        int first = db.sql("INSERT INTO attendance_claims(player_id, claim_date, day) VALUES (?,?,?) ON CONFLICT DO NOTHING")
                .params(player, Date.valueOf(today), day).update();
        if (first == 0) {
            Map<String, Object> m = new LinkedHashMap<>(view(player, today));
            m.put("claimed", null);
            return m;
        }
        db.sql("""
                INSERT INTO player_attendance(player_id, streak, last_date, updated_at) VALUES (?,?,?,now())
                ON CONFLICT (player_id) DO UPDATE SET streak = EXCLUDED.streak, last_date = EXCLUDED.last_date, updated_at = now()
                """).params(player, day, Date.valueOf(today)).update();

        int coins = r.coins(), swapped = 0;
        List<Map<String, Object>> got = new ArrayList<>();
        Look look = look(player);
        for (String id : r.items()) {
            if (giveItem(player, id)) got.add(item(id));
            else { coins += AttendanceRewards.FALLBACK_COINS; swapped++; }
        }
        String hair = r.hairFor(look.gender());
        if (hair != null) { // 동물 주민은 머리를 못 써서 냥으로
            if (look.human() && giveItem(player, hair)) got.add(item(hair));
            else { coins += AttendanceRewards.FALLBACK_COINS; swapped++; }
        }
        String title = null;
        if (r.titleCode() != null) {
            if (titles.grantCollection(player, r.titleCode(), null, r.titleLabel())) title = r.titleLabel();
            else { coins += AttendanceRewards.FALLBACK_COINS; swapped++; }
        }
        String firstItem = got.isEmpty() ? null : (String) got.getFirst().get("id");
        db.sql("UPDATE attendance_claims SET coins=?, item_code=?, title_code=? WHERE player_id=? AND claim_date=?")
                .params(coins, firstItem, title == null ? null : r.titleCode(), player, Date.valueOf(today)).update();

        Long balance = coins > 0 ? pay(player, coins, today) : null;
        Map<String, Object> claimed = new LinkedHashMap<>();
        claimed.put("day", day);
        claimed.put("coins", coins);
        claimed.put("items", got);
        claimed.put("title", title);
        claimed.put("swapped", swapped);
        Map<String, Object> m = new LinkedHashMap<>(view(player, today));
        m.put("claimed", claimed);
        if (balance != null) m.put("coinBalance", balance);
        return m;
    }

    /** 옷장에 넣음 → 처음이면 true (이미 있으면 false) */
    private boolean giveItem(UUID player, String id) {
        return db.sql("INSERT INTO customization_stock(player_id,item_code,quantity) VALUES(?,?,1) ON CONFLICT DO NOTHING")
                .params(player, id).update() > 0;
    }

    private long pay(UUID player, int coins, LocalDate today) {
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, 'ATTENDANCE_REWARD', ?, ?, 'COMMITTED', now())""")
                .params(op, player, "attendance:" + today, "0".repeat(64)).update();
        return ledger.credit(player, coins, CoinReasonType.QUEST_REWARD, op, op, CoinLegType.PRIMARY);
    }
}
