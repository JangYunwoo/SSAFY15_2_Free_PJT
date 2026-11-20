package com.ssafy.seoulisland.demo;

import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;
import com.ssafy.seoulisland.island.Island;

/**
 * 발표 시연 NPC "종빈" · "현민" (2026-11-20, docs/agents/nahyun-demo-interview.md).
 *
 * <p>AI 주민(에이전트) 계정이 아니다. 게임 서버가 자리 · 동작을 정하고 섬 모두에게 {@code {t:'demo-npc', list}} 로 알린다.
 * 화면은 이 둘을 다른 접속자처럼 그린다 (id {@code npc-<code>}): 이름표 · 말풍선 · 채팅 기록 · 감정표현이 다른 주민과 같은 길로 보인다.
 * 모습은 정한 플레이어 닉네임의 외형(players.look_json)을 그대로 쓴다. 못 찾으면 기본 외형.
 * 스위치 {@code DEMO_TRIO_ENABLED}(기본 켜짐)를 끄면 나타나지 않는다. 서버 메모리만 쓴다 (다시 켜면 평소 자리에서 시작).
 */
@Service
public class DemoTrio {
    private static final Logger log = LoggerFactory.getLogger(DemoTrio.class);

    /** 한 명의 고정 설정. home: 평소 자리 (나현 낚시 자리 -15.5, 88.5 옆 걷기 땅) · homeAnim: 평소 동작 (화면의 원격 주민 동작 이름). */
    public record Def(String code, String name, String lookNickname, double homeX, double homeZ, double homeYaw, String homeAnim) {
        public String id() { return "npc-" + code; }
    }
    /** 대답 순서: 나현(에이전트) → 현민 → 종빈. 물은 순서도 이 목록 순서. */
    public static final List<Def> DEFS = List.of(
            new Def("hyunmin", "현민", "따서갚는다니까", -12.5, 90.5, Math.PI, "work"),
            new Def("jongbin", "종빈", "사토루", -18.5, 90.5, Math.PI, "bench"));

    static final long TICK_MS = 200;
    /** 외형은 무거우니 이 간격마다 한 번 같이 보낸다 (새로 들어온 화면이 이때 그린다). */
    static final int LOOK_EVERY_TICKS = 10;
    static final long LOOK_REFRESH_MS = 60_000;

    /** 한 명의 지금 상태 (이 객체의 잠금 안에서만 바꾼다). */
    static final class Npc {
        final Def def;
        double x, z, yaw;
        String anim;
        Object look;
        Npc(Def def) { this.def = def; x = def.homeX(); z = def.homeZ(); yaw = def.homeYaw(); anim = def.homeAnim(); }
    }

    private final boolean enabled;
    private final Island island;
    private final JdbcClient db;
    private final JsonMapper json = JsonMapper.builder().build();
    final Map<String, Npc> npcs = new LinkedHashMap<>();
    private ScheduledExecutorService clock;
    private long ticks;
    private long lookLoadedAt = Long.MIN_VALUE / 2;

    public DemoTrio(@Value("${app.demo.trio.enabled:${DEMO_TRIO_ENABLED:true}}") boolean enabled, Island island, JdbcClient db) {
        this.enabled = enabled;
        this.island = island;
        this.db = db;
        for (Def d : DEFS) npcs.put(d.code(), new Npc(d));
    }

    public boolean enabled() { return enabled; }

    @PostConstruct void start() {
        if (!enabled) return;
        clock = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "demo-trio"); t.setDaemon(true); return t; });
        clock.scheduleAtFixedRate(() -> {
            try { tick(System.currentTimeMillis()); } catch (RuntimeException e) { log.warn("시연 NPC 틱 실패: {}", e.toString()); }
        }, TICK_MS, TICK_MS, TimeUnit.MILLISECONDS);
    }
    @PreDestroy void stop() { if (clock != null) clock.shutdownNow(); }

    /** 한 틱: 외형을 (가끔) 다시 읽고, 자리 · 동작을 섬 모두에게 알린다. */
    synchronized void tick(long now) {
        if (now - lookLoadedAt >= LOOK_REFRESH_MS) { lookLoadedAt = now; loadLooks(); }
        boolean withLook = ticks++ % LOOK_EVERY_TICKS == 0;
        island.announce(Map.of("t", "demo-npc", "list", wire(now, withLook)));
    }

    synchronized List<Map<String, Object>> wire(long now, boolean withLook) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Npc n : npcs.values()) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("id", n.def.id()); e.put("name", n.def.name());
            e.put("x", round(n.x)); e.put("z", round(n.z)); e.put("yaw", round(n.yaw));
            e.put("a", n.anim); e.put("pl", "world"); e.put("ts", now);
            if (withLook && n.look != null) e.put("look", n.look);
            out.add(e);
        }
        return out;
    }

    /** 정한 닉네임 플레이어의 외형. 못 찾거나 읽지 못하면 빈 외형(화면 기본 모습) — 오류로 멈추지 않는다. */
    void loadLooks() {
        for (Npc n : npcs.values()) {
            try {
                String raw = db.sql("SELECT look_json FROM players WHERE nickname=? LIMIT 1").param(n.def.lookNickname())
                        .query(String.class).optional().orElse(null);
                n.look = raw == null || raw.isBlank() ? Map.of() : json.readValue(raw, Map.class);
                if (raw == null) log.info("시연 NPC {}: 외형 플레이어 '{}' 를 찾지 못해 기본 외형", n.def.name(), n.def.lookNickname());
            } catch (RuntimeException e) {
                n.look = Map.of();
                log.warn("시연 NPC {} 외형 읽기 실패: {}", n.def.name(), e.toString());
            }
        }
    }

    static double round(double v) { return Math.round(v * 100) / 100.0; }
}
