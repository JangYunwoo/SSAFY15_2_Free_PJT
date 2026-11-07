package com.ssafy.seoulisland.agent;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트 교대 출근 (2026-11-07).
 *
 * <p>에이전트가 수십 명이어도 섬에 동시에 있는 수는 관리자가 정한 목표 인원(기본 30) 근처로 맞춘다.
 * 에이전트마다 출근할 확률 = 목표 × (접속 시간대 가중치) ÷ 전체 가중치. 접속 시간대(profile.activeHours) 밖이면 가중치 0.35.
 * 교대 길이(기본 3시간)마다 에이전트별로 다시 뽑고, 교대 시작 시각을 에이전트마다 어긋나게 해서 한꺼번에 들고 나지 않는다.
 * 같은 교대 안에서는 결과가 같다 (해시로 정함 → 서버 재시작 · 여러 번 물어도 그대로).
 *
 * <p>mode: auto(위 규칙) · all_in(모두 출근) · all_out(모두 퇴근). 관리자가 끈 에이전트(settings.enabled=false)는 늘 퇴근.
 * mode 는 {@code agent_workforce} 에 저장돼 서버가 재시작해도 그대로다. all_in 이면 응답에 forcedOnDuty=true 를 실어
 * 실행기가 개인 귀가 · 쉬러 나가기까지 멈추게 한다 (agents/duty.mjs).
 */
@Service
public class AgentRoster {

    static final ZoneId KST = ZoneId.of("Asia/Seoul");
    static final double OFF_HOURS_WEIGHT = 0.35;
    /** 출근해도 가끔 집에 다녀오는 시간(쉬는 시간)을 메우려고 목표보다 조금 더 출근시킨다 */
    static final double REST_COMPENSATION = 1.15;

    public record Settings(String mode, int targetOnline, int shiftHours) {
    }

    record Member(UUID playerId, String nickname, List<Integer> activeHours, boolean enabled) {
    }

    /** forced: 관리자 모두 출근 — 실행기는 교대 퇴근 · 개인 귀가 · 쉬러 나가기를 멈춘다 */
    public record Duty(boolean onDuty, Instant until, String reason, String mode, boolean forced) {
        public Duty(boolean onDuty, Instant until, String reason) {
            this(onDuty, until, reason, "auto", false);
        }
    }

    private final JdbcClient db;
    private final JsonMapper json;
    private Clock clock = Clock.systemUTC();

