package com.ssafy.seoulisland.agent;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.ssafy.seoulisland.mvp.ApiProblem;

/**
 * 실행기 lease 와 fencing token (docs/agents/core-contract.md "lease").
 *
 * <ul>
 *   <li>한 에이전트는 lease 를 가진 실행기 하나만 움직인다. 같은 holder 는 갱신(token 그대로), 다른 holder 는 만료 뒤에만 인계(token+1).</li>
 *   <li>행동 보고 · 체크포인트 저장에 실린 token 이 현재 token 보다 작으면 오래된 실행기의 기록이라 409 로 막는다.</li>
 *   <li>token 을 싣지 않은 옛 실행기 요청은 그대로 받는다 (점진 배포 호환).</li>
 * </ul>
 */
@Service
public class AgentLeases {

    static final Pattern HOLDER = Pattern.compile("[A-Za-z0-9_.:-]{1,80}");
    static final Duration MIN_TTL = Duration.ofSeconds(30);
    static final Duration MAX_TTL = Duration.ofMinutes(10);
    static final Duration DEFAULT_TTL = Duration.ofMinutes(3);

    private final JdbcClient db;
    private final AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentLeases(JdbcClient db, AgentAccounts accounts) {
        this.db = db;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public record LeaseRequest(String holder, Integer ttlSeconds) {
    }

    public record ReleaseRequest(String holder, Long token) {
    }

    record Row(String holder, long token, Instant expiresAt) {
    }

    static Duration ttl(Integer seconds) {
        if (seconds == null) return DEFAULT_TTL;
        Duration d = Duration.ofSeconds(seconds);
        if (d.compareTo(MIN_TTL) < 0) return MIN_TTL;
        return d.compareTo(MAX_TTL) > 0 ? MAX_TTL : d;
    }

    /** 얻기 · 갱신. 다른 실행기가 아직 쥐고 있으면 409 LEASE_HELD */
    @Transactional
    public Map<String, Object> acquire(UUID playerId, LeaseRequest req) {
        requireAgent(playerId);
        if (req == null || req.holder() == null || !HOLDER.matcher(req.holder()).matches())
            throw new ApiProblem(400, "INVALID_LEASE", "holder 는 영문 · 숫자 · _.:- 1~80자입니다.");
        Instant now = clock.instant();
        Instant expires = now.plus(ttl(req.ttlSeconds()));
        Row cur = lock(playerId);
        long token;
        boolean takenOver = false;
        if (cur == null) {
            token = 1;
            db.sql("INSERT INTO agent_leases(player_id,holder,token,acquired_at,renewed_at,expires_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING")
                    .params(playerId, req.holder(), token, Timestamp.from(now), Timestamp.from(now), Timestamp.from(expires)).update();
            Row again = lock(playerId);
            if (again == null || !again.holder().equals(req.holder()))
                throw new ApiProblem(409, "LEASE_HELD", "다른 실행기가 먼저 lease 를 얻었습니다.");
        } else if (cur.holder().equals(req.holder())) {
            token = cur.token();
            db.sql("UPDATE agent_leases SET renewed_at=?, expires_at=? WHERE player_id=?")
                    .params(Timestamp.from(now), Timestamp.from(expires), playerId).update();
        } else if (!cur.expiresAt().isAfter(now)) {
            token = cur.token() + 1;
            takenOver = true;
            db.sql("UPDATE agent_leases SET holder=?, token=?, acquired_at=?, renewed_at=?, expires_at=? WHERE player_id=?")
                    .params(req.holder(), token, Timestamp.from(now), Timestamp.from(now), Timestamp.from(expires), playerId).update();
        } else {
            throw new ApiProblem(409, "LEASE_HELD", "다른 실행기가 이 에이전트를 움직이는 중입니다.");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("holder", req.holder());
        out.put("token", token);
        out.put("expiresAt", expires);
        out.put("takenOver", takenOver);
        return out;
    }

    /** 놓기: 같은 holder · 같은 token 일 때만 (늦게 온 놓기가 새 주인의 lease 를 지우지 않게) */
    @Transactional
    public Map<String, Object> release(UUID playerId, ReleaseRequest req) {
        requireAgent(playerId);
        if (req == null || req.holder() == null || req.token() == null)
            throw new ApiProblem(400, "INVALID_LEASE", "holder 와 token 이 필요합니다.");
        int n = db.sql("UPDATE agent_leases SET expires_at=? WHERE player_id=? AND holder=? AND token=?")
                .params(Timestamp.from(clock.instant()), playerId, req.holder(), req.token()).update();
        return Map.of("released", n == 1);
    }

    /**
     * fencing 검사. token 이 없으면(옛 실행기) 통과. 있으면 현재 token 보다 작을 때 409 STALE_LEASE.
     * lease 가 아예 없는데 token 을 실은 요청도 통과한다 (lease 표가 비어도 기록은 잃지 않는다).
     */
    public void check(UUID playerId, Long token) {
        if (token == null) return;
        Long current = db.sql("SELECT token FROM agent_leases WHERE player_id=?").param(playerId).query(Long.class).optional().orElse(null);
        if (current != null && token < current)
            throw new ApiProblem(409, "STALE_LEASE", "다른 실행기에 인계된 뒤의 오래된 기록입니다.");
    }

    /** 관측용 (관리자 · 세계 상태): 없으면 null */
    public Map<String, Object> view(UUID playerId) {
        Instant now = clock.instant();
        return db.sql("SELECT holder, token, expires_at, renewed_at FROM agent_leases WHERE player_id=?").param(playerId).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            Instant exp = rs.getTimestamp(3).toInstant();
            m.put("holder", rs.getString(1));
            m.put("token", rs.getLong(2));
            m.put("expiresAt", exp);
            m.put("renewedAt", rs.getTimestamp(4).toInstant());
            m.put("active", exp.isAfter(now));
            return m;
        }).optional().orElse(null);
    }

    private Row lock(UUID playerId) {
        return db.sql("SELECT holder, token, expires_at FROM agent_leases WHERE player_id=? FOR UPDATE").param(playerId)
                .query((rs, i) -> new Row(rs.getString(1), rs.getLong(2), rs.getTimestamp(3).toInstant())).optional().orElse(null);
    }

    private void requireAgent(UUID playerId) {
        if (!accounts.isAgent(playerId)) throw new ApiProblem(403, "NOT_AN_AGENT", "에이전트 계정만 쓸 수 있습니다.");
    }
}
