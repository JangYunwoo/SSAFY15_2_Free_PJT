package com.ssafy.seoulisland.ops;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

import com.ssafy.seoulisland.admin.ops.FeatureSwitch;
import com.ssafy.seoulisland.admin.ops.FeatureSwitches;
import com.ssafy.seoulisland.admin.ops.MaintenanceGate;
import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.npc.NpcOpsStatus;
import com.ssafy.seoulisland.ops.role.NodePeers;

/**
 * 운영 상태 한 화면 (9번 2-e). 노드마다 숫자 묶음({@link OpsMetrics}) + drain 상태를 모으고, 임계치({@link OpsThresholds})로
 * {@code ok|warn|critical} 과 경고 목록을 서버가 정한다 (화면은 색만).
 *
 * <p>피어 노드는 {@link NodePeers} (설정된 주소만) 로 묻는다. 응답 없는 노드는 {@code ok:false} — 전체 응답은 그대로 200.
 * 새 수집기 · 스레드 없음: 요청 때 읽기만.
 */
@Service
public class OpsOverviewService {

    public static final String OK = "ok", WARN = "warn", CRITICAL = "critical", INFO = "info";
    /** 5번(배틀로얄 관리자 화면) 탭 id — 관리자 콘솔이 이 탭으로 연결 */
    public static final String BATTLE_ADMIN_TAB = "battle";

    private final OpsMetrics metrics;
    private final RoomDrain drain;
    private final NodePeers peers;
    private final OpsThresholds thresholds;
    private final ObjectProvider<MaintenanceGate> maintenance;
    private final ObjectProvider<FeatureSwitches> switches;
    private final ObjectProvider<NpcOpsStatus> npc;

    public OpsOverviewService(OpsMetrics metrics, RoomDrain drain, NodePeers peers, OpsThresholds thresholds,
            ObjectProvider<MaintenanceGate> maintenance, ObjectProvider<FeatureSwitches> switches,
            ObjectProvider<NpcOpsStatus> npc) {
        this.metrics = metrics;
        this.drain = drain;
        this.peers = peers;
        this.thresholds = thresholds;
        this.maintenance = maintenance;
        this.switches = switches;
        this.npc = npc;
    }

    public Map<String, Object> overview() {
        List<Map<String, Object>> raw = new ArrayList<>();
        Map<String, Object> self = new LinkedHashMap<>();
        self.put("url", "self");
        self.put("ok", true);
        self.putAll(drain.status());
        self.put("metrics", metrics.snapshot());
        raw.add(self);
        raw.addAll(peers.askAll());

        List<Map<String, Object>> warnings = new ArrayList<>();
        List<Map<String, Object>> nodes = new ArrayList<>();
        double battleRooms = 0, battlePlayers = 0, islandOnline = 0;
        boolean anyBattle = false, anyIsland = false;
        for (Map<String, Object> r : raw) {
            Map<String, Object> node = node(r, thresholds, warnings);
            nodes.add(node);
            if (node.get("metrics") instanceof Map<?, ?> m) {
                if (m.get("battleRooms") instanceof Number n) { battleRooms += n.doubleValue(); anyBattle = true; }
                if (m.get("battlePlayers") instanceof Number n) battlePlayers += n.doubleValue();
                if (m.get("islandOnline") instanceof Number n) { islandOnline += n.doubleValue(); anyIsland = true; }
            }
        }
        islandOwners(nodes, warnings);
        Map<String, Object> npcStatus = npcStatus(warnings);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", worst(warnings));
        out.put("generatedAt", Instant.now().toString());
        out.put("warnings", warnings);
        out.put("nodes", nodes);
        out.put("maintenance", maintenanceStatus());
        out.put("featureSwitchesOff", switchesOff());
        out.put("npc", npcStatus);
        Map<String, Object> battle = new LinkedHashMap<>();
        battle.put("rooms", anyBattle ? (long) battleRooms : null);
        battle.put("players", anyBattle ? (long) battlePlayers : null);
        battle.put("adminTab", BATTLE_ADMIN_TAB);
        out.put("battle", battle);
        out.put("islandOnline", anyIsland ? (long) islandOnline : null);
        Map<String, Object> th = new LinkedHashMap<>();
        th.put("cpuWarn", thresholds.cpuWarn());
        th.put("cpuCritical", thresholds.cpuCritical());
        th.put("heapWarn", thresholds.heapWarn());
        th.put("heapCritical", thresholds.heapCritical());
        th.put("tickP99WarnMs", thresholds.tickP99WarnMs());
        th.put("tickP99CriticalMs", thresholds.tickP99CriticalMs());
        th.put("queueOldestWarnSeconds", thresholds.queueOldestWarn().toSeconds());
        th.put("islandRideLagWarnMs", thresholds.islandRideLagWarnMs());
        th.put("islandFastLagWarnMs", thresholds.islandFastLagWarnMs());
        th.put("islandResumeRateWarn", thresholds.islandResumeRateWarn());
        out.put("thresholds", th);
        return out;
    }

