package com.ssafy.seoulisland.quest;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.economy.CoinReasonType;
import com.ssafy.seoulisland.farm.FarmInventory;
import com.ssafy.seoulisland.island.IslandPositions;
import com.ssafy.seoulisland.mail.MailService;
import com.ssafy.seoulisland.mvp.QuestService;
import com.ssafy.seoulisland.quest.LetterCatalog.Category;
import com.ssafy.seoulisland.quest.LetterCatalog.Letter;

/**
 * 주민 편지 퀘스트 (새 퀘스트 1차).
 * <ul>
 *   <li>{@link #next}: 처음이면 starter 편지를 한꺼번에, 그 뒤엔 열린 편지가 {@link #OPEN_MAX}통 미만일 때 하나씩
 *       폰 메일(NPC_LETTER)로 보낸다. 직전에 보낸 편지와 다른 종류를 먼저 고른다 (산발적으로).
 *       이미 해 둔 일(면허가 이미 있음)의 편지는 보내지 않고 조용히 넘긴다.</li>
 *   <li>{@link #list}: 열린 편지마다 '편지가 온 뒤'의 증거를 보고 끝났으면 done_at 을 채우고
 *       {@link LetterCatalog#REWARD_COINS}냥을 준다 (편지를 읽었는지는 따지지 않음).</li>
 * </ul>
 * 언제 다음 편지를 부를지(끝내고 30~60초 · 오래 안 하면 하나 더)는 화면 쪽 편지 시계(letterQuest.js)가 정한다.
 */
@Service
public class LetterService {
    /** 한 번에 열려 있을 수 있는 편지 수 (starter 3통이 한꺼번에 와도 들어가게) */
    public static final int OPEN_MAX = 3;
    /** 야경 편지: 섬 시각 저녁 6시~9시 · 서버와 화면 시계 차이 여유 (시간) */
    static final double NIGHT_VIEW_FROM = 18, NIGHT_VIEW_TO = 21, HOUR_SLACK = 0.3;
    /** 야경 편지: 남산타워 입구(퀘스트 체크포인트 BUGAK_NIGHT 자리)에서 이만큼 더 떨어져도 인정 */
    static final double POSITION_SLACK = 4.0;
    static final String GOLDEN_STRAWBERRY_ITEM = "CROP_GOLDEN_STRAWBERRY";

    private final JdbcClient db;
    private final MailService mail;
    private final FarmInventory inventory;
    private final IslandPositions positions;

    public LetterService(JdbcClient db, MailService mail, FarmInventory inventory, IslandPositions positions) {
        this.db = db; this.mail = mail; this.inventory = inventory; this.positions = positions;
    }

    private record Row(String code, Instant sentAt, Instant doneAt) {}

    private List<Row> rows(UUID player) {
        return db.sql("SELECT code,sent_at,done_at FROM npc_letters WHERE player_id=? ORDER BY sent_at, code")
                .param(player)
                .query((rs, i) -> new Row(rs.getString(1), rs.getTimestamp(2).toInstant(),
                        rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant()))
                .list().stream()
                // 같은 순간에 함께 보낸 편지(처음 3통)는 편지 목록 순서대로
                .sorted(java.util.Comparator.comparing(Row::sentAt).thenComparingInt(r -> catalogIndex(r.code())))
                .toList();
    }

    private static int catalogIndex(String code) {
        for (int i = 0; i < LetterCatalog.LETTERS.size(); i++) if (LetterCatalog.LETTERS.get(i).code().equals(code)) return i;
        return Integer.MAX_VALUE;
    }

