package com.ssafy.seoulisland.island;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 신고 증거용 채팅 링버퍼 (S4): 사람마다 50줄 · 10분 · 장소별 주변 대화 · 동시 쓰기 */
class IslandChatLogTest {

    private static IslandChatLog.Line line(UUID p, String pub, String place, String text, long at) {
        return new IslandChatLog.Line(p, pub, "이름", place, text, at);
    }

    @Test
    @DisplayName("사람마다 최근 50줄만 남는다")
    void 오십줄() {
        IslandChatLog log = new IslandChatLog();
        UUID a = UUID.randomUUID();
        long now = System.currentTimeMillis();
        for (int i = 0; i < 70; i++) {
            log.record(line(a, "ma", "world", "말" + i, now - 70 + i));
        }
        List<IslandChatLog.Line> lines = log.of(a, now);
        assertThat(lines).hasSize(IslandChatLog.PER_PLAYER);
        assertThat(lines.get(0).text()).isEqualTo("말20");
        assertThat(lines.get(49).text()).isEqualTo("말69");
    }

    @Test
    @DisplayName("10분 지난 줄은 안 보이고 정리하면 사람도 빠진다")
    void 십분() {
        IslandChatLog log = new IslandChatLog();
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        long now = System.currentTimeMillis();
        log.record(line(a, "ma", "world", "옛말", now - 11 * 60_000));
        log.record(line(b, "mb", "world", "새말", now));
        assertThat(log.of(a, now)).isEmpty();
        log.prune(now);
        assertThat(log.players()).isEqualTo(1);
        assertThat(log.of(b, now)).extracting(IslandChatLog.Line::text).containsExactly("새말");
    }

    @Test
    @DisplayName("주변 대화: 같은 장소 · 시간 순 · 최근 N줄, 공개 번호로 사람 찾기")
    void 주변() {
        IslandChatLog log = new IslandChatLog();
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        long now = System.currentTimeMillis();
        log.record(line(a, "ma", "world", "1", now - 3000));
        log.record(line(b, "mb", "world", "2", now - 2000));
        log.record(line(b, "mb", "shop:cafe", "가게", now - 1500));
        log.record(line(a, "ma", "world", "3", now - 1000));
        log.record(line(b, "mb", "world", "아주 옛날", now - 5 * 60_000));
        assertThat(log.around("world", now - 120_000, 10)).extracting(IslandChatLog.Line::text).containsExactly("1", "2", "3");
        assertThat(log.around("world", now - 120_000, 2)).extracting(IslandChatLog.Line::text).containsExactly("2", "3");
        assertThat(log.around(null, 0, 10)).isEmpty();
        assertThat(log.playerIdByPublicId("mb")).isEqualTo(b);
        assertThat(log.playerIdByPublicId("gx")).isNull();
    }

    @Test
    @DisplayName("여러 스레드가 동시에 써도 줄을 잃거나 50줄을 넘지 않는다")
    void 동시() throws Exception {
        IslandChatLog log = new IslandChatLog();
        UUID a = UUID.randomUUID();
        long now = System.currentTimeMillis();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<?>> jobs = new ArrayList<>();
        for (int t = 0; t < 8; t++) {
            jobs.add(pool.submit(() -> {
                for (int i = 0; i < 500; i++) {
                    log.record(line(a, "ma", "world", "x", now));
                    if (i % 50 == 0) {
                        log.prune(now);
                        log.around("world", now - 1000, 40);
                    }
                }
            }));
        }
        for (Future<?> f : jobs) {
            f.get(10, TimeUnit.SECONDS);
        }
        pool.shutdown();
        assertThat(log.of(a, now)).hasSize(IslandChatLog.PER_PLAYER);
    }
}