    public AgentRoster(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public Settings settings() {
        return db.sql("SELECT mode,target_online,shift_hours FROM agent_workforce WHERE id=1")
                .query((rs, i) -> new Settings(rs.getString(1), rs.getInt(2), rs.getInt(3))).optional()
                .orElse(new Settings("auto", 30, 3));
    }

    public Settings update(UUID adminId, Map<String, Object> in) {
        Settings now = settings();
        String mode = in.get("mode") == null ? now.mode() : String.valueOf(in.get("mode"));
        if (!List.of("auto", "all_in", "all_out").contains(mode)) throw new ApiProblem(400, "INVALID_MODE", "mode 는 auto · all_in · all_out 입니다.");
        int target = intOf(in.get("targetOnline"), now.targetOnline(), 0, 500, "targetOnline 은 0~500 입니다.");
        int shift = intOf(in.get("shiftHours"), now.shiftHours(), 1, 24, "shiftHours 는 1~24 입니다.");
        if (in.get("populationTarget") != null) {
            int population = intOf(in.get("populationTarget"), 50, 0, 200, "populationTarget 은 0~200 입니다.");
            db.sql("UPDATE agent_workforce SET population_target=? WHERE id=1").param(population).update();
        }
        db.sql("""
                INSERT INTO agent_workforce(id,mode,target_online,shift_hours,updated_by,updated_at) VALUES (1,?,?,?,?,now())
                ON CONFLICT (id) DO UPDATE SET mode=EXCLUDED.mode,target_online=EXCLUDED.target_online,shift_hours=EXCLUDED.shift_hours,
                  updated_by=EXCLUDED.updated_by,updated_at=now()
                """).params(mode, target, shift, adminId).update();
        return settings();
    }

    private static int intOf(Object v, int fallback, int min, int max, String message) {
        if (v == null) return fallback;
        if (!(v instanceof Number n) || n.intValue() < min || n.intValue() > max || n.doubleValue() != Math.rint(n.doubleValue()))
            throw new ApiProblem(400, "INVALID_WORKFORCE", message);
        return n.intValue();
    }

    List<Member> members() {
        return db.sql("""
                SELECT p.id, p.nickname, c.card::text, COALESCE(rc.settings::text, '{}')
                  FROM agent_cards c
                  JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                  JOIN players p ON p.account_id=ai.account_id
                  LEFT JOIN agent_runtime_controls rc ON rc.player_id=p.id
                 WHERE c.enabled ORDER BY p.nickname
                """).query((rs, i) -> {
            JsonNode card = json.readTree(rs.getString(3));
            JsonNode hours = card.path("profile").path("activeHours");
            List<Integer> active = hours.isArray() && hours.size() == 2 ? List.of(hours.get(0).asInt(), hours.get(1).asInt()) : null;
            boolean enabled = !json.readTree(rs.getString(4)).path("enabled").isBoolean() || json.readTree(rs.getString(4)).path("enabled").asBoolean();
            return new Member(rs.getObject(1, UUID.class), rs.getString(2), active, enabled);
        }).list();
    }

    /** 실행기용: 내가 지금 출근인지, 언제까지인지 */
    public Duty dutyOf(UUID playerId) {
        Settings s = settings();
        List<Member> all = members();
        Member me = all.stream().filter(m -> m.playerId().equals(playerId)).findFirst().orElse(null);
        Instant now = clock.instant();
        if (me == null) return new Duty(true, null, "카드 없음 (교대 밖)", s.mode(), false);
        return decide(me, all, s, now);
    }

    static Duty decide(Member me, List<Member> all, Settings s, Instant now) {
        long shiftSec = s.shiftHours() * 3600L;
        long offset = Math.floorMod(hash(me.playerId().toString()), shiftSec);
        long slot = Math.floorDiv(now.getEpochSecond() + offset, shiftSec);
        Instant until = Instant.ofEpochSecond((slot + 1) * shiftSec - offset);
        if (!me.enabled()) return new Duty(false, null, "관리자가 끔", s.mode(), false);
        if ("all_in".equals(s.mode())) return new Duty(true, null, "모두 출근", "all_in", true);
        if ("all_out".equals(s.mode())) return new Duty(false, null, "모두 퇴근", "all_out", false);
        int hour = now.atZone(KST).getHour();
        double total = all.stream().filter(Member::enabled).mapToDouble(m -> weight(m, hour)).sum();
        if (total <= 0) return new Duty(false, until, "출근할 사람 없음");
        double p = Math.min(1, s.targetOnline() * REST_COMPENSATION * weight(me, hour) / total);
        double u = unit(me.playerId() + ":" + slot);
        return new Duty(u < p, until, u < p ? "교대 출근" : "교대 쉼");
    }

    static double weight(Member m, int hour) {
        List<Integer> h = m.activeHours();
        if (h == null) return 1;
        int s = h.get(0), e = h.get(1);
        boolean in = s <= e ? hour >= s && hour < e : hour >= s || hour < e;
        return in ? 1 : OFF_HOURS_WEIGHT;
    }

    static long hash(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.wrap(d).getLong() & Long.MAX_VALUE;
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static double unit(String s) {
        return (hash(s) >>> 11) / (double) (1L << 52);
    }

    /** 관리자: 설정 · 예상 동시 인원 · 지금 출근 명단 */
    public Map<String, Object> view() {
        Settings s = settings();
        List<Member> all = members();
        Instant now = clock.instant();
        int hour = now.atZone(KST).getHour();
        double total = all.stream().filter(Member::enabled).mapToDouble(m -> weight(m, hour)).sum();
        List<String> onDuty = new ArrayList<>();
        for (Member m : all) if (decide(m, all, s, now).onDuty()) onDuty.add(m.nickname());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", s.mode());
        out.put("targetOnline", s.targetOnline());
        out.put("populationTarget", db.sql("SELECT population_target FROM agent_workforce WHERE id=1").query(Integer.class).optional().orElse(0));
        out.put("shiftHours", s.shiftHours());
        out.put("agents", all.size());
        out.put("enabledAgents", all.stream().filter(Member::enabled).count());
        out.put("expectedOnDuty", "auto".equals(s.mode()) ? Math.round(all.stream().filter(Member::enabled)
                .mapToDouble(m -> Math.min(1, s.targetOnline() * REST_COMPENSATION * weight(m, hour) / Math.max(1e-9, total))).sum()) : onDuty.size());
        out.put("onDutyNow", onDuty.size());
        out.put("onDuty", onDuty);
        return out;
    }
}
