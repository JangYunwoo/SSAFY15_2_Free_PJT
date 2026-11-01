package com.ssafy.seoulisland.island;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.ssafy.seoulisland.game.room.RoomDrain;
import com.ssafy.seoulisland.ops.role.AppRole;
import com.ssafy.seoulisland.ops.role.AppRoles;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;

/**
 * 섬 소유권 (14번 T5): blue/green main 이 겹쳐도 섬(hello 를 받는 프로세스)은 하나만.
 *
 * <p>PostgreSQL 세션 advisory lock {@code island:world} ({@link com.ssafy.seoulisland.ops.role.MainJobGate} 와 같은 키 방식)을
 * <b>전용 커넥션 하나</b>로 쥔다. 1초마다(섬 tick 이 아닌 이 클래스의 스레드) 못 잡았으면 다시 시도하고, 잡고 있으면 커넥션이
 * 살아 있는지 본다. 커넥션이 끊기면 DB 가 잠금을 풀므로 {@code owner=false} + {@link #onLost} → 섬이 모두에게 {@code reconnect}.
 * 섬은 {@link #owner()}(메모리 값)만 읽는다 — 섬 잠금 · tick 안에서 DB 를 부르지 않는다.
 *
 * <p>{@code app.island.owner-lock=false}(기본): 잠금을 쓰지 않고 늘 owner (통합 모드 · 로컬 · 테스트 · 지금 운영과 같음).
 * 운영 EC2 main 에서 켜는 일은 사람 · 승인 (14번 문서 "사람 · 승인 필요").
 */
@Component
public class IslandOwnership {

    private static final Logger log = LoggerFactory.getLogger(IslandOwnership.class);

    /** 잠금 이름. 키 = {@code hashtextextended('island:world', 0)} — 운영 조회: {@code SELECT * FROM pg_locks WHERE locktype='advisory'} */
    public static final String LOCK = "island:world";
    public static final String METRIC = "island.owner";

    private final boolean enabled;
    private final DataSource dataSource;
    private final String color;
    private volatile boolean owner;
    /** drain 으로 스스로 놓았으면 다시 잡지 않는다 (새 색이 잡도록) */
    private volatile boolean released;
    private Connection held;
    private int heldPid;
    private volatile Runnable lost = () -> {
    };
    private ScheduledExecutorService timer;

    @Autowired
    public IslandOwnership(@Value("${app.island.owner-lock:false}") boolean enabled, ObjectProvider<DataSource> dataSource,
            @Value("${app.instance-color:}") String color) {
        this(enabled, enabled ? dataSource.getIfAvailable() : null, color);
    }

    public IslandOwnership(boolean enabled, DataSource dataSource, String color) {
        this.enabled = enabled && dataSource != null;
        this.dataSource = dataSource;
        this.color = color == null || color.isBlank() ? "default" : color.strip();
        this.owner = !this.enabled;
        if (enabled && dataSource == null) {
            log.warn("app.island.owner-lock=true 인데 DataSource 가 없어 잠금 없이 늘 owner 로 둬요");
        }
    }

