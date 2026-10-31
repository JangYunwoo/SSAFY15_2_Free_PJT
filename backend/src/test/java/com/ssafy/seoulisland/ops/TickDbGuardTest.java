package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import com.zaxxer.hikari.HikariDataSource;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.util.concurrent.atomic.AtomicReference;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

/** tick 스레드 DB 호출 금지 검사 (1번 작업 필수 자동 테스트) */
class TickDbGuardTest {

    final SimpleMeterRegistry registry = new SimpleMeterRegistry();

    TickDbGuard guard(String mode) {
        StaticListableBeanFactory f = new StaticListableBeanFactory();
        f.addBean("meters", registry);
        ObjectProvider<io.micrometer.core.instrument.MeterRegistry> p = f.getBeanProvider(io.micrometer.core.instrument.MeterRegistry.class);
        return new TickDbGuard(mode, p);
    }

    static HikariDataSource unstarted() {
        HikariDataSource ds = new HikariDataSource();
        ds.setJdbcUrl("jdbc:postgresql://127.0.0.1:1/none");
        ds.setConnectionTimeout(250);
        ds.setInitializationFailTimeout(-1);
        ds.setMaximumPoolSize(3);
        ds.setPoolName("guard-test");
        return ds;
    }

    /** name 스레드에서 getConnection 을 불러 던져진 예외 */
    static Throwable borrowOn(String name, DataSource ds) throws InterruptedException {
        AtomicReference<Throwable> err = new AtomicReference<>();
        Thread t = new Thread(() -> {
            try (var c = ds.getConnection()) {
                // 닿지 않는 주소라 여기 오지 않음
            } catch (Throwable e) {
                err.set(e);
            }
        }, name);
        t.start();
        t.join(10_000);
        return err.get();
    }

    @Test
    @DisplayName("fail: tick 스레드는 DB 연결을 못 빌리고, 다른 스레드는 그대로 (같은 설정 · 같은 타입)")
    void fail_모드() throws Exception {
        TickDbGuard g = guard("fail");
        Object wrapped = g.postProcessAfterInitialization(unstarted(), "dataSource");
        assertThat(wrapped).isInstanceOf(TickDbGuard.Guarded.class).isInstanceOf(HikariDataSource.class);
        HikariDataSource ds = (HikariDataSource) wrapped;
        assertThat(ds.getMaximumPoolSize()).isEqualTo(3);
        assertThat(ds.getPoolName()).isEqualTo("guard-test");
        try (ds) {
            Throwable onTick = borrowOn(TickDbGuard.TICK_THREAD_PREFIX + "1", ds);
            assertThat(onTick).isInstanceOf(IllegalStateException.class).hasMessageContaining("tick 스레드");

            Throwable elsewhere = borrowOn("room-results", ds);
            assertThat(elsewhere).isNotNull().isNotInstanceOf(IllegalStateException.class); // 진짜 연결 시도 (주소가 없어 SQLException)
            assertThat(g.violations()).isEqualTo(1);
            assertThat(registry.counter("realtime.tick.db_access").count()).isEqualTo(1.0);
        }
    }

    @Test
    @DisplayName("warn: 판을 깨지 않고 세기만, off: 감싸지 않음")
    void warn_off() throws Exception {
        TickDbGuard g = guard("warn");
        try (HikariDataSource ds = (HikariDataSource) g.postProcessAfterInitialization(unstarted(), "dataSource")) {
            Throwable onTick = borrowOn(TickDbGuard.TICK_THREAD_PREFIX + "2", ds);
            assertThat(onTick).isNotInstanceOf(IllegalStateException.class);
            assertThat(g.violations()).isEqualTo(1);
        }
        HikariDataSource raw = unstarted();
        assertThat(guard("off").postProcessAfterInitialization(raw, "dataSource")).isSameAs(raw);
        raw.close();
        HikariDataSource spied = org.mockito.Mockito.spy(unstarted());
        assertThat(g.postProcessAfterInitialization(spied, "dataSource")).isSameAs(spied); // @MockitoSpyBean 보존
        spied.close();
        Object other = new Object();
        assertThat(g.postProcessAfterInitialization(other, "x")).isSameAs(other);
    }

    @Test
    @DisplayName("실제 game tick 스케줄러 스레드 이름이 감시 접두어와 같다")
    void 스케줄러_이름() throws Exception {
        var s = new TickSchedulers().gameTickScheduler(1, java.time.Duration.ZERO);
        s.initialize();
        try {
            AtomicReference<Boolean> seen = new AtomicReference<>();
            s.submit(() -> seen.set(TickDbGuard.onTickThread())).get();
            assertThat(seen.get()).isTrue();
        } finally {
            s.shutdown();
        }
        assertThat(TickDbGuard.onTickThread()).isFalse();
    }
}