    /** 열린 편지의 완료를 확인(끝났으면 보상)하고 { letters: [...], open, max, remaining, coinBalance? } */
    @Transactional
    public Map<String, Object> list(UUID player) {
        Long balance = null;
        for (Row row : rows(player)) {
            if (row.doneAt() != null) continue;
            Optional<Letter> letter = LetterCatalog.find(row.code()).filter(l -> done(player, l, row.sentAt()));
            if (letter.isEmpty()) continue;
            int closed = db.sql("UPDATE npc_letters SET done_at=now(), reward_coins=? WHERE player_id=? AND code=? AND done_at IS NULL")
                    .params(LetterCatalog.REWARD_COINS, player, row.code()).update();
            if (closed == 1) balance = reward(player, row.code());
        }
        List<Map<String, Object>> out = new ArrayList<>();
        int open = 0;
        for (Row row : rows(player)) {
            Optional<Letter> letter = LetterCatalog.find(row.code());
            if (letter.isEmpty()) continue;
            if (row.doneAt() == null) open++;
            out.add(view(letter.get(), row));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("letters", out);
        result.put("open", open);
        result.put("max", OPEN_MAX);
        result.put("remaining", LetterCatalog.LETTERS.size() - out.size());
        if (balance != null) result.put("coinBalance", balance);
        return result;
    }

    /** 편지 하나 끝낸 보상 → 지급 뒤 냥 잔액 (business_operations 키가 편지마다 하나라 두 번 안 줌) */
    private long reward(UUID player, String code) {
        UUID op = UUID.randomUUID();
        db.sql("""
                INSERT INTO business_operations(id, actor_player_id, operation_type, idempotency_key, request_hash, status, created_at)
                VALUES (?, ?, 'NPC_LETTER_REWARD', ?, ?, 'COMMITTED', now())""")
                .params(op, player, "letter:" + code, "0".repeat(64)).update();
        return inventory.credit(player, LetterCatalog.REWARD_COINS, CoinReasonType.QUEST_REWARD.name(), op, op);
    }

    /**
     * 다음 편지 → list 결과 + sent (이번에 보낸 code 목록 · 없으면 빈 목록).
     * 처음이면 starter 편지를 한꺼번에, 아니면 열린 편지가 가득이 아닐 때 하나.
     */
    @Transactional
    public Map<String, Object> next(UUID player) {
        Map<String, Object> now = list(player);
        List<Row> sent = rows(player);
        List<String> out = new ArrayList<>();
        if (sent.isEmpty()) {
            for (Letter l : LetterCatalog.LETTERS) if (l.starter()) send(player, l, out);
            return withSent(list(player), out);
        }
        if ((int) now.get("open") >= OPEN_MAX) return withSent(now, out);
        Category last = LetterCatalog.find(sent.get(sent.size() - 1).code()).map(Letter::category).orElse(null);
        List<Letter> left = LetterCatalog.LETTERS.stream()
                .filter(l -> sent.stream().noneMatch(r -> r.code().equals(l.code()))).toList();
        // 이미 해 둔 일의 편지는 조용히 넘기고 그다음 것을 고른다
        for (Letter pick : orderedPicks(left, last)) {
            if (send(player, pick, out)) break;
        }
        return withSent(list(player), out);
    }

    private static List<Letter> orderedPicks(List<Letter> left, Category last) {
        List<Letter> picks = new ArrayList<>(left.stream().filter(l -> l.category() != last).toList());
        picks.addAll(left.stream().filter(l -> l.category() == last).toList());
        return picks;
    }

    /** 편지 한 통 보내기 · 이미 해 둔 일이면 메일 없이 끝난 것으로 기록 (보상 없음) → 실제로 보냈으면 true */
    private boolean send(UUID player, Letter l, List<String> out) {
        if (alreadyDone(player, l)) {
            db.sql("INSERT INTO npc_letters(player_id,code,done_at,reward_coins) VALUES (?,?,now(),0) ON CONFLICT DO NOTHING")
                    .params(player, l.code()).update();
            return false;
        }
        int inserted = db.sql("INSERT INTO npc_letters(player_id,code) VALUES (?,?) ON CONFLICT DO NOTHING")
                .params(player, l.code()).update();
        if (inserted != 1) return false;
        mail.send(player, MailService.Kind.NPC_LETTER, l.title(), l.body(),
                Map.of("letter", l.code(), "sender", l.sender(), "action", l.action()), "letter:" + l.code());
        out.add(l.code());
        return true;
    }

    private static Map<String, Object> withSent(Map<String, Object> list, List<String> codes) {
        Map<String, Object> out = new LinkedHashMap<>(list);
        out.put("sent", codes);
        return out;
    }

    private static Map<String, Object> view(Letter l, Row row) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("code", l.code());
        m.put("sender", l.sender());
        m.put("face", l.face());
        m.put("task", l.task());
        m.put("category", l.category().name());
        m.put("title", l.title());
        m.put("body", l.body());
        m.put("action", l.action());
        m.put("reward", LetterCatalog.REWARD_COINS);
        m.put("sentAt", row.sentAt().toString());
        m.put("done", row.doneAt() != null);
        return m;
    }

    /** 편지를 보내기 전에 이미 해 둔 일인가 (한 번 하면 끝인 것만: 면허) */
    boolean alreadyDone(UUID player, Letter letter) {
        return letter.done() == LetterCatalog.Done.LICENSE_PASSED
                && db.sql("SELECT EXISTS(SELECT 1 FROM driving_license_tests WHERE player_id=? AND status='PASSED')")
                        .param(player).query(Boolean.class).single();
    }

