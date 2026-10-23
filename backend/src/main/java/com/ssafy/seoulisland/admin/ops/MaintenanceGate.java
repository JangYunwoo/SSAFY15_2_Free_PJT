package com.ssafy.seoulisland.admin.ops;

import com.ssafy.seoulisland.island.IslandEntryGate;
import java.time.Instant;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 지금 점검 중인지 (DB 가 진실, 메모리에 1초마다 읽어 둠). 서버를 재시작해도 점검은 이어진다.
 *
 * <p>요청 필터와 섬 입장은 메모리 값만 본다 (요청마다 DB 를 읽지 않게, 섬 잠금 안에서 DB 를 읽지 않게).
 * 점검 중이면 관리자 목록도 같이 읽어 둔다: 관리자는 점검 중에도 들어와 "점검 끝" 을 누를 수 있어야 한다.
 */
@Component
public class MaintenanceGate implements IslandEntryGate {

    private static final Logger log = LoggerFactory.getLogger(MaintenanceGate.class);

    public record Window(UUID id, Instant startsAt, Instant endsAt, String message) {}

    private record State(Window active, Set<UUID> admins) {}

    private final JdbcClient db;
    private volatile State state = new State(null, Set.of());

    public MaintenanceGate(JdbcClient db) {
        this.db = db;
    }

    @Scheduled(fixedDelay = 1_000)
    public void refresh() {
        try {
            Window w = db.sql("""
                    SELECT id, starts_at, ends_at, message FROM maintenance_windows
                     WHERE ended_at IS NULL AND starts_at <= now()
                    """).query((rs, i) -> new Window(rs.getObject("id", UUID.class), rs.getTimestamp("starts_at").toInstant(),
                            rs.getTimestamp("ends_at").toInstant(), rs.getString("message"))).optional().orElse(null);
            Set<UUID> admins = w == null ? Set.of() : db.sql("""
                    SELECT p.id FROM players p JOIN accounts a ON a.id = p.account_id
                     WHERE a.role = 'ADMIN' AND a.status = 'ACTIVE'
                    """).query(UUID.class).list().stream().collect(Collectors.toUnmodifiableSet());
            state = new State(w, admins);
        } catch (RuntimeException e) {
            // 읽기 실패 시 직전 상태를 유지한다 (DB 가 잠깐 흔들려도 점검이 풀리거나 걸리지 않게)
            log.warn("event=maintenance_refresh_failed error={}", e.getClass().getSimpleName());
        }
    }

    public Optional<Window> active() {
        return Optional.ofNullable(state.active());
    }

    /** 점검 중이고 관리자가 아니면 막는다 */
    public boolean blocks(UUID playerId) {
        State s = state;
        return s.active() != null && (playerId == null || !s.admins().contains(playerId));
    }

    public Set<UUID> admins() {
        return state.admins();
    }

    @Override
    public String refusal(UUID playerId) {
        State s = state;
        return blocks(playerId) ? s.active().message() : null;
    }
}