    /** 노드 하나: 고정 칸 + 칸별 등급 + 노드 등급. 경고는 {@code warnings} 에 더한다 */
    static Map<String, Object> node(Map<String, Object> raw, OpsThresholds t, List<Map<String, Object>> warnings) {
        String url = String.valueOf(raw.get("url"));
        boolean ok = Boolean.TRUE.equals(raw.get("ok"));
        Map<String, Object> node = new LinkedHashMap<>();
        node.put("url", url);
        node.put("ok", ok);
        node.put("color", raw.get("color"));
        node.put("roles", raw.get("roles"));
        node.put("draining", raw.get("draining"));
        node.put("rooms", raw.get("rooms"));
        node.put("games", raw.get("games"));
        node.put("capacity", raw.get("capacity"));
        node.put("error", raw.get("error"));
        List<Map<String, Object>> mine = new ArrayList<>();
        Map<String, Object> levels = new LinkedHashMap<>();
        Map<String, Object> m = null;
        if (!ok) {
            mine.add(warning(WARN, "NODE_UNREACHABLE", url, "노드가 응답하지 않아요" + (raw.get("error") != null ? " (" + raw.get("error") + ")" : ""), null));
        } else {
            m = metricsOf(raw.get("metrics"));
            evaluate(url, m, raw.get("capacity"), t, levels, mine);
        }
        node.put("metrics", m);
        node.put("levels", levels);
        node.put("status", ok ? worst(mine) : WARN);
        warnings.addAll(mine);
        return node;
    }

    /** 고정 칸만 (모르는 칸 · 숫자 아닌 값은 버림, 없는 칸은 null) */
    static Map<String, Object> metricsOf(Object raw) {
        Map<String, Object> m = new LinkedHashMap<>();
        Map<?, ?> in = raw instanceof Map<?, ?> x ? x : Map.of();
        for (String f : OpsMetrics.FIELDS) {
            m.put(f, in.get(f) instanceof Number n && Double.isFinite(n.doubleValue()) ? n.doubleValue() : null);
        }
        return m;
    }

