package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.admin.AdminAuditLog;
import com.ssafy.seoulisland.admin.AdminReason;
import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.island.IslandBroadcast;
import com.ssafy.seoulisland.mvp.ApiProblem;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 공지(TOAST · BANNER) 와 점검 모드 (docs/designs/admin-console.md §4.5).
 *
 * <p>섬 방송은 {@link IslandBroadcast} 로 커밋 뒤에 나간다. 점검 시작 · 예고 · 배너 시작은 5초 주기로 확인한다.
 */
@Service
public class NoticeService {

    private static final Logger log = LoggerFactory.getLogger(NoticeService.class);
    /** 점검 예고: 시작 30 · 10 · 1분 전 */
    static final int[] WARN_MINUTES = {30, 10, 1};

    private final JdbcClient db;
    private final AdminAuditLog audit;
    private final ApplicationEventPublisher events;
    private final MaintenanceGate gate;
    private final Island island;
    private final TransactionTemplate tx;

    public NoticeService(JdbcClient db, AdminAuditLog audit, ApplicationEventPublisher events, MaintenanceGate gate,
                         Island island, PlatformTransactionManager txManager) {
        this.db = db;
        this.audit = audit;
        this.events = events;
        this.gate = gate;
        this.island = island;
        this.tx = new TransactionTemplate(txManager);
    }

    // ---------- 공지 ----------

    public record NewAnnouncement(String kind, String title, String body, Instant startsAt, Instant endsAt) {}