    /** 편지가 온 뒤의 증거로 끝났는가 */
    boolean done(UUID player, Letter letter, Instant sentAt) {
        Timestamp since = Timestamp.from(sentAt);
        return switch (letter.done()) {
            case GOLDEN_STRAWBERRY -> db.sql("""
                    SELECT EXISTS(SELECT 1 FROM item_transactions t JOIN item_definitions d ON d.id=t.item_definition_id
                     WHERE t.player_id=? AND t.reason_type='FARM_HARVEST' AND d.code=? AND t.quantity_delta>0 AND t.created_at>=?)
                    """).params(player, GOLDEN_STRAWBERRY_ITEM, since).query(Boolean.class).single();
            case FISH_CAUGHT -> db.sql("""
                    SELECT count(*) FROM sea_fish_catches WHERE player_id=? AND caught_at>=? AND status IN ('OWNED','SOLD','BUSINESS')
                    """).params(player, since).query(Integer.class).single() >= LetterCatalog.FISH_NEEDED;
            // 야경은 목록을 볼 때가 아니라 전망대에서 내려올 때 화면이 알려 줌 ({@link #nightViewSeen})
            case NIGHT_VIEW -> false;
            case LICENSE_PASSED -> db.sql("""
                    SELECT EXISTS(SELECT 1 FROM driving_license_tests WHERE player_id=? AND status='PASSED' AND finished_at>=?)
                    """).params(player, since).query(Boolean.class).single();
            case NEW_DRAWN_CAR -> db.sql("""
                    SELECT EXISTS(SELECT 1 FROM drawn_vehicles WHERE owner_player_id=? AND deleted_at IS NULL AND created_at>=?)
                    """).params(player, since).query(Boolean.class).single();
        };
    }

    /**
     * 남산타워 전망대에서 야경을 보고 내려옴 (화면이 전망대 구경이 끝날 때 부름).
     * 열린 야경 편지가 있고, 지금 저녁 6~9시 · 서버가 아는 위치가 남산타워 입구 근처면 끝 + 보상 → list 결과 + seen
     * (seen=false 면 reason: NOT_OPEN · NOT_EVENING · NOT_AT_NAMSAN)
     */
    @Transactional
    public Map<String, Object> nightViewSeen(UUID player) { return nightViewSeen(player, Instant.now()); }

    Map<String, Object> nightViewSeen(UUID player, Instant now) {
        Row row = rows(player).stream().filter(r -> "NIGHT_VIEW".equals(r.code()) && r.doneAt() == null).findFirst().orElse(null);
        String reason = row == null ? "NOT_OPEN"
                : !eveningHour(QuestService.islandHour(now)) ? "NOT_EVENING"
                : !atNamsanInEvening(player, now) ? "NOT_AT_NAMSAN" : null;
        Long balance = null;
        if (reason == null) {
            int closed = db.sql("UPDATE npc_letters SET done_at=now(), reward_coins=? WHERE player_id=? AND code='NIGHT_VIEW' AND done_at IS NULL")
                    .params(LetterCatalog.REWARD_COINS, player).update();
            if (closed == 1) balance = reward(player, "NIGHT_VIEW");
        }
        Map<String, Object> out = new LinkedHashMap<>(list(player));
        if (balance != null) out.put("coinBalance", balance);
        out.put("seen", reason == null);
        if (reason != null) out.put("reason", reason);
        return out;
    }

    /** 야경: 지금 섬 시각이 저녁 6~9시이고, 서버가 아는 바깥 위치가 남산타워 입구 근처인가 (요청 본문 좌표는 믿지 않음) */
    boolean atNamsanInEvening(UUID player, Instant now) {
        if (!eveningHour(QuestService.islandHour(now))) return false;
        double[] at = positions.outdoorPositionOf(player);
        if (at == null) return false;
        return db.sql("""
                SELECT (position->>'x')::float8 AS x, (position->>'z')::float8 AS z, radius::float8 AS r
                FROM quest_checkpoints WHERE code='BUGAK_NIGHT' AND active LIMIT 1""")
                .query((rs, i) -> Math.hypot(at[0] - rs.getDouble("x"), at[1] - rs.getDouble("z")) <= rs.getDouble("r") + POSITION_SLACK)
                .optional().orElse(false);
    }

    static boolean eveningHour(double h) {
        return h >= NIGHT_VIEW_FROM - HOUR_SLACK && h < NIGHT_VIEW_TO + HOUR_SLACK;
    }
}