    /** 임계치 (기본안 D9). 지표가 없으면 판단하지 않는다 (null ≠ 0) */
    static void evaluate(String node, Map<String, Object> m, Object capacity, OpsThresholds t,
            Map<String, Object> levels, List<Map<String, Object>> out) {
        Double cpu = max(num(m, "cpuProcess"), num(m, "cpuSystem"));
        if (cpu != null) {
            String lv = cpu >= t.cpuCritical() ? CRITICAL : cpu >= t.cpuWarn() ? WARN : OK;
            levels.put("cpu", lv);
            if (!OK.equals(lv)) out.add(warning(lv, "CPU_HIGH", node, "CPU " + pct(cpu), cpu));
        }
        Double heap = num(m, "heapRatio");
        if (heap != null) {
            String lv = heap >= t.heapCritical() ? CRITICAL : heap >= t.heapWarn() ? WARN : OK;
            levels.put("heap", lv);
            if (!OK.equals(lv)) out.add(warning(lv, "HEAP_HIGH", node, "힙 메모리 " + pct(heap), heap));
        }
        Double tick = max(num(m, "tickLagP99Ms"), num(m, "tickTimeP99Ms"));
        if (tick != null) {
            String lv = tick > t.tickP99CriticalMs() ? CRITICAL : tick > t.tickP99WarnMs() ? WARN : OK;
            levels.put("tick", lv);
            if (!OK.equals(lv)) out.add(warning(lv, "TICK_SLOW", node, "tick p99 " + Math.round(tick) + "ms", tick));
        }
        Double dbAccess = num(m, "tickDbAccess");
        if (dbAccess != null) {
            levels.put("tickDbAccess", dbAccess > 0 ? WARN : OK);
            if (dbAccess > 0) out.add(warning(WARN, "TICK_DB_ACCESS", node, "게임 tick 스레드에서 DB 를 " + Math.round(dbAccess) + "번 빌렸어요 (0 이어야 함)", dbAccess));
        }
        Double active = num(m, "dbActive"), maxPool = num(m, "dbMax"), pending = num(m, "dbPending");
        if (active != null || pending != null) {
            String lv = OK;
            if (active != null && maxPool != null && maxPool > 0 && active >= maxPool) {
                lv = CRITICAL;
                out.add(warning(CRITICAL, "DB_POOL_EXHAUSTED", node, "DB 연결을 모두 쓰고 있어요 (" + Math.round(active) + "/" + Math.round(maxPool) + ")", active));
            } else if (pending != null && pending > 0) {
                lv = WARN;
                out.add(warning(WARN, "DB_POOL_PENDING", node, "DB 연결을 기다리는 요청 " + Math.round(pending) + "개", pending));
            }
            levels.put("db", lv);
        }
        Double alive = num(m, "workerAlive");
        if (alive != null) {
            levels.put("worker", alive <= 0 ? CRITICAL : OK);
            if (alive <= 0) out.add(warning(CRITICAL, "WORKER_DOWN", node, "살아 있는 AI Worker 가 없어요", alive));
        }
        Double oldest = num(m, "queueOldestSeconds");
        if (oldest != null) {
            boolean old = oldest > t.queueOldestWarn().toSeconds();
            levels.put("queue", old ? WARN : OK);
            if (old) out.add(warning(WARN, "QUEUE_OLD", node, "생성 대기열 가장 오래된 작업 " + Math.round(oldest / 60) + "분", oldest));
        }
        island(node, m, t, levels, out);
        if (capacity instanceof Map<?, ?> cap) {
            String lv = OK;
            for (Map.Entry<?, ?> e : cap.entrySet()) {
                if (e.getValue() instanceof Map<?, ?> s && s.get("used") instanceof Number used && s.get("budget") instanceof Number budget
                        && budget.doubleValue() > 0 && used.doubleValue() >= budget.doubleValue()) {
                    lv = CRITICAL;
                    out.add(warning(CRITICAL, "ROOMS_FULL", node, e.getKey() + " 서버 방 한도가 찼어요 (" + used + "/" + budget + ")", used.doubleValue()));
                }
            }
            levels.put("capacity", lv);
        }
    }

    /** 섬 소유자는 노드 합 = 1 (14번 T5 · T8). 둘 이상이면 섬이 둘 → 위험. 지표를 내는 노드가 없으면 판단 안 함 */
    static void islandOwners(List<Map<String, Object>> nodes, List<Map<String, Object>> warnings) {
        double owners = 0;
        for (Map<String, Object> node : nodes) {
            if (node.get("metrics") instanceof Map<?, ?> m && m.get("islandOwner") instanceof Number n) {
                owners += n.doubleValue();
            }
        }
        if (owners > 1) {
            warnings.add(warning(CRITICAL, "ISLAND_TWO_OWNERS", "all", "섬을 받는 노드가 " + Math.round(owners) + "개예요 (1 이어야 함)", owners));
        }
    }

    /** 재접속 성공률을 판단할 최소 표본 (resume + expired). 적으면 한두 명으로 경고가 뜨지 않게 */
    static final int RESUME_RATE_MIN_SAMPLES = 20;

    /** 섬 동기화 (14번 T8): 동승 화면 지연 · 빠른 길 서버 지연 · 재접속 성공률 · 섬 유실. 지표가 없으면 판단 안 함 */
    static void island(String node, Map<String, Object> m, OpsThresholds t, Map<String, Object> levels, List<Map<String, Object>> out) {
        Double rideLag = num(m, "islandRideLagP95Ms");
        if (rideLag != null) {
            boolean slow = rideLag >= t.islandRideLagWarnMs();
            levels.put("islandRideLag", slow ? WARN : OK);
            if (slow) out.add(warning(WARN, "ISLAND_RIDE_LAG", node, "동승자 화면 지연 p95 " + Math.round(rideLag) + "ms", rideLag));
        }
        Double fast = num(m, "islandFastLagP95Ms");
        if (fast != null) {
            boolean slow = fast >= t.islandFastLagWarnMs();
            levels.put("islandFastLag", slow ? WARN : OK);
            if (slow) out.add(warning(WARN, "ISLAND_FAST_LAG", node, "동승 빠른 길 서버 지연 p95 " + Math.round(fast * 10) / 10.0 + "ms", fast));
        }
        Double ok = num(m, "islandResume"), expired = num(m, "islandResumeExpired");
        if (ok != null || expired != null) {
            double a = ok == null ? 0 : ok, b = expired == null ? 0 : expired;
            if (a + b >= RESUME_RATE_MIN_SAMPLES) {
                double rate = a / (a + b);
                boolean low = rate < t.islandResumeRateWarn();
                levels.put("islandResume", low ? WARN : OK);
                if (low) out.add(warning(WARN, "ISLAND_RESUME_LOW", node, "섬 재접속 성공률 " + pct(rate), rate));
            }
        }
        Double lost = num(m, "islandLost");
        if (lost != null) {
            levels.put("islandLost", lost > 0 ? WARN : OK);
            if (lost > 0) out.add(warning(WARN, "ISLAND_LOST", node, "섬 유실 추정 " + Math.round(lost) + "번 (기동 직후 넘기기 안내 없이 넘어옴 — 직전 프로세스 강제 종료?)", lost));
        }
    }

