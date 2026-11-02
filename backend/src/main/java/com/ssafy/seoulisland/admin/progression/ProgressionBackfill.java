package com.ssafy.seoulisland.admin.progression;

import com.ssafy.seoulisland.admin.AdminReason;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.game.xp.GameXpService;
import com.ssafy.seoulisland.game.xp.GameXpService.Award;
import com.ssafy.seoulisland.kart.KartXp;
import com.ssafy.seoulisland.mvp.ApiProblem;
import com.ssafy.seoulisland.survival.BattleStore;
import com.ssafy.seoulisland.survival.BattleXp;

/**
 * 기존 사용자 이전 (3번 작업 8단계) — 관리자가 고른 출처만, 신뢰할 수 있는 서버 결과만 제한적으로 공통 경험치로 바꾼다.
 *
 * <ul>
 *   <li>출처: {@code BATTLE} (battle_results + finished 경기), {@code KART_ROOM} (kart_room_results 완주 판).
 *       클라이언트가 보낸 옛 기록 · F1 · 서버 판정이 없는 기록은 소급하지 않는다.</li>
 *   <li>연동 뒤 지급과 같은 규칙 · 같은 sourceId 를 쓰므로 이미 받은 판은 0 (UNIQUE) — 기존 경험치 · 레벨에 중복이 생기지 않는다.</li>
 *   <li>미완주(DNF) · 이탈 여부를 모르는 옛 줄은 넘긴다 (보수적으로). 받은 칭호는 회수하지 않는다.</li>
 *   <li>만든 원장 줄의 시각은 원래 경기 시각으로 되돌려, 진행 중 시즌 점수 · 오늘 한도를 부풀리지 않는다 (지난 시즌 판은 지난 시즌으로).</li>
 *   <li>레이싱 리그 RP · 시즌 순위는 건드리지 않는다. dryRun 이면 세기만 한다. 실행은 감사 기록에 남는다.</li>
 * </ul>
 */
@Service
public class ProgressionBackfill {
    public static final List<String> SOURCES = List.of("BATTLE", "KART_ROOM");
    static final int MAX_ROWS = 5_000;

    private final JdbcClient db;
    private final GameXpService xp;
    private final TransactionTemplate tx;
    private final AdminAuditLog audit;

    public ProgressionBackfill(JdbcClient db, GameXpService xp, PlatformTransactionManager manager, AdminAuditLog audit) {
        this.db = db;
        this.xp = xp;
        this.tx = new TransactionTemplate(manager);
        this.audit = audit;
    }

    private record Item(Award award, OffsetDateTime at) {
    }

    public Map<String, Object> run(UUID admin, String source, boolean dryRun, String reason) {
        if (!SOURCES.contains(source)) throw new ApiProblem(400, "INVALID_SOURCE", "소급할 수 있는 출처: " + SOURCES);
        String why = AdminReason.require(reason);
        List<Item> items = "BATTLE".equals(source) ? battle() : kartRoom();
        int pending = 0, granted = 0, xpTotal = 0;
        for (Item it : items) {
            Award a = it.award();
            boolean seen = db.sql("SELECT EXISTS(SELECT 1 FROM game_xp_grants WHERE source_type=? AND source_id=? AND player_id=?)")
                    .params(a.sourceType(), a.sourceId(), a.playerId()).query(Boolean.class).single();
            if (seen) continue;
            pending++;
            if (dryRun) continue;
            Integer gained = tx.execute(status -> {
                GameXpService.XpChange c = xp.grant(a);
                if (c.duplicate()) return 0;
                db.sql("UPDATE game_xp_grants SET created_at=? WHERE source_type=? AND source_id=? AND player_id=?")
                        .params(it.at(), a.sourceType(), a.sourceId(), a.playerId()).update();
                return c.gained();
            });
            if (gained != null) {
                granted++;
                xpTotal += gained;
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("source", source);
        out.put("dryRun", dryRun);
        out.put("candidates", items.size());
        out.put("pending", pending);
        out.put("granted", granted);
        out.put("xp", xpTotal);
        if (!dryRun) tx.executeWithoutResult(s -> audit.record(admin, "GAME_XP_BACKFILL", "GAME_XP", source, why, out));
        else AdminAuditLog.noChange(); // 미리 보기: 바뀐 것 없음
        return out;
    }

    private List<Item> battle() {
        return db.sql("""
                SELECT r.match_id, r.player_id, r.placement, r.kills, r.damage, r.survived, m.finished_at,
                       COUNT(*) OVER (PARTITION BY r.match_id) AS players
                  FROM battle_results r JOIN battle_matches m ON m.id = r.match_id
                 WHERE m.status = 'finished' AND m.finished_at IS NOT NULL
                 ORDER BY m.finished_at LIMIT ?
                """).param(MAX_ROWS).query((rs, i) -> new Item(BattleXp.award(rs.getObject(1, UUID.class),
                        new BattleStore.Row(rs.getObject(2, UUID.class), rs.getInt(3), rs.getInt(4), rs.getLong(5), rs.getDouble(6)), rs.getInt(8)),
                        rs.getObject(7, OffsetDateTime.class))).list();
    }

    private List<Item> kartRoom() {
        return db.sql("""
                SELECT room_id, player_id, rank, finish_time, created_at,
                       COUNT(*) FILTER (WHERE NOT dnf) OVER (PARTITION BY room_id) AS finishers
                  FROM kart_room_results WHERE NOT dnf ORDER BY created_at LIMIT ?
                """).param(MAX_ROWS).query((rs, i) -> new Item(KartXp.room(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), true, false,
                        rs.getInt(3), rs.getLong(6), rs.getBigDecimal(4).doubleValue()), rs.getObject(5, OffsetDateTime.class))).list();
    }
}
