package com.ssafy.seoulisland.agent;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.island.Island;
import com.ssafy.seoulisland.mvp.ApiProblem;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 에이전트 교대 출근 (2026-11-07).
 *
 * <p>에이전트가 수백 명이어도 섬에 동시에 있는 수는 관리자가 정한 목표 인원에 정확히 맞춘다.
 * 실제 사용자가 접속하면 자동 모드의 AI 목표를 한 명씩 줄인다. 접속 시간대(profile.activeHours) 밖이면 선택 가중치가 0.35다.
 * 교대 길이(기본 3시간)마다 가중 무작위 순위를 다시 만들고, 교대 시작 시각을 에이전트마다 어긋나게 해서 한꺼번에 들고 나지 않는다.
 * 같은 교대 안에서는 결과가 같다 (해시로 정함 → 서버 재시작 · 여러 번 물어도 그대로).
 *
 * <p>mode: auto(위 규칙) · all_in(모두 출근) · all_out(모두 퇴근) · fixed(관리자 고정: 매일 KST fixedOn~fixedOff 에 모두 출근, 밖이면 모두 퇴근).
 * fixed 는 자동 교대 · 개인 행동 프로필(접속 시간대)보다 우선하고, 새로 만든 에이전트도 그대로 따른다 (설정이 한 줄짜리 전역값).
 * 해제(auto 로 되돌리기)할 때만 자동 교대로 돌아간다. 관리자가 끈 에이전트(settings.enabled=false)는 늘 퇴근.
 * 설정을 바꿀 때마다 version 이 오르고, 실행기가 GET /agent/duty 로 읽은 version 을 agent_duty_acks 에 남겨 "실제로 전달됐는지"를 보여 준다.
 * mode 는 {@code agent_workforce} 에 저장돼 서버가 재시작해도 그대로다. all_in 이면 응답에 forcedOnDuty=true 를 실어
 * 실행기가 개인 귀가 · 쉬러 나가기까지 멈추게 한다 (agents/duty.mjs).
 */
@Service
public class AgentRoster {

    static final ZoneId KST = ZoneId.of("Asia/Seoul");
    static final double OFF_HOURS_WEIGHT = 0.35;
    /** 출근해도 가끔 집에 다녀오는 시간(쉬는 시간)을 메우려고 목표보다 조금 더 출근시킨다 */
    static final double REST_COMPENSATION = 1.15;

    public record Settings(String mode, int targetOnline, int shiftHours, int fixedOnMinute, int fixedOffMinute, long version) {
        public Settings(String mode, int targetOnline, int shiftHours) {
            this(mode, targetOnline, shiftHours, 540, 1320, 1);
        }
    }

    static final List<String> MODES = List.of("auto", "all_in", "all_out", "fixed");
    /** 실행기는 15초마다 묻는다. 이 시간 안에 읽지 않은 출근 대상은 "전달 안 됨"으로 센다 */
    static final Duration ACK_GRACE = Duration.ofMinutes(2);

    record Member(UUID playerId, String loginId, String nickname, List<Integer> activeHours, boolean enabled, Boolean forcedDuty) {
        Member(UUID playerId, String nickname, List<Integer> activeHours, boolean enabled) {
            this(playerId, null, nickname, activeHours, enabled, null);
        }

        Member(UUID playerId, String nickname, List<Integer> activeHours, boolean enabled, Boolean forcedDuty) {
            this(playerId, null, nickname, activeHours, enabled, forcedDuty);
        }
    }

    /** forced: 관리자 모두 출근 — 실행기는 교대 퇴근 · 개인 귀가 · 쉬러 나가기를 멈춘다 */
    public record Duty(boolean onDuty, Instant until, String reason, String mode, boolean forced) {
        public Duty(boolean onDuty, Instant until, String reason) {
            this(onDuty, until, reason, "auto", false);
        }
    }

    private final JdbcClient db;
    private final JsonMapper json;
    private ObjectProvider<Island> island;
    private AgentAccounts accounts;
    private Clock clock = Clock.systemUTC();

