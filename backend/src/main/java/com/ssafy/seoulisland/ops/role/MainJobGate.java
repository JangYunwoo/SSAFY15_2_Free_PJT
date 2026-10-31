package com.ssafy.seoulisland.ops.role;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 예약 작업 관문 (1번 작업 3단계).
 *
 * <ol>
 *   <li>{@code main} 역할이 아닌 노드(arena · racing)에서는 예약 작업을 돌리지 않는다.</li>
 *   <li>main 이 둘 겹치는 blue/green 전환 중에도 한 번만 돌도록 PostgreSQL advisory lock(세션 잠금,
 *       {@code pg_try_advisory_lock}) 을 잡은 쪽만 돌린다. 못 잡으면 기다리지 않고 이번 차례를 건너뛴다.</li>
 * </ol>
 *
 * <p>잠금은 작업 이름의 해시로 나눈다. 작업 자신의 트랜잭션과는 다른 연결이라 작업이 실패 · 롤백돼도 잠금은 finally 에서 풀린다.
 * 연결이 끊기면 PostgreSQL 이 잠금을 스스로 푼다 (프로세스가 죽어도 다음 차례에 다른 노드가 잡는다).
 */
public class MainJobGate {

    private static final Logger log = LoggerFactory.getLogger(MainJobGate.class);

    private final AppRoles roles;
    private final DataSource dataSource;

    public MainJobGate(AppRoles roles, DataSource dataSource) {
        this.roles = roles;
        this.dataSource = dataSource;
    }

    /** main 이 아니면 false (아무것도 안 함) */
    public boolean enabled() {
        return roles.has(AppRole.MAIN);
    }

    /**
     * main 노드에서 잠금을 잡았을 때만 {@code job} 을 돌린다.
     *
     * @return 실제로 돌렸으면 true
     */
    public boolean runExclusive(String name, Runnable job) {
        if (!enabled()) return false;
        Connection c;
        try {
            c = dataSource.getConnection();
        } catch (SQLException e) {
            log.warn("event=job_lock_unavailable job={} error={}", name, e.getMessage());
            return false;
        }
        try (c) {
            if (!tryLock(c, name)) {
                log.debug("event=job_skipped_locked job={}", name);
                return false;
            }
            try {
                job.run();
                return true;
            } finally {
                unlock(c, name);
            }
        } catch (SQLException e) {
            log.warn("event=job_lock_failed job={} error={}", name, e.getMessage());
            return false;
        }
    }

    /**
     * 예약 작업에서 부르는 정적 진입점. {@code gate} 가 없으면(단위 테스트에서 new 로 만든 객체) 예전처럼 바로 돌린다.
     */
    public static void run(MainJobGate gate, String name, Runnable job) {
        if (gate == null) job.run();
        else gate.runExclusive(name, job);
    }

    /**
     * 메모리 상태만 정리하는 main 작업 (NPC 대화 창 · 섬 채팅 기록 등). 노드마다 제 메모리라 잠금 없이 main 에서만 돌린다.
     */
    public static void runLocal(MainJobGate gate, Runnable job) {
        if (gate == null || gate.enabled()) job.run();
    }

    /** 원격 잠금 키 (테스트 · 운영 조회용): {@code SELECT * FROM pg_locks WHERE locktype='advisory'} */
    public static String lockKey(String name) {
        return "job:" + name;
    }

    private static boolean tryLock(Connection c, String name) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("SELECT pg_try_advisory_lock(hashtextextended(?, 0))")) {
            ps.setString(1, lockKey(name));
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() && rs.getBoolean(1);
            }
        }
    }

    private static void unlock(Connection c, String name) {
        try (PreparedStatement ps = c.prepareStatement("SELECT pg_advisory_unlock(hashtextextended(?, 0))")) {
            ps.setString(1, lockKey(name));
            ps.execute();
        } catch (SQLException e) {
            log.warn("event=job_unlock_failed job={} error={}", name, e.getMessage());
        }
    }
}
