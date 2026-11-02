package com.ssafy.seoulisland.ops.role;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.ssafy.seoulisland.support.PostgresInitializer;
import com.ssafy.seoulisland.support.S3MockInitializer;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.ContextConfiguration;

/** blue/green 이 겹칠 때 예약 작업이 한 번만 돈다 — advisory lock (1번 작업 필수 자동 테스트) */
@SpringBootTest
@ActiveProfiles("test")
@ContextConfiguration(initializers = {PostgresInitializer.class, S3MockInitializer.class})
class MainJobGateLockTest {

    @Autowired
    DataSource dataSource;

    @Test
    @DisplayName("다른 노드가 잠금을 쥐고 있으면 건너뛰고, 풀리면 돈다")
    void 중복실행_차단() throws Exception {
        MainJobGate gate = new MainJobGate(AppRoles.parse("main"), dataSource);
        AtomicInteger ran = new AtomicInteger();
        try (Connection other = dataSource.getConnection()) {
            sql(other, "SELECT pg_advisory_lock(hashtextextended(?, 0))", "season");
            assertThat(gate.runExclusive("season", ran::incrementAndGet)).isFalse();
            assertThat(ran).hasValue(0);
            // 다른 이름의 작업은 막히지 않는다
            assertThat(gate.runExclusive("lottery", ran::incrementAndGet)).isTrue();
            sql(other, "SELECT pg_advisory_unlock(hashtextextended(?, 0))", "season");
        }
        assertThat(gate.runExclusive("season", ran::incrementAndGet)).isTrue();
        assertThat(ran).hasValue(2);
    }

    @Test
    @DisplayName("작업이 실패해도 잠금이 풀린다 (다음 차례에 다시 돎)")
    void 실패해도_해제() {
        MainJobGate gate = new MainJobGate(AppRoles.ALL, dataSource);
        assertThatThrownBy(() -> gate.runExclusive("boom", () -> {
            throw new IllegalStateException("x");
        })).isInstanceOf(IllegalStateException.class);
        AtomicInteger ran = new AtomicInteger();
        assertThat(gate.runExclusive("boom", ran::incrementAndGet)).isTrue();
        assertThat(ran).hasValue(1);
    }

    @Test
    @DisplayName("main 이 아닌 노드는 안 돌리고, 관문 없는 객체(new 로 만든 테스트)는 예전처럼 돈다")
    void 역할() {
        AtomicInteger ran = new AtomicInteger();
        assertThat(new MainJobGate(AppRoles.parse("arena,racing"), dataSource).runExclusive("x", ran::incrementAndGet)).isFalse();
        MainJobGate.run(null, "x", ran::incrementAndGet);
        MainJobGate.runLocal(null, ran::incrementAndGet);
        MainJobGate.runLocal(new MainJobGate(AppRoles.parse("arena"), dataSource), ran::incrementAndGet);
        assertThat(ran).hasValue(2);
    }

    private static void sql(Connection c, String sql, String name) throws Exception {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, MainJobGate.lockKey(name));
            ps.execute();
        }
    }
}
