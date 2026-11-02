package com.ssafy.seoulisland.ops;

import com.zaxxer.hikari.HikariDataSource;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.stereotype.Component;

/**
 * 게임 tick 스레드의 DB 접근 금지 (1번 작업 4단계 "TickGuard").
 *
 * <p>tick 은 {@link TickSchedulers#GAME_TICKS} 풀({@code game-tick-*} 스레드)에서 50~100ms 마다 돈다. 그 안에서 DB 연결을 빌리면
 * 풀이 바쁠 때 최대 30초(connection-timeout)를 기다려 그 게임의 모든 방이 멈춘다. 결과 저장 · 보상은 비동기(별도 실행기)로 해야 한다.
 *
 * <p>Hikari 풀을 같은 설정의 {@link Guarded} 로 바꿔 {@code getConnection()} 이 tick 스레드에서 불리면 모드에 따라:
 * <ul>
 *   <li>{@code fail} — 예외 (테스트 기본: tick 코드가 DB 를 부르면 바로 드러난다)</li>
 *   <li>{@code warn} — 경고 로그(스택 포함, 1분에 한 번) + 지표 {@code realtime.tick.db_access} (운영 기본: 판을 깨지 않음)</li>
 *   <li>{@code off} — 감싸지 않음</li>
 * </ul>
 * 설정: {@code app.realtime.tick-db-guard} (환경 변수 {@code APP_REALTIME_TICK_DB_GUARD}).
 * 타입이 그대로 {@link HikariDataSource} 라 Flyway · 지표 · health 는 바뀌지 않는다.
 */
@Component
public class TickDbGuard implements BeanPostProcessor {

    private static final Logger log = LoggerFactory.getLogger(TickDbGuard.class);
    /** {@link TickSchedulers#gameTickScheduler} 의 스레드 이름 접두어 */
    public static final String TICK_THREAD_PREFIX = "game-tick-";
    private static final long WARN_EVERY_MS = 60_000;

    public enum Mode { OFF, WARN, FAIL }

    private final Mode mode;
    private final ObjectProvider<MeterRegistry> meters;
    private final AtomicLong violations = new AtomicLong();
    private final AtomicLong lastWarn = new AtomicLong();
    private volatile Counter counter;

    public TickDbGuard(@Value("${app.realtime.tick-db-guard:warn}") String mode, ObjectProvider<MeterRegistry> meters) {
        this.mode = Mode.valueOf(mode.trim().toUpperCase(Locale.ROOT));
        this.meters = meters;
    }

    public static boolean onTickThread() {
        return Thread.currentThread().getName().startsWith(TICK_THREAD_PREFIX);
    }

    public Mode mode() {
        return mode;
    }

    /** 지금까지 tick 스레드에서 DB 를 빌리려 한 횟수 */
    public long violations() {
        return violations.get();
    }

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) {
        // 테스트의 @MockitoSpyBean DataSource 는 그대로 둔다 (바꾸면 스파이가 사라짐)
        if (mode == Mode.OFF || !(bean instanceof HikariDataSource ds) || bean instanceof Guarded || ds.isRunning()
                || isMockitoMock(bean)) {
            return bean;
        }
        Guarded guarded = new Guarded(this);
        ds.copyStateTo(guarded); // 풀은 첫 getConnection 때 시작하므로 원본은 아직 연결이 없다
        log.info("event=tick_db_guard mode={} dataSource={}", mode, beanName);
        return guarded;
    }

    /** Mockito 가 클래스 경로에 있을 때만 (테스트) 스파이 · 목인지 본다 */
    static boolean isMockitoMock(Object bean) {
        try {
            Class<?> mockito = Class.forName("org.mockito.Mockito", false, TickDbGuard.class.getClassLoader());
            Object details = mockito.getMethod("mockingDetails", Object.class).invoke(null, bean);
            return (Boolean) details.getClass().getMethod("isMock").invoke(details);
        } catch (ReflectiveOperationException | LinkageError e) {
            return false;
        }
    }

    void check() {
        if (mode == Mode.OFF || !onTickThread()) return;
        violations.incrementAndGet();
        counter().increment();
        IllegalStateException e = new IllegalStateException(
                "게임 tick 스레드(" + Thread.currentThread().getName() + ")에서 DB 연결을 빌리려 했어요 — 결과 저장 · 보상은 비동기로");
        if (mode == Mode.FAIL) throw e;
        long now = System.currentTimeMillis();
        long last = lastWarn.get();
        if (now - last >= WARN_EVERY_MS && lastWarn.compareAndSet(last, now)) {
            log.warn("event=tick_db_access thread={}", Thread.currentThread().getName(), e);
        }
    }

    private Counter counter() {
        Counter c = counter;
        if (c == null) {
            MeterRegistry r = meters.getIfAvailable();
            if (r == null) r = new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
            c = Counter.builder("realtime.tick.db_access").description("게임 tick 스레드에서 DB 연결을 빌린 횟수 (0 이어야 함)").register(r);
            counter = c;
        }
        return c;
    }

    /** tick 스레드 확인을 끼운 Hikari 풀 */
    public static final class Guarded extends HikariDataSource {
        private final TickDbGuard guard;

        Guarded(TickDbGuard guard) {
            this.guard = guard;
        }

        @Override
        public Connection getConnection() throws SQLException {
            guard.check();
            return super.getConnection();
        }

        @Override
        public Connection getConnection(String username, String password) throws SQLException {
            guard.check();
            return super.getConnection(username, password);
        }
    }
}
