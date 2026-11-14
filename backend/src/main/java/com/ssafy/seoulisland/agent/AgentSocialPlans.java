package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 대화로 시작하는 사회 약속 · 자리 겹침 방지 (로드맵 14단계, docs/designs/agent-social-plans.md).
 *
 * <ul>
 *   <li>약속: 제안(PROPOSED) → 수락(ACCEPTED) → 모임(MEETING) → 함께 하기(ACTIVE) → 끝(DONE) / 거절 · 취소 · 실패.
 *       correlationId 로 한 번만 만들고, 시간이 겹치는 약속 두 개를 수락하지 못하게 한다. 재시작 뒤 내 약속을 다시 읽는다</li>
 *   <li>자리: 활동별 자리 목록에서 예약되지 않았고 사람 · 에이전트 · NPC 와 최소 거리 밖인 가까운 자리를 원자적으로 예약한다
 *       (자리 PK). 끊기면 lease 가 끝나 자동 반납된다</li>
 * </ul>
 */
@Service
public class AgentSocialPlans {

    static final Set<String> STATUSES = Set.of("PROPOSED", "ACCEPTED", "MEETING", "ACTIVE", "DONE", "DECLINED", "CANCELLED", "FAILED");
    static final Set<String> OPEN = Set.of("PROPOSED", "ACCEPTED", "MEETING", "ACTIVE");
    static final Pattern ID = Pattern.compile("[a-z][a-z0-9_:-]{0,39}");
    static final Duration OVERLAP = Duration.ofMinutes(60);
    static final Duration MAX_LEASE = Duration.ofMinutes(30);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private final ObjectProvider<Island> island;
    private Clock clock = Clock.systemUTC();

    public AgentSocialPlans(JdbcClient db, AgentAccounts accounts, ObjectProvider<Island> island) {
        this.db = db;
        this.accounts = accounts;
        this.island = island;
    }

    /**
     * 사람 먼저 (터미널 3): 지금 섬에 연결된 사람(에이전트 아님)의 장소별 위치. 실행기가 보낸 avoid 와 별개로 서버가 직접 본다.
     * 섬이 없으면(테스트 · 섬 꺼짐) 비어 있다.
     */
    /** 자리 목록의 장소(water · market · 명소 id …) → 섬 서버 장소. 실내(shop: · mini: · space:)만 그대로, 나머지는 바깥(world) */
    static String islandPlace(String spotPlace) {
        if (spotPlace == null) return "world";
        return spotPlace.startsWith("shop:") || spotPlace.startsWith("mini:") || spotPlace.startsWith("space:") ? spotPlace : "world";
    }

