package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.Test;

/** tick 에서 넘긴 DB 쓰기는 한 줄 스레드에서 순서대로, tick 밖에서는 예전처럼 바로 */
class OffTickWriterTest {

    @Test
    void tick_스레드의_쓰기는_writes_스레드에서_넣은_순서대로_돈다() throws Exception {
        List<String> seen = new CopyOnWriteArrayList<>();
        try (OffTickWriter w = OffTickWriter.single("t")) {
            Thread tick = new Thread(() -> {
                for (int i = 0; i < 5; i++) {
                    int n = i;
                    w.run(() -> seen.add(n + "@" + Thread.currentThread().getName()));
                }
                w.run(() -> { throw new IllegalStateException("db down"); }); // 다음 쓰기를 막지 않는다
                w.run(() -> seen.add("after@" + Thread.currentThread().getName()));
            }, TickDbGuard.TICK_THREAD_PREFIX + "3");
            tick.start();
            tick.join(5_000);
            assertThat(w.flush(Duration.ofSeconds(5))).isTrue();
        }
        assertThat(seen).containsExactly("0@t-writes", "1@t-writes", "2@t-writes", "3@t-writes", "4@t-writes", "after@t-writes");
    }

    @Test
    void tick_밖에서는_바로_실행하고_예외도_그대로_올라온다() {
        try (OffTickWriter w = OffTickWriter.single("t")) {
            String[] ran = new String[1];
            w.run(() -> ran[0] = Thread.currentThread().getName());
            assertThat(ran[0]).isEqualTo(Thread.currentThread().getName());
            assertThatThrownBy(() -> w.run(() -> { throw new IllegalStateException("db down"); }))
                    .isInstanceOf(IllegalStateException.class);
        }
    }
}
