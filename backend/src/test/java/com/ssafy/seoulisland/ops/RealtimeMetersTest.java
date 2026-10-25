package com.ssafy.seoulisland.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

import static org.mockito.Mockito.mock;

class RealtimeMetersTest {

    final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    final RealtimeMeters meters = new RealtimeMeters(registry);

    @Test
    void 서버가_닫은_이유별로_센다() {
        RealtimeMeters.Channel island = meters.channel("island");
        island.serverClosed("timeout");
        island.serverClosed("timeout");
        island.serverClosed("duplicate");
        island.serverClosed("이상한 이유");

        assertThat(closed("island", "timeout")).isEqualTo(2);
        assertThat(closed("island", "duplicate")).isEqualTo(1);
        assertThat(closed("island", "other")).isEqualTo(1);
    }

    @Test
    void 보낸_양과_한도_초과를_센다() {
        RealtimeMeters.Channel island = meters.channel("island");
        island.sent(100);
        island.sent(30);
        island.sendLimitExceeded();
        island.sendFailed();

        assertThat(registry.get(RealtimeMeters.WS_SENT_BYTES).tag("game", "island").counter().count()).isEqualTo(130);
        assertThat(registry.get(RealtimeMeters.WS_SENT_MESSAGES).tag("game", "island").counter().count()).isEqualTo(2);
        assertThat(registry.get(RealtimeMeters.WS_SEND_LIMIT).tag("game", "island").counter().count()).isEqualTo(1);
        assertThat(registry.get(RealtimeMeters.WS_SEND_FAILED).tag("game", "island").counter().count()).isEqualTo(1);
    }

    @Test
    void 계측_없는_값은_아무것도_안_한다() {
        RealtimeMeters.Channel.NOOP.serverClosed("timeout");
        RealtimeMeters.Channel.NOOP.sent(10);
        RealtimeMeters.Tick.NOOP.end(RealtimeMeters.Tick.NOOP.begin());
        assertThat(registry.getMeters()).isEmpty();
    }

    @Test
    void 늦게_시작한_tick_은_지연으로_남는다() throws Exception {
        RealtimeMeters.Tick tick = meters.tick("soccer", 10, false);
        tick.end(tick.begin()); // 첫 tick 은 기준만 잡는다
        Thread.sleep(60);       // 10ms 뒤에 돌아야 했는데 60ms 뒤에 돈다
        tick.end(tick.begin());

        var lag = registry.get(RealtimeMeters.TICK_LAG).tag("game", "soccer").timer();
        assertThat(lag.count()).isEqualTo(1);
        assertThat(lag.max(TimeUnit.MILLISECONDS)).isGreaterThanOrEqualTo(40);
        assertThat(registry.get(RealtimeMeters.TICK_TIME).tag("game", "soccer").timer().count()).isEqualTo(2);
    }

    @Test
    void 핸들러를_감싸면_열린_수와_닫힌_코드를_센다() throws Exception {
        WebSocketHandler h = meters.metered("island", new TextWebSocketHandler());
        WebSocketSession a = mock(WebSocketSession.class);
        WebSocketSession b = mock(WebSocketSession.class);
        h.afterConnectionEstablished(a);
        h.afterConnectionEstablished(b);
        assertThat(registry.get(RealtimeMeters.WS_CONNECTIONS).tag("endpoint", "island").gauge().value()).isEqualTo(2);

        h.afterConnectionClosed(a, CloseStatus.SESSION_NOT_RELIABLE);
        assertThat(registry.get(RealtimeMeters.WS_CONNECTIONS).tag("endpoint", "island").gauge().value()).isEqualTo(1);
        assertThat(registry.get(RealtimeMeters.WS_CLOSED).tag("endpoint", "island").tag("code", "4500").counter().count())
                .isEqualTo(1);
    }

    private double closed(String game, String reason) {
        return registry.get(RealtimeMeters.WS_SERVER_CLOSED).tag("game", game).tag("reason", reason).counter().count();
    }
}