    public AgentRoster(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @Autowired
    void livePopulation(ObjectProvider<Island> island, AgentAccounts accounts) {
        this.island = island;
        this.accounts = accounts;
    }

    void clock(Clock clock) {
        this.clock = clock;
    }

    public Settings settings() {
        return db.sql("SELECT mode,target_online,shift_hours,fixed_on_minute,fixed_off_minute,settings_version FROM agent_workforce WHERE id=1")
                .query((rs, i) -> new Settings(rs.getString(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5), rs.getLong(6))).optional()
                .orElse(new Settings("auto", 30, 3));
    }

    public Settings update(UUID adminId, Map<String, Object> in) {
        Settings now = settings();
        String mode = in.get("mode") == null ? now.mode() : String.valueOf(in.get("mode"));
        if (!MODES.contains(mode)) throw new ApiProblem(400, "INVALID_MODE", "mode 는 auto · all_in · all_out · fixed 입니다.");
        int target = intOf(in.get("targetOnline"), now.targetOnline(), 0, 500, "targetOnline 은 0~500 입니다.");
        int shift = intOf(in.get("shiftHours"), now.shiftHours(), 1, 24, "shiftHours 는 1~24 입니다.");
        int on = minuteOf(in.get("fixedOn"), now.fixedOnMinute());
        int off = minuteOf(in.get("fixedOff"), now.fixedOffMinute());
        if (on == off) throw new ApiProblem(400, "INVALID_WORKFORCE", "출근 시각과 퇴근 시각이 같습니다.");
        if (in.get("populationTarget") != null) {
            int population = intOf(in.get("populationTarget"), POPULATION_MAX, 0, POPULATION_MAX, "populationTarget 은 0~" + POPULATION_MAX + " 입니다.");
            db.sql("UPDATE agent_workforce SET population_target=? WHERE id=1").param(population).update();
        }
        boolean changed = !mode.equals(now.mode()) || target != now.targetOnline() || shift != now.shiftHours()
                || on != now.fixedOnMinute() || off != now.fixedOffMinute();
        db.sql("""
                INSERT INTO agent_workforce(id,mode,target_online,shift_hours,fixed_on_minute,fixed_off_minute,settings_version,updated_by,updated_at)
                VALUES (1,?,?,?,?,?,2,?,now())
                ON CONFLICT (id) DO UPDATE SET mode=EXCLUDED.mode,target_online=EXCLUDED.target_online,shift_hours=EXCLUDED.shift_hours,
                  fixed_on_minute=EXCLUDED.fixed_on_minute,fixed_off_minute=EXCLUDED.fixed_off_minute,
                  settings_version=agent_workforce.settings_version + CASE WHEN ? THEN 1 ELSE 0 END,
                  updated_by=EXCLUDED.updated_by,updated_at=CASE WHEN ? THEN now() ELSE agent_workforce.updated_at END
                """).params(mode, target, shift, on, off, adminId, changed, changed).update();
        if (in.get("mode") != null) {
            db.sql("UPDATE agent_runtime_controls SET settings=settings-'forceDuty',updated_at=now() WHERE settings->'forceDuty' IS NOT NULL").update();
        }
        return settings();
    }

    /**
     * 관리자 목록 · 상세에서 고른 에이전트만 즉시 출근/퇴근시키거나(null) 자동 교대로 돌린다.
     * 전체 설정 버전(settings_version)은 올리지 않는다: 개별 조작이 다른 에이전트의 "실행기 반영" 상태를 흔들지 않게 (2026-11-10).
     * 대신 에이전트마다 dutyChangedAt 을 남기고, 실행기가 그 뒤에 읽었는지로 반영 여부를 본다 ({@link #dutyStatus}).
     */
    public int setDuty(UUID adminId, List<UUID> playerIds, Boolean onDuty) {
        List<UUID> ids = playerIds == null ? List.of() : playerIds.stream().filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty() || ids.size() > 100 || ids.stream().anyMatch(id -> !accounts.isAgent(id)))
            throw new ApiProblem(400, "INVALID_PLAYERS", "에이전트를 1~100명 선택해 주세요.");
        Timestamp at = Timestamp.from(clock.instant());
        for (UUID id : ids) {
            if (onDuty == null) {
                db.sql("""
                        INSERT INTO agent_runtime_controls(player_id,settings,updated_at) VALUES (?,jsonb_build_object('dutyChangedAt',CAST(? AS timestamptz)),now())
                        ON CONFLICT (player_id) DO UPDATE SET settings=(agent_runtime_controls.settings-'forceDuty') || EXCLUDED.settings,updated_at=now()
                        """).params(id, at).update();
            } else {
                db.sql("""
                        INSERT INTO agent_runtime_controls(player_id,settings,updated_at)
                        VALUES (?,jsonb_build_object('forceDuty',?,'dutyChangedAt',CAST(? AS timestamptz)),now())
                        ON CONFLICT (player_id) DO UPDATE SET settings=agent_runtime_controls.settings || EXCLUDED.settings,updated_at=now()
                        """).params(id, onDuty, at).update();
            }
        }
        return ids.size();
    }

