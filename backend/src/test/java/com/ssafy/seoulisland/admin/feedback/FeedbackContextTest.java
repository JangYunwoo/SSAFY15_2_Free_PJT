package com.ssafy.seoulisland.admin.feedback;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class FeedbackContextTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Test
    void 콘솔_한줄_가리기() {
        assertThat(FeedbackContext.maskLine("GET http://a.b/c?x=1&token=zz failed")).isEqualTo("GET http://a.b/c?*** failed");
        assertThat(FeedbackContext.maskLine("apiKey=K1 sessionId: S2 secret=\"S3\"")).doesNotContain("K1", "S2", "S3");
        assertThat(FeedbackContext.maskLine("to kim.lee@ssafy.com")).isEqualTo("to ***");
        assertThat(FeedbackContext.maskLine("z ".repeat(450))).hasSize(500);
    }

    @Test
    void 아는_칸만_20줄만() {
        var errors = java.util.stream.IntStream.range(0, 30).mapToObj(i -> "e" + i).toList();
        var node = JSON.valueToTree(Map.of("build", "b", "x", 1.26, "fps", "fast", "errors", errors, "password", "p"));
        Map<String, Object> out = FeedbackContext.sanitize(node);
        assertThat(out).containsOnlyKeys("build", "x", "errors");
        assertThat(out.get("x")).isEqualTo(1.3);
        assertThat((List<?>) out.get("errors")).hasSize(20).first().isEqualTo("e10");
    }
}
