package com.ssafy.seoulisland.survival;

import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;

class BattleCapacityBenchmarkTest {
    @Test void semanticComparisonIgnoresObjectFieldOrderAndRetainsArrayOrderAndValues() {
        assertThat(BattleCapacityBenchmark.semanticJson("{\"x\":1,\"nested\":{\"b\":2,\"a\":3}}"))
            .isEqualTo(BattleCapacityBenchmark.semanticJson("{\"nested\":{\"a\":3,\"b\":2},\"x\":1}"));
        assertThat(BattleCapacityBenchmark.semanticJson("{\"events\":[1,2]}"))
            .isNotEqualTo(BattleCapacityBenchmark.semanticJson("{\"events\":[2,1]}"))
            .isNotEqualTo(BattleCapacityBenchmark.semanticJson("{\"events\":[1,3]}"));
    }
    @Test void streamVerificationNormalizesIdsAndDetectsTransientChangesAndOrder() {
        var a = new BattleCapacityBenchmark.Sink("a", true);
        var b = new BattleCapacityBenchmark.Sink("b", true);
        var changed = new BattleCapacityBenchmark.Sink("c", true);
        var reversed = new BattleCapacityBenchmark.Sink("d", true);
        String first = "{\"t\":\"state\",\"id\":\"00000000-0000-0000-0000-000000000001\",\"visible\":true}";
        String same = first.replace("000000000001", "000000000002");
        String last = "{\"t\":\"state\",\"visible\":false}";
        a.sendMessage(new org.springframework.web.socket.TextMessage(first)); a.sendMessage(new org.springframework.web.socket.TextMessage(last));
        b.sendMessage(new org.springframework.web.socket.TextMessage(same)); b.sendMessage(new org.springframework.web.socket.TextMessage(last));
        changed.sendMessage(new org.springframework.web.socket.TextMessage(first.replace("true", "false"))); changed.sendMessage(new org.springframework.web.socket.TextMessage(last));
        reversed.sendMessage(new org.springframework.web.socket.TextMessage(last)); reversed.sendMessage(new org.springframework.web.socket.TextMessage(first));
        String hash = a.streamHash();
        assertThat(b.streamHash()).isEqualTo(hash);
        assertThat(changed.streamHash()).isNotEqualTo(hash);
        assertThat(reversed.streamHash()).isNotEqualTo(hash);
        assertThat(new BattleCapacityBenchmark.Sink("off", false).streamHash()).isNull();
    }
    @Test void realServiceDeliversEveryPersonalizedStateAndSimulatesAllSteps() throws Exception {
        var result = BattleCapacityBenchmark.run(new BattleCapacityBenchmark.Config(1, 6, false, 0, false, 910));
        assertThat(result.get("expectedStatePackets")).isEqualTo(24L);
        assertThat(result.get("deliveredStatePackets")).isEqualTo(24L);
        assertThat((long) result.get("deliveredBytes")).isPositive();
        assertThat((long) result.get("shots")).isPositive();
        assertThat(result.get("errors")).isEqualTo(0);
        assertThat(result.get("inputCommands")).isEqualTo(48L);
        assertThat((String) result.get("outcomeSha256")).hasSize(64);
    }

    @Test void practiceBotsAndOddWarmupKeepTheSameBroadcastCadence() throws Exception {
        var result = BattleCapacityBenchmark.run(new BattleCapacityBenchmark.Config(1, 6, true, 1, false, 910));
        assertThat(result.get("expectedStatePackets")).isEqualTo(3L);
        assertThat(result.get("deliveredStatePackets")).isEqualTo(3L);
        assertThat(result.get("humansPerRoom")).isEqualTo(1);
        assertThat(result.get("botsPerRoom")).isEqualTo(7);
        assertThat((long) result.get("shots")).isPositive();
    }

    @Test void invalidWorkloadsAreRejectedBeforeCreatingWorkers() {
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(0, 6, false, 0, false, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(17, 6, false, 0, false, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(1, 0, false, 0, false, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(1, 6, false, -1, false, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(1, 9000, false, 0, false, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> new BattleCapacityBenchmark.Config(1, 6, false, 0, false, 1, "invalid"));
    }
}