    /** 켜졌을 때만 1초마다 잠금 시도 · 확인. main 이 아닌 노드는 섬을 받지 않으므로 시도하지 않는다 */
    @PostConstruct
    void start() {
        if (!enabled || timer != null) {
            return;
        }
        timer = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "island-owner");
            t.setDaemon(true);
            return t;
        });
        timer.scheduleWithFixedDelay(this::checkSafely, 0, 1, TimeUnit.SECONDS);
        log.info("섬 소유권 잠금 켬: {} 이 1초마다 {} 을 시도해요", color, LOCK);
    }

    @Autowired(required = false)
    void roles(AppRoles roles) {
        if (enabled && roles != null && !roles.has(AppRole.MAIN)) {
            released = true; // main 이 아니면 섬 소유를 다투지 않음
        }
    }

    @Autowired(required = false)
    void meters(ObjectProvider<MeterRegistry> registry) {
        MeterRegistry r = registry == null ? null : registry.getIfAvailable();
        if (r != null) {
            Gauge.builder(METRIC, this, o -> o.owner() ? 1 : 0).tag("color", color)
                    .description("이 프로세스가 섬을 받는가 (0/1). 모든 main 노드 합 = 1").register(r);
        }
    }

    @Autowired(required = false)
    void drain(RoomDrain drain) {
        drain.fact("islandOwner", this::owner);
        drain.fact("islandOwnerLock", () -> enabled);
    }

    /** 섬이 잠금을 잃었을 때 부를 것 (모두에게 reconnect) */
    public void onLost(Runnable lost) {
        this.lost = lost == null ? () -> {
        } : lost;
    }

    /** 잠금을 쓰는가 (꺼져 있으면 drain 때 섬이 아무것도 안 함 — 지금 동작) */
    public boolean enabled() {
        return enabled;
    }

    /** 이 프로세스가 섬 주인 (hello 를 받음). 메모리 값만 — DB 를 부르지 않는다 */
    public boolean owner() {
        return owner;
    }

    public boolean released() {
        return released;
    }

    String color() {
        return color;
    }

    private void checkSafely() {
        try {
            check();
        } catch (RuntimeException e) {
            log.warn("섬 소유권 확인 실패", e);
        }
    }

    /** 한 번: 못 잡았으면 시도, 잡았으면 커넥션이 살아 있는지 확인 (스케줄러 스레드 · 테스트에서 부름) */
    synchronized void check() {
        if (!enabled || released) {
            return;
        }
        if (held != null) {
            if (alive(held)) {
                return;
            }
            log.warn("event=island_owner_lost color={} pid={} (DB 커넥션이 끊겨 잠금이 풀렸어요)", color, heldPid);
            closeQuietly(held);
            held = null;
            owner = false;
            lost.run();
            return;
        }
        Connection c;
        try {
            c = dataSource.getConnection();
        } catch (SQLException e) {
            log.debug("event=island_owner_no_connection error={}", e.getMessage());
            return;
        }
        try {
            if (sqlBool(c, "SELECT pg_try_advisory_lock(hashtextextended(?, 0))")) {
                held = c;
                heldPid = pid(c);
                owner = true;
                log.info("event=island_owner_acquired color={} pid={}", color, heldPid);
                return;
            }
        } catch (SQLException e) {
            log.debug("event=island_owner_try_failed error={}", e.getMessage());
        }
        closeQuietly(c); // 못 잡음: 풀로 돌려줌 (잠금 없음)
    }

    /**
     * drain 의 앞 단계: hello 를 더 받지 않고 다시 잡지도 않는다 (잠금은 아직 쥔 채 — {@link #release()} 가 놓음).
     * 섬이 모두에게 reconnect 를 보낸 뒤 놓아야 새 색이 받는 순간 옛 섬에 아무도 새로 안 들어온다.
     */
    public void stepDown() {
        released = true;
        owner = false;
    }

    /** 잠금을 놓는다 (drain 끝 단계 · 종료). 이후 다시 잡지 않는다. 풀 커넥션이라 닫기 전에 꼭 unlock */
    public synchronized void release() {
        released = true;
        owner = false;
        Connection c = held;
        held = null;
        if (c == null) {
            return;
        }
        try {
            sqlBool(c, "SELECT pg_advisory_unlock(hashtextextended(?, 0))");
            log.info("event=island_owner_released color={} pid={}", color, heldPid);
        } catch (SQLException e) {
            log.warn("event=island_owner_unlock_failed error={}", e.getMessage());
        }
        closeQuietly(c);
    }

    /** 테스트: 잡고 있는 커넥션의 backend pid (pg_terminate_backend 로 "프로세스가 죽음" 흉내). 없으면 0 */
    synchronized int heldPid() {
        return held == null ? 0 : heldPid;
    }

    @PreDestroy
    void stop() {
        if (timer != null) {
            timer.shutdownNow();
        }
        release();
    }

    private static boolean alive(Connection c) {
        try (PreparedStatement ps = c.prepareStatement("SELECT 1")) {
            ps.setQueryTimeout(2);
            ps.execute();
            return true;
        } catch (SQLException e) {
            return false;
        }
    }

    private static int pid(Connection c) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("SELECT pg_backend_pid()"); ResultSet rs = ps.executeQuery()) {
            return rs.next() ? rs.getInt(1) : 0;
        }
    }

    private static boolean sqlBool(Connection c, String sql) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, LOCK);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() && rs.getBoolean(1);
            }
        }
    }

    private static void closeQuietly(Connection c) {
        try {
            c.close();
        } catch (SQLException e) {
            // 이미 끊김
        }
    }
}
