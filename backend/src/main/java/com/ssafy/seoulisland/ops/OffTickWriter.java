package com.ssafy.seoulisland.ops;

import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 게임 tick 에서 생긴 DB 쓰기(정산 · 보상 · 칩 원장)를 tick 밖 한 줄 스레드로 넘긴다 (1번 작업 추가할 일 3).
 *
 * <p>tick 스레드({@code game-tick-*})에서 DB 연결을 빌리면 풀이 바쁠 때 그 게임 tick 이 통째로 멈춘다
 * ({@link TickDbGuard}). 결과 저장과 같은 방식으로, 쓰기는 이 실행기에 넣고 tick 은 바로 돌아간다.
 * 스레드가 하나라 tick 이 넣은 쓰기는 순서대로 실행된다. tick 이 아닌 스레드(REST · 정리 작업)에서 부르면 예전처럼 바로 실행한다
 * (응답이 저장 결과를 기다리는 흐름은 그대로).
 *
 * <p>{@link #inline()} 은 바로 실행하는 판 (서비스를 직접 만드는 단위 테스트용).
 */
public class OffTickWriter implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(OffTickWriter.class);

    private final String name;
    private final ExecutorService executor;

    private OffTickWriter(String name, ExecutorService executor) {
        this.name = name;
        this.executor = executor;
    }

    /** 이름이 {@code <name>-writes} 인 데몬 스레드 하나 */
    public static OffTickWriter single(String name) {
        return new OffTickWriter(name, Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, name + "-writes");
            t.setDaemon(true);
            return t;
        }));
    }

    /** 부른 스레드에서 바로 실행 */
    public static OffTickWriter inline() {
        return new OffTickWriter("inline", null);
    }

    /** tick 스레드면 실행기에 넣고(예외는 로그만 — 호출 쪽이 다음 정리 때 다시 시도하는 구조여야 한다), 아니면 바로 실행 */
    public void run(Runnable write) {
        if (executor == null || !TickDbGuard.onTickThread()) {
            write.run(); // 예전과 같음: 예외도 호출한 쪽으로
            return;
        }
        executor.execute(() -> {
            try {
                write.run();
            } catch (RuntimeException e) {
                log.warn("event=off_tick_write_failed writer={} {}", name, e.toString());
            }
        });
    }

    /** 지금까지 넣은 쓰기가 끝날 때까지 기다린다 (drain · 종료용, tick 스레드에서 부르지 말 것) */
    public boolean flush(Duration timeout) {
        if (executor == null) return true;
        try {
            CompletableFuture.runAsync(() -> { }, executor).get(timeout.toMillis(), TimeUnit.MILLISECONDS);
            return true;
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            return false;
        }
    }

    @Override
    public void close() {
        if (executor == null) return;
        flush(Duration.ofSeconds(10));
        executor.shutdown();
    }
}