    Map<String, List<Point>> humansByPlace() {
        Island live = island == null ? null : island.getIfAvailable();
        if (live == null) return Map.of();
        List<Island.PlaceSample> samples = live.placeSamples();
        if (samples.isEmpty()) return Map.of();
        Set<UUID> agents = accounts.agentIdsAmong(samples.stream().map(Island.PlaceSample::playerId).toList());
        Map<String, List<Point>> out = new java.util.HashMap<>();
        for (Island.PlaceSample x : samples) {
            if (agents.contains(x.playerId())) continue;
            out.computeIfAbsent(x.place() == null ? "world" : x.place(), k -> new ArrayList<>()).add(new Point(x.x(), x.z()));
        }
        return out;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record ProposeRequest(UUID correlationId, String activity, String place, String game, String scheduledAt, List<String> invitees,
            Integer expiresInMinutes, Integer replanCount) {
    }

    public record RespondRequest(String response) {
    }

    public record StatusRequest(String status) {
    }

    public record Point(Double x, Double z) {
    }

    /** queue=true: 자리가 모두 차면 (place, activity) 줄에 선다 (place 필수). 빈자리는 줄 맨 앞부터 */
    public record ReserveRequest(String activity, String place, Point near, List<Point> avoid, UUID correlationId, Integer leaseSeconds,
            List<String> exclude, Boolean queue) {
    }

    /** 줄 자리 유지 시간 (실행기는 몇 초마다 다시 물어 연장한다) · 줄 사이 간격(m) */
    static final Duration QUEUE_LEASE = Duration.ofSeconds(90);
    static final double QUEUE_GAP_M = 1.0;

    // ---------- 약속 ----------

    /** 상태 전이 규칙: 앞으로만, 끝난 약속은 바뀌지 않는다 */
    static boolean canMove(String from, String to) {
        return switch (from) {
            case "PROPOSED" -> Set.of("ACCEPTED", "DECLINED", "CANCELLED", "FAILED").contains(to);
            case "ACCEPTED" -> Set.of("MEETING", "ACTIVE", "CANCELLED", "FAILED").contains(to);
            case "MEETING" -> Set.of("ACTIVE", "CANCELLED", "FAILED").contains(to);
            case "ACTIVE" -> Set.of("DONE", "FAILED", "CANCELLED").contains(to);
            default -> false;
        };
    }

    @Transactional
    public Map<String, Object> propose(UUID me, ProposeRequest req) {
        requireAgent(me);
        if (req == null || req.correlationId() == null || req.activity() == null || !ID.matcher(req.activity()).matches()
                || req.place() == null || req.place().isBlank() || req.place().length() > 80 || req.invitees() == null || req.invitees().isEmpty()
                || req.invitees().size() > 5)
            throw new ApiProblem(400, "INVALID_PLAN", "약속 형식이 올바르지 않습니다 (초대 1~5명).");
        UUID existing = db.sql("SELECT id FROM agent_social_plans WHERE correlation_id=?").param(req.correlationId()).query(UUID.class).optional().orElse(null);
        if (existing != null) return view(existing); // 채팅 재전송 · 재시작으로 두 번 만들지 않는다
        Instant now = clock.instant();
        Instant scheduled = parse(req.scheduledAt(), now);
        int minutes = req.expiresInMinutes() == null ? 20 : Math.max(5, Math.min(24 * 60, req.expiresInMinutes()));
        int replanCount = req.replanCount() == null ? 0 : Math.max(0, Math.min(1, req.replanCount()));
        Instant expires = (scheduled.isAfter(now) ? scheduled : now).plus(Duration.ofMinutes(minutes));
        if (conflict(me, scheduled, null)) throw new ApiProblem(409, "PLAN_CONFLICT", "같은 시간에 이미 약속이 있습니다.");
        UUID id = db.sql("""
                INSERT INTO agent_social_plans(creator_player_id,activity,place,game,scheduled_at,expires_at,correlation_id,replan_count,created_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id
                """).params(me, req.activity(), req.place().strip(), req.game(), Timestamp.from(scheduled), Timestamp.from(expires),
                req.correlationId(), replanCount, Timestamp.from(now), Timestamp.from(now)).query(UUID.class).single();
        db.sql("INSERT INTO agent_social_plan_members(plan_id,player_id,role,response,responded_at) VALUES (?,?,'host','ACCEPTED',?)")
                .params(id, me, Timestamp.from(now)).update();
        for (String name : req.invitees()) {
            UUID guest = db.sql("SELECT id FROM players WHERE nickname=? LIMIT 1").param(name.strip()).query(UUID.class).optional()
                    .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "초대할 사람을 찾지 못했습니다: " + name));
            if (!guest.equals(me)) db.sql("INSERT INTO agent_social_plan_members(plan_id,player_id,role) VALUES (?,?,'guest') ON CONFLICT DO NOTHING")
                    .params(id, guest).update();
        }
        return view(id);
    }

    /** 시간이 겹치는(앞뒤 60분) 열린 약속에 이미 수락했으면 true */
    boolean conflict(UUID player, Instant at, UUID except) {
        return db.sql("""
                SELECT EXISTS(SELECT 1 FROM agent_social_plans p JOIN agent_social_plan_members m ON m.plan_id=p.id
                  WHERE m.player_id=? AND m.response='ACCEPTED' AND p.status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') AND p.expires_at > ?
                    AND (CAST(? AS uuid) IS NULL OR p.id <> CAST(? AS uuid))
                    AND abs(extract(epoch FROM (coalesce(p.scheduled_at, p.created_at) - ?))) < ?)
                """).params(player, Timestamp.from(clock.instant()), except == null ? null : except.toString(), except == null ? null : except.toString(),
                Timestamp.from(at), OVERLAP.toSeconds()).query(Boolean.class).single();
    }

    @Transactional
    public Map<String, Object> respond(UUID me, UUID planId, RespondRequest req) {
        requireAgent(me);
        String response = req == null ? null : req.response();
        if (!Set.of("ACCEPTED", "DECLINED", "LEFT").contains(response)) throw new ApiProblem(400, "INVALID_RESPONSE", "ACCEPTED · DECLINED · LEFT 중 하나입니다.");
        Map<String, Object> plan = plan(planId);
        requireLegacyPlan(planId);
        String role = db.sql("SELECT role FROM agent_social_plan_members WHERE plan_id=? AND player_id=? FOR UPDATE").params(planId, me)
                .query(String.class).optional().orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "초대받지 않은 약속입니다."));
        if (!OPEN.contains(plan.get("status"))) throw new ApiProblem(409, "PLAN_CLOSED", "이미 끝난 약속입니다.");
        if ("ACCEPTED".equals(response) && conflict(me, (Instant) plan.get("at"), planId))
            throw new ApiProblem(409, "PLAN_CONFLICT", "같은 시간에 이미 수락한 약속이 있습니다.");
        db.sql("UPDATE agent_social_plan_members SET response=?, responded_at=? WHERE plan_id=? AND player_id=?")
                .params(response, Timestamp.from(clock.instant()), planId, me).update();
        // 손님이 한 명이라도 수락하면 ACCEPTED, 모두 거절하면 DECLINED
        long accepted = count(planId, "ACCEPTED", "guest"), pending = count(planId, "PENDING", "guest");
        if ("PROPOSED".equals(plan.get("status"))) {
            if (accepted > 0) move(planId, "ACCEPTED");
            else if (pending == 0) move(planId, "DECLINED");
        }
        if ("host".equals(role) && "LEFT".equals(response)) move(planId, "CANCELLED");
        return view(planId);
    }

    private long count(UUID planId, String response, String role) {
        return db.sql("SELECT count(*) FROM agent_social_plan_members WHERE plan_id=? AND response=? AND role=?").params(planId, response, role)
                .query(Long.class).single();
    }

    @Transactional
    public Map<String, Object> status(UUID me, UUID planId, StatusRequest req) {
        requireAgent(me);
        String to = req == null ? null : req.status();
        if (to == null || !STATUSES.contains(to)) throw new ApiProblem(400, "INVALID_STATUS", "모르는 상태입니다.");
        Map<String, Object> plan = plan(planId);
        requireLegacyPlan(planId);
        boolean member = db.sql("SELECT EXISTS(SELECT 1 FROM agent_social_plan_members WHERE plan_id=? AND player_id=? AND response='ACCEPTED')")
                .params(planId, me).query(Boolean.class).single();
        if (!member) throw new ApiProblem(403, "NOT_A_MEMBER", "이 약속에 참여하지 않았습니다.");
        if ("MEETING".equals(to) || "ACTIVE".equals(to)) {
            db.sql("UPDATE agent_social_plan_members SET arrived_at=coalesce(arrived_at, ?) WHERE plan_id=? AND player_id=?")
                    .params(Timestamp.from(clock.instant()), planId, me).update();
        }
        String from = (String) plan.get("status");
        if (from.equals(to)) return view(planId);
        if (!canMove(from, to)) throw new ApiProblem(409, "INVALID_TRANSITION", from + " → " + to + " 은(는) 할 수 없습니다.");
        move(planId, to);
        return view(planId);
    }

    private void move(UUID planId, String to) {
        db.sql("UPDATE agent_social_plans SET status=?, updated_at=? WHERE id=?").params(to, Timestamp.from(clock.instant()), planId).update();
    }
    private void requireLegacyPlan(UUID id){
        if(db.sql("SELECT interaction IS NOT NULL FROM agent_social_plans WHERE id=?").param(id).query(Boolean.class).single())
            throw new ApiProblem(409,"INTERACTION_PROTOCOL_REQUIRED","대화 행동은 현재 실행기 검증이 필요합니다.");
    }

    /** 재시작 뒤 복원: 내가 참여한 열린 약속 (만료된 제안은 취소로 정리) */
    public Map<String, Object> mine(UUID me) {
        requireAgent(me);
        Timestamp now = Timestamp.from(clock.instant());
        db.sql("UPDATE agent_social_plans SET status='CANCELLED', updated_at=? WHERE interaction IS NULL AND status IN ('PROPOSED','ACCEPTED','MEETING') AND expires_at < ?")
                .params(now, now).update();
        List<UUID> ids = db.sql("""
                SELECT p.id FROM agent_social_plans p JOIN agent_social_plan_members m ON m.plan_id=p.id
                WHERE m.player_id=? AND (p.status IN ('PROPOSED','ACCEPTED','MEETING','ACTIVE') OR (p.interaction->>'mode'='conversation' AND p.interaction->>'stopped'='false' AND p.status IN ('CANCELLED','FAILED'))) ORDER BY p.created_at
                """).param(me).query(UUID.class).list();
        return Map.of("plans", ids.stream().map(this::view).toList());
    }

    private Map<String, Object> plan(UUID planId) {
        return db.sql("SELECT status, coalesce(scheduled_at, created_at) FROM agent_social_plans WHERE id=? FOR UPDATE").param(planId)
                .query((rs, i) -> Map.<String, Object>of("status", rs.getString(1), "at", rs.getTimestamp(2).toInstant())).optional()
                .orElseThrow(() -> new ApiProblem(404, "NOT_FOUND", "약속이 없습니다."));
    }

    Map<String, Object> view(UUID planId) {
        Map<String, Object> out = db.sql("""
                SELECT p.id, p.creator_player_id, p.activity, p.place, p.game, p.scheduled_at, p.status, p.expires_at, p.correlation_id, c.nickname,
                       p.replan_count,p.interaction IS NOT NULL
                FROM agent_social_plans p JOIN players c ON c.id=p.creator_player_id WHERE p.id=?
                """).param(planId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getObject(1, UUID.class));
            m.put("creatorId", rs.getObject(2, UUID.class));
            m.put("activity", rs.getString(3));
            m.put("place", rs.getString(4));
            m.put("game", rs.getString(5));
            Timestamp at = rs.getTimestamp(6);
            m.put("scheduledAt", at == null ? null : at.toInstant());
            m.put("status", rs.getString(7));
            m.put("expiresAt", rs.getTimestamp(8).toInstant());
            m.put("correlationId", rs.getObject(9, UUID.class));
            m.put("creatorName", rs.getString(10));
            m.put("replanCount", rs.getInt(11));
            m.put("interaction",rs.getBoolean(12));
            return m;
        }).single();
        out.put("members", db.sql("""
                SELECT p.nickname, m.role, m.response, m.arrived_at IS NOT NULL,p.id FROM agent_social_plan_members m JOIN players p ON p.id=m.player_id
                WHERE m.plan_id=? ORDER BY m.role DESC, p.nickname
                """).param(planId).query((rs, i) -> Map.<String, Object>of("nickname", rs.getString(1), "role", rs.getString(2), "response", rs.getString(3),
                "arrived", rs.getBoolean(4),"playerId",rs.getObject(5,UUID.class))).list());
        return out;
    }

    private static Instant parse(String iso, Instant fallback) {
        if (iso == null || iso.isBlank()) return fallback;
        try {
            return Instant.parse(iso);
        } catch (DateTimeParseException e) {
            throw new ApiProblem(400, "INVALID_PLAN", "scheduledAt 은 ISO-8601 입니다.");
        }
    }

    // ---------- 자리 예약 ----------

    record Spot(String id, String place, double x, double z, Double fx, Double fz, double minDistance) {
    }

    /** 자리 고르기 순서: 활동 자리 → 예약 제외 → 사람 · NPC · 에이전트와 최소 거리 검사 → 가까운 순 → 원자적 예약 (실패하면 다음 자리) */
    @Transactional
    public Map<String, Object> reserve(UUID me, ReserveRequest req) {
        requireAgent(me);
        if (req == null || req.activity() == null || !ID.matcher(req.activity()).matches() || req.correlationId() == null)
            throw new ApiProblem(400, "INVALID_RESERVATION", "활동과 correlationId 가 필요합니다.");
        Instant now = clock.instant();
        Duration lease = Duration.ofSeconds(req.leaseSeconds() == null ? 300 : Math.max(30, Math.min(MAX_LEASE.toSeconds(), req.leaseSeconds())));
        Map<String, Object> mine = db.sql("SELECT spot_id FROM world_spot_reservations WHERE correlation_id=?").param(req.correlationId())
                .query((rs, i) -> Map.<String, Object>of("spotId", rs.getString(1))).optional().orElse(null);
        if (mine != null) return spotView((String) mine.get("spotId"), now.plus(lease), true); // 같은 요청 재전송
        db.sql("DELETE FROM world_spot_reservations WHERE player_id=? AND activity=?").params(me, req.activity()).update(); // 같은 활동 자리는 하나만
        List<Spot> spots = db.sql("""
                SELECT s.id, s.place, s.x, s.z, s.face_x, s.face_z, s.min_distance FROM activity_spots s
                WHERE s.enabled AND s.activity=? AND (CAST(? AS text) IS NULL OR s.place=?)
                  AND NOT EXISTS (SELECT 1 FROM world_spot_reservations r WHERE r.spot_id=s.id AND r.lease_until > ?)
                """).params(req.activity(), req.place(), req.place(), Timestamp.from(now)).query((rs, i) -> new Spot(rs.getString(1), rs.getString(2),
                rs.getDouble(3), rs.getDouble(4), (Double) (rs.getObject(5) == null ? null : rs.getDouble(5)),
                (Double) (rs.getObject(6) == null ? null : rs.getDouble(6)), rs.getDouble(7))).list();
        List<Point> avoid = req.avoid() == null ? List.of() : req.avoid();
        Set<String> exclude = req.exclude() == null ? Set.of() : Set.copyOf(req.exclude());
        Map<String, List<Point>> humans = humansByPlace();
        List<Spot> ok = new ArrayList<>(spots.stream().filter(s -> !exclude.contains(s.id())).filter(s -> clear(s, avoid))
                .filter(s -> clear(s, humans.getOrDefault(islandPlace(s.place()), List.of()))).toList());
        double nx = req.near() == null || req.near().x() == null ? 0 : req.near().x(), nz = req.near() == null || req.near().z() == null ? 0 : req.near().z();
        ok.sort((a, b) -> Double.compare(Math.hypot(a.x() - nx, a.z() - nz), Math.hypot(b.x() - nx, b.z() - nz)));
        boolean queued = Boolean.TRUE.equals(req.queue()) && req.place() != null;
        if (queued) {
            db.sql("DELETE FROM agent_spot_queue WHERE place=? AND activity=? AND lease_until <= ?").params(req.place(), req.activity(), Timestamp.from(now)).update();
            // 새치기 없음: 내 앞에 선 사람이 있으면 빈자리가 있어도 받지 않는다
            if (!ok.isEmpty() && queueAhead(me, req.place(), req.activity()) > 0) return joinQueue(me, req.place(), req.activity(), now);
        }
        for (Spot s : ok) {
            int n = db.sql("""
                    INSERT INTO world_spot_reservations(spot_id,player_id,activity,lease_until,correlation_id,created_at) VALUES (?,?,?,?,?,?)
                    ON CONFLICT (spot_id) DO UPDATE SET player_id=EXCLUDED.player_id, activity=EXCLUDED.activity, lease_until=EXCLUDED.lease_until,
                      correlation_id=EXCLUDED.correlation_id, created_at=EXCLUDED.created_at
                    WHERE world_spot_reservations.lease_until <= ?
                    """).params(s.id(), me, req.activity(), Timestamp.from(now.plus(lease)), req.correlationId(), Timestamp.from(now), Timestamp.from(now)).update();
            if (n == 1) {
                if (queued) db.sql("DELETE FROM agent_spot_queue WHERE place=? AND activity=? AND player_id=?").params(req.place(), req.activity(), me).update();
                return spotView(s.id(), now.plus(lease), false);
            }
        }
        if (queued) return joinQueue(me, req.place(), req.activity(), now);
        return Map.of("reserved", false, "reason", spots.isEmpty() ? "자리가 모두 찼음" : "빈자리가 사람과 너무 가까움");
    }

    /** 내 앞에 줄 선 (lease 가 살아 있는) 수. 줄에 없으면 줄 전체 길이 */
    int queueAhead(UUID me, String place, String activity) {
        Instant now = clock.instant();
        Timestamp mine = db.sql("SELECT joined_at FROM agent_spot_queue WHERE place=? AND activity=? AND player_id=? AND lease_until > ?")
                .params(place, activity, me, Timestamp.from(now)).query(Timestamp.class).optional().orElse(null);
        return db.sql("""
                SELECT count(*)::int FROM agent_spot_queue WHERE place=? AND activity=? AND player_id<>? AND lease_until > ?
                  AND (CAST(? AS timestamptz) IS NULL OR joined_at < CAST(? AS timestamptz))
                """).params(place, activity, me, Timestamp.from(now), mine, mine).query(Integer.class).single();
    }

    /** 줄에 서거나(처음) 줄 자리를 연장(다시 물음)하고, 몇 번째인지 · 설 자리를 알려 준다 */
    Map<String, Object> joinQueue(UUID me, String place, String activity, Instant now) {
        db.sql("""
                INSERT INTO agent_spot_queue(place, activity, player_id, joined_at, lease_until) VALUES (?,?,?,?,?)
                ON CONFLICT (place, activity, player_id) DO UPDATE SET lease_until=EXCLUDED.lease_until
                """).params(place, activity, me, Timestamp.from(now), Timestamp.from(now.plus(QUEUE_LEASE))).update();
        int ahead = queueAhead(me, place, activity);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reserved", false);
        out.put("queued", true);
        out.put("position", ahead + 1);
        out.put("ahead", ahead);
        out.put("reason", "자리가 모두 차서 줄에 섬");
        Map<String, Object> stand = queueStand(place, activity, ahead + 1);
        if (stand != null) out.put("standAt", stand);
        return out;
    }

    /** 줄에 설 자리: 그 활동 첫 자리에서 바라보는 쪽의 반대로 position 칸 뒤 (바라보는 쪽이 없으면 +z) */
    Map<String, Object> queueStand(String place, String activity, int position) {
        return db.sql("""
                SELECT x, z, face_x, face_z FROM activity_spots WHERE enabled AND place=? AND activity=? ORDER BY id LIMIT 1
                """).params(place, activity).query((rs, i) -> {
                    double x = rs.getDouble(1), z = rs.getDouble(2);
                    double dx = 0, dz = 1;
                    if (rs.getObject(3) != null && rs.getObject(4) != null) {
                        double fx = x - rs.getDouble(3), fz = z - rs.getDouble(4), len = Math.hypot(fx, fz);
                        if (len > 1e-6) { dx = fx / len; dz = fz / len; }
                    }
                    return Map.<String, Object>of("x", Math.round((x + dx * QUEUE_GAP_M * position) * 100) / 100.0,
                            "z", Math.round((z + dz * QUEUE_GAP_M * position) * 100) / 100.0, "faceX", x, "faceZ", z);
                }).optional().orElse(null);
    }

    /** 줄에서 나가기 (포기 · 다른 일) */
    public Map<String, Object> leaveQueue(UUID me, String place, String activity) {
        requireAgent(me);
        int n = db.sql("DELETE FROM agent_spot_queue WHERE place=? AND activity=? AND player_id=?").params(place, activity, me).update();
        return Map.of("left", n == 1);
    }

    static boolean clear(Spot s, List<Point> avoid) {
        for (Point p : avoid) {
            if (p == null || p.x() == null || p.z() == null) continue;
            if (Math.hypot(s.x() - p.x(), s.z() - p.z()) < s.minDistance()) return false;
        }
        return true;
    }

    private Map<String, Object> spotView(String spotId, Instant until, boolean replay) {
        Map<String, Object> m = db.sql("SELECT id, place, x, z, face_x, face_z FROM activity_spots WHERE id=?").param(spotId).query((rs, i) -> {
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("reserved", true);
            v.put("spotId", rs.getString(1));
            v.put("place", rs.getString(2));
            v.put("x", rs.getDouble(3));
            v.put("z", rs.getDouble(4));
            v.put("faceX", rs.getObject(5) == null ? null : rs.getDouble(5));
            v.put("faceZ", rs.getObject(6) == null ? null : rs.getDouble(6));
            return v;
        }).single();
        m.put("leaseUntil", until);
        m.put("replay", replay);
        return m;
    }

    public Map<String, Object> renew(UUID me, String spotId, Integer leaseSeconds) {
        requireAgent(me);
        // 사람이 내 자리에 들어왔으면 연장하지 않고 비켜 준다: 실행기는 yield 를 보고 다른 빈 자리로 옮긴다
        Spot held = db.sql("""
                SELECT s.id, s.place, s.x, s.z, s.min_distance FROM activity_spots s
                JOIN world_spot_reservations r ON r.spot_id=s.id WHERE s.id=? AND r.player_id=?
                """).params(spotId, me).query((rs, i) -> new Spot(rs.getString(1), rs.getString(2), rs.getDouble(3), rs.getDouble(4),
                null, null, rs.getDouble(5))).optional().orElse(null);
        if (held != null && !clear(held, humansByPlace().getOrDefault(islandPlace(held.place()), List.of()))) {
            db.sql("DELETE FROM world_spot_reservations WHERE spot_id=? AND player_id=?").params(spotId, me).update();
            return Map.of("renewed", false, "yield", true, "reason", "사람이 이 자리에 들어옴");
        }
        Duration lease = Duration.ofSeconds(leaseSeconds == null ? 300 : Math.max(30, Math.min(MAX_LEASE.toSeconds(), leaseSeconds)));
        int n = db.sql("UPDATE world_spot_reservations SET lease_until=? WHERE spot_id=? AND player_id=?")
                .params(Timestamp.from(clock.instant().plus(lease)), spotId, me).update();
        return Map.of("renewed", n == 1);
    }

    /** 실행기 재시작 · 퇴근: 내 자리 예약을 모두 반납 (끊긴 실행기의 자리가 lease 만료까지 묶이지 않게) */
    public Map<String, Object> releaseAll(UUID me) {
        requireAgent(me);
        int n = db.sql("DELETE FROM world_spot_reservations WHERE player_id=?").param(me).update();
        db.sql("DELETE FROM agent_spot_queue WHERE player_id=?").param(me).update(); // 줄에서도 빠진다
        return Map.of("released", n);
    }

    public Map<String, Object> release(UUID me, String spotId) {
        requireAgent(me);
        int n = db.sql("DELETE FROM world_spot_reservations WHERE spot_id=? AND player_id=?").params(spotId, me).update();
        return Map.of("released", n == 1);
    }

    // ---------- 관리자 관찰 지표 ----------

    public Map<String, Object> metrics(int hours) {
        Timestamp since = Timestamp.from(clock.instant().minus(Duration.ofHours(Math.max(1, Math.min(24 * 30, hours)))));
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> plans = db.sql("""
                SELECT count(*), count(*) FILTER (WHERE status IN ('ACCEPTED','MEETING','ACTIVE','DONE')), count(*) FILTER (WHERE status='DECLINED'),
                       count(*) FILTER (WHERE status IN ('FAILED','CANCELLED')), count(*) FILTER (WHERE status='DONE')
                FROM agent_social_plans WHERE created_at >= ?
                """).param(since).query((rs, i) -> {
            long n = rs.getLong(1), accepted = rs.getLong(2);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("proposals", n);
            m.put("acceptRate", n == 0 ? 0.0 : AgentEvaluation.round((double) accepted / n));
            m.put("declineRate", n == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(3) / n));
            m.put("failRate", n == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(4) / n));
            m.put("toActivityRate", accepted == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(5) / accepted));
            return m;
        }).single();
        long accepted = db.sql("""
                SELECT count(*) FROM agent_social_plan_members m JOIN agent_social_plans p ON p.id=m.plan_id
                WHERE p.created_at >= ? AND m.role='guest' AND m.response IN ('ACCEPTED','LEFT')
                """).param(since).query(Long.class).single();
        long noShow = db.sql("""
                SELECT count(*) FROM agent_social_plan_members m JOIN agent_social_plans p ON p.id=m.plan_id
                WHERE p.created_at >= ? AND m.role='guest' AND (m.response='LEFT' OR (m.response='ACCEPTED' AND m.arrived_at IS NULL AND p.status IN ('DONE','FAILED')))
                """).param(since).query(Long.class).single();
        plans.put("noShowRate", accepted == 0 ? 0.0 : AgentEvaluation.round((double) noShow / accepted));
        out.put("plans", plans);
        Map<String, Object> emotes = db.sql("""
                SELECT count(*) FILTER (WHERE payload->>'cause'='spontaneous'), count(*) FILTER (WHERE payload->>'cause'='reaction'),
                       count(*) FILTER (WHERE type='emote.seen'), count(*) FILTER (WHERE payload->>'repeat'='true'),
                       count(DISTINCT player_id), count(*) FILTER (WHERE type='emote.chain')
                FROM agent_events WHERE occurred_at >= ? AND type IN ('emote.sent','emote.seen','emote.chain')
                """).param(since).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            double hoursWindow = Math.max(1, Duration.between(since.toInstant(), clock.instant()).toMinutes() / 60.0);
            long agents = Math.max(1, rs.getLong(5));
            m.put("spontaneousPerHour", AgentEvaluation.round(rs.getLong(1) / hoursWindow / agents));
            long seen = rs.getLong(3);
            m.put("reactionRate", seen == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(2) / seen));
            long sent = rs.getLong(1) + rs.getLong(2);
            m.put("repeatRate", sent == 0 ? 0.0 : AgentEvaluation.round((double) rs.getLong(4) / sent));
            m.put("chains", rs.getLong(6));
            return m;
        }).single();
        out.put("emotes", emotes);
        out.put("idleMinutes", db.sql("""
                SELECT count(*) FROM agent_heartbeats WHERE at >= ? AND state='free' AND waiting IS NULL AND activity='idle'
                """).param(since).query(Long.class).single());
        out.put("spots", db.sql("""
                SELECT activity, count(*) AS total, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM world_spot_reservations r WHERE r.spot_id=s.id AND r.lease_until > now())) AS used
                FROM activity_spots s WHERE enabled GROUP BY activity ORDER BY activity
                """).query((rs, i) -> Map.<String, Object>of("activity", rs.getString(1), "total", rs.getLong(2), "used", rs.getLong(3))).list());
        return out;
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