    /** 실행기가 마지막으로 읽은 출근 상태 (agent_duty_acks 한 줄) */
    record Ack(long version, boolean onDuty, Instant seenAt) {
    }

    /**
     * 관리자 상세: 이 에이전트 한 명의 접속 여부 / 출근 여부 / 실행기 반영 여부.
     * 화면이 출근 요청 뒤 최대 15초 동안 다시 읽어 "출근 완료" 또는 "실행기 미응답"을 정한다.
     */
    public Map<String, Object> dutyStatus(UUID playerId) {
        if (playerId == null || accounts == null || !accounts.isAgent(playerId))
            throw new ApiProblem(404, "AGENT_NOT_FOUND", "에이전트를 찾을 수 없습니다.");
        Settings s = settings();
        List<Member> all = members();
        Member me = all.stream().filter(m -> m.playerId().equals(playerId)).findFirst().orElse(null);
        Instant now = clock.instant();
        Duty duty = me == null ? new Duty(false, null, "카드 꺼짐", s.mode(), false) : decide(me, all, effective(s, humanOnline()), now, onlineCap);
        Ack ack = db.sql("SELECT version,on_duty,seen_at FROM agent_duty_acks WHERE player_id=?").param(playerId)
                .query((rs, i) -> new Ack(rs.getLong(1), rs.getBoolean(2), rs.getTimestamp(3).toInstant())).list()
                .stream().findFirst().orElse(null);
        Instant changedAt = db.sql("SELECT settings->>'dutyChangedAt' FROM agent_runtime_controls WHERE player_id=?").param(playerId)
                .query(String.class).list().stream().filter(Objects::nonNull).findFirst().map(AgentRoster::instantOrNull).orElse(null);
        String nickname = me != null ? me.nickname()
                : db.sql("SELECT nickname FROM players WHERE id=?").param(playerId).query(String.class).list().stream().findFirst().orElse(null);
        return dutyStatusOf(playerId, nickname, me == null ? null : me.forcedDuty(), me != null && me.enabled(), duty, online(playerId),
                ack, s.version(), changedAt, now);
    }

    static Map<String, Object> dutyStatusOf(UUID playerId, String nickname, Boolean individual, boolean enabled, Duty duty, boolean online,
            Ack ack, long version, Instant changedAt, Instant now) {
        String runner;
        if (ack == null) runner = "none";
        else if (ack.version() >= version && ack.onDuty() == duty.onDuty() && (changedAt == null || !ack.seenAt().isBefore(changedAt))) runner = "applied";
        else if (ack.seenAt().isBefore(now.minus(ACK_GRACE))) runner = "stale";
        else runner = "waiting";
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("state", runner);
        r.put("seenAt", ack == null ? null : ack.seenAt());
        r.put("onDuty", ack == null ? null : ack.onDuty());
        r.put("version", ack == null ? null : ack.version());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("nickname", nickname);
        out.put("online", online);
        out.put("enabled", enabled);
        out.put("onDuty", duty.onDuty());
        out.put("mode", duty.mode());
        out.put("reason", duty.reason());
        out.put("forced", duty.forced());
        out.put("until", duty.until());
        out.put("individual", individual == null ? "auto" : individual ? "in" : "out");
        out.put("changedAt", changedAt);
        out.put("version", version);
        out.put("runner", r);
        return out;
    }