    private Map<String, Object> maintenanceStatus() {
        Map<String, Object> out = new LinkedHashMap<>();
        MaintenanceGate gate = maintenance.getIfAvailable();
        MaintenanceGate.Window w = gate == null ? null : gate.active().orElse(null);
        out.put("active", w != null);
        if (w != null) {
            out.put("id", w.id());
            out.put("startsAt", w.startsAt());
            out.put("endsAt", w.endsAt());
            out.put("message", w.message());
        }
        return out;
    }

    private List<Map<String, Object>> switchesOff() {
        FeatureSwitches s = switches.getIfAvailable();
        List<Map<String, Object>> out = new ArrayList<>();
        if (s == null) return out;
        for (FeatureSwitch f : FeatureSwitch.values()) {
            if (!s.isOn(f)) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("code", f.name());
                row.put("description", f.description());
                row.put("message", s.message(f));
                out.add(row);
            }
        }
        return out;
    }

    /** NPC 대화 상태 — {@code GET /admin/npc/ops} 의 status 와 같은 서비스 값 (이 노드) */
    private Map<String, Object> npcStatus(List<Map<String, Object>> warnings) {
        NpcOpsStatus ops = npc.getIfAvailable();
        if (ops == null) return null;
        Map<String, Object> s = ops.status();
        Map<String, Object> out = new LinkedHashMap<>();
        for (String k : List.of("control", "breaker", "used", "capacity", "relayMode", "relayCount", "queue", "queueMax")) {
            out.put(k, s.get(k));
        }
        npcWarnings(out, warnings);
        return out;
    }

    static void npcWarnings(Map<String, Object> s, List<Map<String, Object>> warnings) {
        if (Boolean.TRUE.equals(s.get("relayMode")) && s.get("relayCount") instanceof Number n && n.intValue() == 0) {
            warnings.add(warning(CRITICAL, "NPC_RELAY_OFFLINE", "self", "붙은 GPU 릴레이가 없어요 — 주민 대화는 쉬는 모드 노트로", 0.0));
        }
        if ("open".equals(String.valueOf(s.get("breaker")))) {
            warnings.add(warning(CRITICAL, "NPC_BREAKER_OPEN", "self", "LLM 이 잇달아 실패해 잠깐 멈췄어요", null));
        }
        if ("off".equals(String.valueOf(s.get("control")))) {
            warnings.add(warning(INFO, "NPC_OFF", "self", "주민 대화가 꺼져 있어요 (관리자가 끔)", null));
        }
    }

    static Map<String, Object> warning(String level, String code, String node, String message, Double value) {
        Map<String, Object> w = new LinkedHashMap<>();
        w.put("level", level);
        w.put("code", code);
        w.put("node", node);
        w.put("message", message);
        w.put("value", value);
        return w;
    }

    /** info 는 등급에 들어가지 않는다 */
    static String worst(List<Map<String, Object>> warnings) {
        String w = OK;
        for (Map<String, Object> x : warnings) {
            Object lv = x.get("level");
            if (CRITICAL.equals(lv)) return CRITICAL;
            if (WARN.equals(lv)) w = WARN;
        }
        return w;
    }

    private static Double num(Map<String, Object> m, String key) {
        return m != null && m.get(key) instanceof Number n ? n.doubleValue() : null;
    }

    private static Double max(Double a, Double b) {
        if (a == null) return b;
        if (b == null) return a;
        return Math.max(a, b);
    }

    private static String pct(double ratio) {
        return Math.round(ratio * 1000) / 10.0 + "%";
    }
}