    @Transactional
    public Map<String, Object> announce(UUID admin, NewAnnouncement in) {
        String kind = in == null || in.kind() == null ? "" : in.kind();
        if (!List.of("TOAST", "BANNER").contains(kind) || in.title() == null || in.title().isBlank()
                || in.title().strip().length() > 40 || (in.body() != null && in.body().length() > 200)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "종류(TOAST · BANNER), 제목(40자), 내용(200자)을 확인해 주세요.");
        }
        Instant now = Instant.now();
        Instant starts = kind.equals("TOAST") || in.startsAt() == null ? now : in.startsAt();
        Instant ends = kind.equals("TOAST") ? null : in.endsAt();
        if (ends != null && !ends.isAfter(starts)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "끝나는 시각은 시작 뒤여야 해요.");
        }
        if (kind.equals("BANNER")) {
            // 배너는 동시에 하나: 남아 있는 배너는 내린다
            db.sql("""
                    UPDATE announcements SET cancelled_at = now()
                     WHERE kind = 'BANNER' AND cancelled_at IS NULL AND (ends_at IS NULL OR ends_at > now())
                    """).update();
        }
        UUID id = UUID.randomUUID();
        boolean now_ = !starts.isAfter(now);
        db.sql("""
                INSERT INTO announcements (id, kind, title, body, starts_at, ends_at, announced_at, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """).params(id, kind, in.title().strip(), in.body() == null ? "" : in.body().strip(), Timestamp.from(starts),
                ends == null ? null : Timestamp.from(ends), now_ ? Timestamp.from(now) : null, admin).update();
        String bodyText = in.body() == null ? "" : in.body().strip();
        audit.record(admin, "ANNOUNCE", "ANNOUNCEMENT", id, kind + ": " + in.title().strip(), Map.of("kind", kind,
                "after", Map.of("title", in.title().strip(), "body", bodyText.length() > 100 ? bodyText.substring(0, 100) : bodyText)));
        Map<String, Object> view = announcement(id);
        if (now_) {
            events.publishEvent(new IslandBroadcast(kind.equals("TOAST")
                    ? Map.of("t", "announce", "title", view.get("title"), "body", view.get("body"))
                    : Map.of("t", "banner", "banner", view)));
        }
        return view;
    }

    /** 공지 내리기 · 점검 끝 사유 (2~500자, 9번 2-b) */
    public record Reason(String reason) {}

    @Transactional
    public Map<String, Object> cancel(UUID admin, UUID id, Reason in) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        int n = db.sql("UPDATE announcements SET cancelled_at = now() WHERE id = ? AND cancelled_at IS NULL").param(id).update();
        if (n == 0) {
            if (!db.sql("SELECT EXISTS(SELECT 1 FROM announcements WHERE id = ?)").param(id).query(Boolean.class).single()) {
                throw new ApiProblem(404, "NOT_FOUND", "내릴 공지가 없어요.");
            }
            // 이미 내린 공지: 200 changed:false, 감사 · 방송 없음 (9번 2-c)
            AdminAuditLog.noChange();
            Map<String, Object> same = announcement(id);
            same.put("changed", false);
            return same;
        }
        audit.record(admin, "ANNOUNCE_CANCEL", "ANNOUNCEMENT", id, reason,
                Map.of("before", Map.of("cancelled", false), "after", Map.of("cancelled", true)));
        Map<String, Object> view = announcement(id);
        if ("BANNER".equals(view.get("kind"))) {
            events.publishEvent(new IslandBroadcast(Map.of("t", "banner", "banner", Map.of("id", id, "cancelled", true))));
        }
        view.put("changed", true);
        return view;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> announcements() {
        return db.sql("SELECT id FROM announcements ORDER BY created_at DESC LIMIT 50").query(UUID.class).list().stream()
                .map(this::announcement).toList();
    }

    /** 지금 보여야 하는 배너 (없으면 null) */
    public Map<String, Object> currentBanner() {
        return db.sql("""
                SELECT id FROM announcements
                 WHERE kind = 'BANNER' AND cancelled_at IS NULL AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
                 ORDER BY starts_at DESC LIMIT 1
                """).query(UUID.class).optional().map(this::announcement).orElse(null);
    }

    private Map<String, Object> announcement(UUID id) {
        return db.sql("SELECT id, kind, title, body, starts_at, ends_at, cancelled_at, created_at FROM announcements WHERE id = ?")
                .param(id).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("kind", rs.getString("kind"));
                    m.put("title", rs.getString("title"));
                    m.put("body", rs.getString("body"));
                    m.put("startsAt", iso(rs.getTimestamp("starts_at")));
                    m.put("endsAt", iso(rs.getTimestamp("ends_at")));
                    m.put("cancelledAt", iso(rs.getTimestamp("cancelled_at")));
                    m.put("createdAt", iso(rs.getTimestamp("created_at")));
                    return m;
                }).single();
    }

    // ---------- 점검 ----------

    public record NewMaintenance(Instant startsAt, Instant endsAt, String message) {}

    @Transactional
    public Map<String, Object> scheduleMaintenance(UUID admin, NewMaintenance in) {
        if (in == null || in.endsAt() == null || in.message() == null || in.message().isBlank() || in.message().length() > 200) {
            throw new ApiProblem(400, "INVALID_REQUEST", "예상 종료 시각과 안내 문구(200자)를 넣어 주세요.");
        }
        Instant starts = in.startsAt() == null ? Instant.now() : in.startsAt();
        if (!in.endsAt().isAfter(starts)) {
            throw new ApiProblem(400, "INVALID_REQUEST", "예상 종료는 시작 뒤여야 해요.");
        }
        UUID id = UUID.randomUUID();
        try {
            db.sql("INSERT INTO maintenance_windows (id, starts_at, ends_at, message, created_by) VALUES (?, ?, ?, ?, ?)")
                    .params(id, Timestamp.from(starts), Timestamp.from(in.endsAt()), in.message().strip(), admin).update();
        } catch (DuplicateKeyException e) {
            throw new ApiProblem(409, "MAINTENANCE_EXISTS", "이미 예약되었거나 진행 중인 점검이 있어요. 먼저 끝내 주세요.");
        }
        audit.record(admin, "MAINTENANCE_SCHEDULE", "MAINTENANCE", id, in.message().strip(),
                Map.of("startsAt", starts.toString(), "endsAt", in.endsAt().toString()));
        return maintenance(id);
    }

    @Transactional
    public Map<String, Object> endMaintenance(UUID admin, UUID id, Reason in) {
        String reason = AdminReason.require(in == null ? null : in.reason());
        int n = db.sql("UPDATE maintenance_windows SET ended_at = now(), ended_by = ? WHERE id = ? AND ended_at IS NULL")
                .params(admin, id).update();
        if (n == 0) {
            if (!db.sql("SELECT EXISTS(SELECT 1 FROM maintenance_windows WHERE id = ?)").param(id).query(Boolean.class).single()) {
                throw new ApiProblem(404, "NOT_FOUND", "끝낼 점검이 없어요.");
            }
            // 이미 끝난 점검: 200 changed:false, 감사 · 방송 없음 (9번 2-c)
            AdminAuditLog.noChange();
            Map<String, Object> same = maintenance(id);
            same.put("changed", false);
            return same;
        }
        audit.record(admin, "MAINTENANCE_END", "MAINTENANCE", id, reason,
                Map.of("before", Map.of("ended", false), "after", Map.of("ended", true)));
        events.publishEvent(new IslandBroadcast(Map.of("t", "maintenance", "maintenance", Map.of("active", false))));
        Map<String, Object> done = maintenance(id);
        done.put("changed", true);
        return done;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> maintenances() {
        return db.sql("SELECT id FROM maintenance_windows ORDER BY created_at DESC LIMIT 20").query(UUID.class).list().stream()
                .map(this::maintenance).toList();
    }

    /** 공개 상태: 진행 중이거나 24시간 안에 시작할 점검 (없으면 null) */
    public Map<String, Object> publicMaintenance() {
        return db.sql("""
                SELECT id FROM maintenance_windows
                 WHERE ended_at IS NULL AND starts_at <= now() + interval '24 hours'
                 ORDER BY starts_at LIMIT 1
                """).query(UUID.class).optional().map(this::maintenance).orElse(null);
    }

    private Map<String, Object> maintenance(UUID id) {
        return db.sql("""
                SELECT id, starts_at, ends_at, message, ended_at, created_at,
                       (ended_at IS NULL AND starts_at <= now()) AS active
                  FROM maintenance_windows WHERE id = ?
                """).param(id).query((rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", rs.getObject("id", UUID.class));
                    m.put("active", rs.getBoolean("active"));
                    m.put("startsAt", iso(rs.getTimestamp("starts_at")));
                    m.put("endsAt", iso(rs.getTimestamp("ends_at")));
                    m.put("message", rs.getString("message"));
                    m.put("endedAt", iso(rs.getTimestamp("ended_at")));
                    m.put("createdAt", iso(rs.getTimestamp("created_at")));
                    return m;
                }).single();
    }

    // ---------- 5초 주기: 점검 예고 · 시작, 예약 배너 시작 ----------

    @Scheduled(fixedDelay = 5_000, initialDelay = 5_000)
    public void tick() {
        try {
            warnUpcoming();
            beginDue();
            startDueBanners();
        } catch (RuntimeException e) {
            log.warn("event=notice_tick_failed error={}", e.getClass().getSimpleName());
        }
    }

    void warnUpcoming() {
        record Upcoming(UUID id, Instant startsAt, Integer warned, String message) {}
        List<Upcoming> due = db.sql("""
                SELECT id, starts_at, warned_until, message FROM maintenance_windows
                 WHERE ended_at IS NULL AND began_at IS NULL AND starts_at > now() AND starts_at <= now() + interval '30 minutes'
                """).query((rs, i) -> new Upcoming(rs.getObject("id", UUID.class), rs.getTimestamp("starts_at").toInstant(),
                        (Integer) rs.getObject("warned_until"), rs.getString("message"))).list();
        for (Upcoming u : due) {
            long left = Math.max(1, (long) Math.ceil(Duration.between(Instant.now(), u.startsAt()).toSeconds() / 60.0));
            int step = 0;
            for (int m : WARN_MINUTES) {
                if (left <= m) {
                    step = m;
                }
            }
            if (step == 0 || (u.warned() != null && u.warned() <= step)) {
                continue;
            }
            int s = step;
            tx.executeWithoutResult(t -> {
                if (db.sql("UPDATE maintenance_windows SET warned_until = ? WHERE id = ? AND (warned_until IS NULL OR warned_until > ?)")
                        .params(s, u.id(), s).update() == 1) {
                    events.publishEvent(new IslandBroadcast(Map.of("t", "announce", "title", left + "분 뒤 점검이 시작돼요",
                            "body", u.message())));
                }
            });
        }
    }

    void beginDue() {
        List<UUID> due = db.sql("""
                UPDATE maintenance_windows SET began_at = now()
                 WHERE ended_at IS NULL AND began_at IS NULL AND starts_at <= now() RETURNING id
                """).query(UUID.class).list();
        if (due.isEmpty()) {
            return;
        }
        gate.refresh();
        Map<String, Object> view = maintenance(due.getFirst());
        island.announce(Map.of("t", "maintenance", "maintenance", view));
        int kicked = island.kickUnless(gate.admins(), "maintenance", String.valueOf(view.get("message")));
        log.info("event=maintenance_began id={} kicked={}", due.getFirst(), kicked);
    }

    void startDueBanners() {
        List<UUID> due = db.sql("""
                UPDATE announcements SET announced_at = now()
                 WHERE kind = 'BANNER' AND announced_at IS NULL AND cancelled_at IS NULL AND starts_at <= now()
                   AND (ends_at IS NULL OR ends_at > now())
                RETURNING id
                """).query(UUID.class).list();
        for (UUID id : due) {
            island.announce(Map.of("t", "banner", "banner", announcement(id)));
        }
    }

    private static String iso(Timestamp t) {
        return t == null ? null : t.toInstant().toString();
    }
}