    static Instant instantOrNull(String text) {
        try {
            return OffsetDateTime.parse(text.strip().replace(' ', 'T')).toInstant();
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** 지금 섬에 접속해 있는지 (섬 실시간 명단) */
    boolean online(UUID playerId) {
        Island live = island == null ? null : island.getIfAvailable();
        if (live == null) return false;
        for (Map<String, Object> row : live.liveList()) if (playerId.equals(row.get("playerId"))) return true;
        return false;
    }

    /** "09:30" · 570(분) → 하루 중 분 (KST). 비면 fallback */
    static int minuteOf(Object v, int fallback) {
        if (v == null) return fallback;
        if (v instanceof Number n) {
            if (n.doubleValue() != Math.rint(n.doubleValue()) || n.intValue() < 0 || n.intValue() > 1439)
                throw new ApiProblem(400, "INVALID_WORKFORCE", "시각은 00:00~23:59 입니다.");
            return n.intValue();
        }
        String t = String.valueOf(v).strip();
        if (!t.matches("([01]?\\d|2[0-3]):[0-5]\\d")) throw new ApiProblem(400, "INVALID_WORKFORCE", "시각은 HH:MM (00:00~23:59) 입니다.");
        String[] p = t.split(":");
        return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
    }

    static String clockText(int minute) {
        return String.format("%02d:%02d", minute / 60, minute % 60);
    }

    /** KST 분이 [on, off) 안이면 출근 (자정을 넘기는 22:00~06:00 도 됨) */
    static boolean inFixedWindow(int minute, int on, int off) {
        return on < off ? minute >= on && minute < off : minute >= on || minute < off;
    }

    /** 다음 전환 시각 (지금 출근이면 퇴근 시각, 퇴근이면 출근 시각) */
    static Instant nextFixedSwitch(Instant now, int on, int off) {
        var local = now.atZone(KST);
        int minute = local.getHour() * 60 + local.getMinute();
        int target = inFixedWindow(minute, on, off) ? off : on;
        var at = local.toLocalDate().atStartOfDay(KST).plusMinutes(target);
        if (!at.toInstant().isAfter(now)) at = at.plusDays(1);
        return at.toInstant();
    }

    /**
     * 에이전트 총원 상한 (운영 안정화 2026-11-07: DB 기본값 · 실행기 AGENT_MAX 와 같은 150).
     * 300 확대는 별도 부하 시험 뒤에만 (작업지시 '운영 부하 기준'). 관리자 화면은 view 의 populationMax 를 입력 상한으로 쓴다.
     */
    static final int POPULATION_MAX = 150;

    private static int intOf(Object v, int fallback, int min, int max, String message) {
        if (v == null) return fallback;
        if (!(v instanceof Number n) || n.intValue() < min || n.intValue() > max || n.doubleValue() != Math.rint(n.doubleValue()))
            throw new ApiProblem(400, "INVALID_WORKFORCE", message);
        return n.intValue();
    }

    List<Member> members() {
        return db.sql("""
                SELECT p.id, c.login_id, p.nickname, c.card::text, COALESCE(rc.settings::text, '{}')
                  FROM agent_cards c
                  JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                  JOIN players p ON p.account_id=ai.account_id
                  LEFT JOIN agent_runtime_controls rc ON rc.player_id=p.id
                 WHERE c.enabled ORDER BY p.nickname
                """).query((rs, i) -> {
            JsonNode card = json.readTree(rs.getString(4));
            JsonNode hours = card.path("profile").path("activeHours");
            List<Integer> active = hours.isArray() && hours.size() == 2 ? List.of(hours.get(0).asInt(), hours.get(1).asInt()) : null;
            JsonNode settings = json.readTree(rs.getString(5));
            boolean enabled = !settings.path("enabled").isBoolean() || settings.path("enabled").asBoolean();
            Boolean forcedDuty = settings.path("forceDuty").isBoolean() ? settings.path("forceDuty").asBoolean() : null;
            return new Member(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), active, enabled, forcedDuty);
        }).list();
    }

    /** 실행기가 실제로 띄워야 할 로그인 id. 전체 카드 앞부분이 아니라 서버가 고른 현재 교대 명단을 내린다. */
    List<String> runnerLogins() {
        Settings effective = effective(settings(), humanOnline());
        List<Member> all = members();
        Instant now = clock.instant();
        java.util.Set<UUID> allowed = allowedOnDuty(all, effective, now, onlineCap);
        List<String> selected = new ArrayList<>(all.stream()
                .filter(m -> decide(m, all, effective, now, allowed).onDuty())
                .map(Member::loginId).filter(Objects::nonNull).toList());
        // 새 카드 한 명은 현재 교대 앞에 두어 실행기가 꽉 찼 때도 가입 자리를 보장한다.
        List<String> pending = db.sql("""
                SELECT c.login_id FROM agent_cards c
                LEFT JOIN auth_identities ai ON ai.provider='LOCAL' AND ai.provider_subject=c.login_id
                WHERE c.enabled AND ai.account_id IS NULL ORDER BY c.created_at,c.login_id
                """).query(String.class).list();
        if (pending.isEmpty()) return selected.stream().distinct().toList();
        List<String> withBootstrapSlot = new ArrayList<>();
        withBootstrapSlot.add(pending.get(0));
        withBootstrapSlot.addAll(selected);
        withBootstrapSlot.addAll(pending.subList(1, pending.size()));
        return withBootstrapSlot.stream().distinct().toList();
    }

    /** 실행기용: 내가 지금 출근인지, 언제까지인지 */
    public Duty dutyOf(UUID playerId) {
        Settings s = settings();
        List<Member> all = members();
        Member me = all.stream().filter(m -> m.playerId().equals(playerId)).findFirst().orElse(null);
        Instant now = clock.instant();
        if (me == null) return new Duty(true, null, "카드 없음 (교대 밖)", s.mode(), false);
        return decide(me, all, effective(s, humanOnline()), now, onlineCap);
    }

    /** 한 번 계산한 현재 출근 상태. 관리자 목록과 출근자 화면이 닉네임이 아니라 ID로 정확히 연결한다. */
    public Map<UUID, Duty> dutySnapshot() {
        Settings s = settings();
        List<Member> all = members();
        Settings effective = effective(s, humanOnline());
        Instant now = clock.instant();
        Map<UUID, Duty> out = new LinkedHashMap<>();
        java.util.Set<UUID> allowed = allowedOnDuty(all, effective, now, onlineCap);
        for (Member member : all) out.put(member.playerId(), decide(member, all, effective, now, allowed));
        return out;
    }

    static Settings effective(Settings settings, int humanOnline) {
        if (!"auto".equals(settings.mode())) return settings;
        return new Settings(settings.mode(), Math.max(0, settings.targetOnline() - Math.max(0, humanOnline)), settings.shiftHours());
    }

    int humanOnline() {
        Island live = island == null ? null : island.getIfAvailable();
        if (live == null || accounts == null) return 0;
        java.util.Set<UUID> players = new java.util.HashSet<>();
        for (Map<String, Object> row : live.liveList()) if (row.get("playerId") instanceof UUID id) players.add(id);
        return Math.max(0, players.size() - accounts.agentIdsAmong(players).size());
    }

    /**
     * 동시 출근 절대 상한 (2026-11-19): 모드(교대 자동 · 모두 출근 · 고정 · 개별 출근)와 상관없이 섬의 AI 주민은 이 수를 넘지 않는다.
     * 넘치는 주민은 "접속 상한" 퇴근 (하던 행동은 끝내고 나감). 개별 출근 → 나머지는 교대 순번 순으로 자리를 받는다.
     */
    static final int ONLINE_CAP = 50;
    /** 운영 값: AGENT_ONLINE_CAP (기본 50). 관리자 화면에서는 바꿀 수 없다. */
    @org.springframework.beans.factory.annotation.Value("${app.agents.online-cap:50}") int onlineCap = ONLINE_CAP;

    static Duty decide(Member me, List<Member> all, Settings s, Instant now) {
        return decide(me, all, s, now, ONLINE_CAP);
    }

    static Duty decide(Member me, List<Member> all, Settings s, Instant now, int cap) {
        // me 가 명단의 같은 ID 와 다르게 들어오면(테스트 · 방금 바뀐 개별 출근) 그 값으로 바꿔 끼워 상한을 계산한다
        List<Member> view = all.contains(me) ? all : all.stream().map(m -> m.playerId().equals(me.playerId()) ? me : m).toList();
        if (!view.contains(me)) { view = new ArrayList<>(view); view.add(me); }
        return decide(me, view, s, now, allowedOnDuty(view, s, now, cap));
    }

    static Duty decide(Member me, List<Member> all, Settings s, Instant now, java.util.Set<UUID> allowed) {
        Duty mine = decideUncapped(me, all, s, now, null);
        if (!mine.onDuty() || allowed.contains(me.playerId())) return mine;
        return new Duty(false, mine.until(), "접속 상한", mine.mode(), false);
    }

    /** 상한 안에 드는 출근자: 관리자 개별 출근이 먼저, 그다음 교대 순번 (작을수록 먼저) · 같으면 ID 순. 한 번에 O(n log n). */
    static java.util.Set<UUID> allowedOnDuty(List<Member> all, Settings s, Instant now) {
        return allowedOnDuty(all, s, now, ONLINE_CAP);
    }

    static java.util.Set<UUID> allowedOnDuty(List<Member> all, Settings s, Instant now, int cap) {
        long shiftSec = Math.max(1, s.shiftHours()) * 3600L;
        int hour = now.atZone(KST).getHour();
        java.util.Set<UUID> auto = "auto".equals(s.mode()) ? autoSelected(all, s, now) : java.util.Set.of();
        record Ranked(UUID id, double rank) {}
        List<Ranked> on = new ArrayList<>();
        for (Member m : all) {
            Duty d = decideUncapped(m, all, s, now, auto);
            if (d.onDuty()) on.add(new Ranked(m.playerId(), "individual".equals(d.mode()) ? -1 : rotationScore(m, hour, now, shiftSec)));
        }
        if (on.size() <= cap) { java.util.Set<UUID> out = new java.util.HashSet<>(); for (Ranked r : on) out.add(r.id()); return out; }
        on.sort(java.util.Comparator.comparingDouble(Ranked::rank).thenComparing(Ranked::id));
        java.util.Set<UUID> out = new java.util.HashSet<>();
        for (int i = 0; i < Math.max(0, cap); i++) out.add(on.get(i).id());
        return out;
    }

    /** 교대 자동에서 이번 시간 출근 대상 (점수는 한 사람당 한 번만 계산) */
    static java.util.Set<UUID> autoSelected(List<Member> all, Settings s, Instant now) {
        long shiftSec = s.shiftHours() * 3600L;
        int hour = now.atZone(KST).getHour();
        List<Member> enabled = all.stream().filter(Member::enabled).toList();
        int target = Math.min(s.targetOnline(), enabled.size());
        if (target <= 0) return java.util.Set.of();
        Map<UUID, Double> score = new java.util.HashMap<>();
        for (Member m : enabled) score.put(m.playerId(), rotationScore(m, hour, now, shiftSec));
        java.util.Set<UUID> out = new java.util.HashSet<>();
        enabled.stream().sorted(java.util.Comparator.comparingDouble(m -> score.get(m.playerId())))
                .limit(target).forEach(m -> out.add(m.playerId()));
        return out;
    }

    static Duty decideUncapped(Member me, List<Member> all, Settings s, Instant now, java.util.Set<UUID> autoSelected) {
        long shiftSec = s.shiftHours() * 3600L;
        long offset = Math.floorMod(hash(me.playerId().toString()), shiftSec);
        long slot = Math.floorDiv(now.getEpochSecond() + offset, shiftSec);
        Instant until = Instant.ofEpochSecond((slot + 1) * shiftSec - offset);
        if (!me.enabled()) return new Duty(false, null, "관리자가 끔", s.mode(), false);
        if (me.forcedDuty() != null) return me.forcedDuty()
                ? new Duty(true, null, "관리자 개별 출근", "individual", true)
                : new Duty(false, null, "관리자 개별 퇴근", "individual", false);
        if ("all_in".equals(s.mode())) return new Duty(true, null, "모두 출근", "all_in", true);
        if ("all_out".equals(s.mode())) return new Duty(false, null, "모두 퇴근", "all_out", false);
        if ("fixed".equals(s.mode())) {
            var local = now.atZone(KST);
            boolean on = inFixedWindow(local.getHour() * 60 + local.getMinute(), s.fixedOnMinute(), s.fixedOffMinute());
            Instant next = nextFixedSwitch(now, s.fixedOnMinute(), s.fixedOffMinute());
            // 고정 출근이면 forced: 개인 귀가 · 쉬러 나가기 없이 퇴근 시각까지 섬에 있는다
            return on ? new Duty(true, next, "관리자 고정 출근", "fixed", true) : new Duty(false, next, "관리자 고정 퇴근", "fixed", false);
        }
        java.util.Set<UUID> selectedIds = autoSelected != null ? autoSelected : autoSelected(all, s, now);
        if (selectedIds.isEmpty()) return new Duty(false, until, "출근할 사람 없음");
        boolean selected = selectedIds.contains(me.playerId());
        return new Duty(selected, until, selected ? "교대 출근" : "교대 쉼");
    }

    static double rotationScore(Member member, int hour, Instant now, long shiftSec) {
        long offset = Math.floorMod(hash(member.playerId().toString()), shiftSec);
        long slot = Math.floorDiv(now.getEpochSecond() + offset, shiftSec);
        return unit(member.playerId() + ":" + slot) / Math.max(0.01, weight(member, hour));
    }

    static double weight(Member m, int hour) {
        List<Integer> h = m.activeHours();
        if (h == null) return 1;
        int s = h.get(0), e = h.get(1);
        boolean in = s <= e ? hour >= s && hour < e : hour >= s || hour < e;
        return in ? 1 : OFF_HOURS_WEIGHT;
    }

    /**
     * 실행기 전달 상태: 켜진 에이전트 중 지금 설정 버전을 읽은 수 · 아직 못 읽은 수 · 2분 넘게 못 읽은(실패) 수.
     * 관리자 화면은 confirmed=true 일 때만 "반영됨"을 보여 준다 (명령이 실행기까지 갔는지와 성공 표시를 일치시킨다).
     */
    Map<String, Object> delivery(Settings s, List<Member> all, Instant now) {
        Map<UUID, Long> acked = new HashMap<>();
        db.sql("SELECT player_id, version FROM agent_duty_acks").query((rs, i) -> acked.put(rs.getObject(1, UUID.class), rs.getLong(2))).list();
        Instant changedAt = db.sql("SELECT updated_at FROM agent_workforce WHERE id=1").query(Timestamp.class).optional()
                .map(Timestamp::toInstant).orElse(now);
        List<Member> enabled = all.stream().filter(Member::enabled).toList();
        return deliveryOf(enabled, acked, s.version(), changedAt, now);
    }

    static Map<String, Object> deliveryOf(List<Member> enabled, Map<UUID, Long> acked, long version, Instant changedAt, Instant now) {
        long done = enabled.stream().filter(m -> acked.getOrDefault(m.playerId(), 0L) >= version).count();
        long waiting = enabled.size() - done;
        boolean late = Duration.between(changedAt, now).compareTo(ACK_GRACE) > 0;
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("acked", done);
        d.put("waiting", late ? 0 : waiting);
        d.put("failed", late ? waiting : 0);
        d.put("targets", enabled.size());
        d.put("confirmed", waiting == 0);
        d.put("changedAt", changedAt);
        d.put("notReached", enabled.stream().filter(m -> acked.getOrDefault(m.playerId(), 0L) < version).map(Member::nickname).limit(10).toList());
        return d;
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

    /**
     * 실행기가 읽은 설정 버전 · 출근 여부를 남긴다 (값이 바뀔 때 · 1분에 한 번 · 관리자가 이 에이전트 출퇴근을 바꾼 뒤 처음 읽을 때만 쓴다).
     * 마지막 조건 덕분에 출근 상태가 그대로인 요청(이미 퇴근인데 지금 퇴근)도 다음 확인(15초) 안에 "반영됨"이 된다.
     */
    public void ack(UUID playerId, long version, boolean onDuty) {
        db.sql("""
                INSERT INTO agent_duty_acks(player_id,version,on_duty,seen_at) VALUES (?,?,?,?)
                ON CONFLICT (player_id) DO UPDATE SET version=EXCLUDED.version, on_duty=EXCLUDED.on_duty, seen_at=EXCLUDED.seen_at
                 WHERE agent_duty_acks.version <> EXCLUDED.version OR agent_duty_acks.on_duty <> EXCLUDED.on_duty
                    OR agent_duty_acks.seen_at < EXCLUDED.seen_at - interval '1 minute'
                    OR agent_duty_acks.seen_at < (SELECT (rc.settings->>'dutyChangedAt')::timestamptz FROM agent_runtime_controls rc
                                                   WHERE rc.player_id = EXCLUDED.player_id)
                """).params(playerId, version, onDuty, Timestamp.from(clock.instant())).update();
    }

    /** 관리자: 설정 · 예상 동시 인원 · 지금 출근 명단 · 실행기 전달 상태 */
    public Map<String, Object> view() {
        Settings s = settings();
        int humans = humanOnline();
        Settings effective = effective(s, humans);
        List<Member> all = members();
        Instant now = clock.instant();
        List<String> onDuty = new ArrayList<>();
        List<UUID> onDutyIds = new ArrayList<>();
        java.util.Set<UUID> allowed = allowedOnDuty(all, effective, now, onlineCap);
        for (Member m : all) if (decide(m, all, effective, now, allowed).onDuty()) {
            onDuty.add(m.nickname());
            onDutyIds.add(m.playerId());
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", s.mode());
        out.put("targetOnline", s.targetOnline());
        out.put("humanOnline", humans);
        out.put("effectiveAgentTarget", effective.targetOnline());
        out.put("populationTarget", db.sql("SELECT population_target FROM agent_workforce WHERE id=1").query(Integer.class).optional().orElse(0));
        out.put("populationMax", POPULATION_MAX);
        out.put("onlineCap", onlineCap);
        out.put("shiftHours", s.shiftHours());
        out.put("agents", all.size());
        out.put("enabledAgents", all.stream().filter(Member::enabled).count());
        out.put("expectedOnDuty", onDuty.size());
        out.put("onDutyNow", onDuty.size());
        out.put("onDuty", onDuty);
        out.put("onDutyIds", onDutyIds);
        out.put("version", s.version());
        out.put("fixedOn", clockText(s.fixedOnMinute()));
        out.put("fixedOff", clockText(s.fixedOffMinute()));
        out.put("nextSwitchAt", "fixed".equals(s.mode()) ? nextFixedSwitch(now, s.fixedOnMinute(), s.fixedOffMinute()) : null);
        out.put("disabled", all.stream().filter(m -> !m.enabled()).count());
        out.put("delivery", delivery(s, all, now));
        return out;
    }
}
