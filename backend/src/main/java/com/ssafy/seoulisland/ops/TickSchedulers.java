package com.ssafy.seoulisland.ops;

import java.time.Duration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.task.ThreadPoolTaskSchedulerBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/**
 * 게임 tick 전용 스케줄러 (서버 다듬기 S5, 설계 B-5).
 *
 * <p>예전엔 게임 tick(섬 · 카트 · 축구 · 서바이벌 · 오리배 · 레이싱 · 협동 · 포커 · 룰렛)과 정리 · 회수 · 메일 같은 일반 작업
 * 20여 개가 {@code spring.task.scheduling.pool.size} 스레드 하나의 풀을 나눠 썼다. DB · 스토리지를 부르는 느린 작업이 몇 개 겹치면
 * tick 이 줄을 서서 위치가 멈출 수 있었다. 이제 게임 tick 은 {@code @Scheduled(scheduler = GAME_TICKS)} 로 이 풀만 쓰고,
 * 일반 작업은 Boot 기본 풀(이름 {@code taskScheduler}, 설정 {@code spring.task.scheduling.*})을 그대로 쓴다.
 *
 * <p>TaskScheduler 빈을 직접 하나 만들면 Boot 가 기본 풀을 만들지 않으므로 둘 다 여기서 만든다
 * ({@code @Scheduled} 의 기본 스케줄러는 이름 {@code taskScheduler} 로 찾는다).
 */
@Configuration
public class TickSchedulers {

    /** 게임 tick 이 쓰는 스케줄러 빈 이름 */
    public static final String GAME_TICKS = "gameTickScheduler";

    /** 일반 작업 (Boot 기본과 같은 설정: spring.task.scheduling.pool.size · thread-name-prefix · shutdown) */
    @Bean(name = "taskScheduler")
    public ThreadPoolTaskScheduler taskScheduler(ThreadPoolTaskSchedulerBuilder builder) {
        return builder.build();
    }

    /** 게임 tick 수만큼 (한 게임이 밀려도 다른 게임 tick 은 제 스레드에서) */
    @Bean(name = GAME_TICKS)
    public ThreadPoolTaskScheduler gameTickScheduler(@Value("${app.realtime.tick-threads:10}") int threads,
            @Value("${spring.task.scheduling.shutdown.await-termination-period:30s}") Duration await) {
        ThreadPoolTaskScheduler s = new ThreadPoolTaskScheduler();
        s.setPoolSize(Math.max(1, threads));
        s.setThreadNamePrefix("game-tick-");
        s.setWaitForTasksToCompleteOnShutdown(true);
        s.setAwaitTerminationMillis(await.toMillis());
        return s;
    }

    /** tick 에서 생긴 DB 쓰기(정산 · 보상 · 칩 원장)를 넘기는 한 줄 스레드 (스레드 이름 game-db-writes) */
    @Bean(destroyMethod = "close")
    public OffTickWriter gameDbWrites() {
        return OffTickWriter.single("game-db");
    }
}
