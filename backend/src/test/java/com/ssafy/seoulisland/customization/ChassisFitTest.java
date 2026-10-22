package com.ssafy.seoulisland.customization;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 차종 스티커 맞음 판정이 프런트(decalFit.js)와 같은 답인가 — shared fixtures/chassis-fit-cases.v1.json (로드맵 7단계).
 * 사례는 프런트가 만든다 (node frontend/scripts/build-chassis-sides.mjs). 서버는 같은 영역 파일 · 같은 식으로 다시 계산한다.
 */
class ChassisFitTest {

    private final JsonMapper json = JsonMapper.builder().build();
    private final ChassisFit fit = new ChassisFit(json);
    private final CustomizationContract contract = CustomizationContract.load(json);

    private int[] stockSize(JsonNode decal) {
        for (JsonNode item : contract.stockDecals()) {
            if (item.path("stockId").asString().equals(decal.path("ref").path("stockId").asString())) {
                return new int[] {item.path("width").asInt(), item.path("height").asInt()};
            }
        }
        return null;
    }

    @Test
    @DisplayName("프런트가 만든 사례 210개(42 스티커 × 5 차종)에서 맞음 · 가린 이유 · 보이는 비율이 모두 같다")
    void 프런트와_같은_답() {
        JsonNode cases = CustomizationContract.read(json, CustomizationContract.ROOT + "fixtures/chassis-fit-cases.v1.json")
                .path("cases");
        int checked = 0, blocked = 0;
        for (JsonNode c : cases) {
            ObjectNode data = json.createObjectNode();
            data.putArray("decals").add(c.path("decal"));
            for (String cls : ChassisFit.CLASSES) {
                JsonNode want = c.path("expect").path(cls);
                ChassisFit.Fit got = fit.fit(data, cls, this::stockSize);
                assertThat(got.ok()).as("%s %s", cls, c.path("decal")).isEqualTo(want.path("ok").asBoolean());
                if (!got.ok()) {
                    blocked++;
                    assertThat(got.problems().get(0).reason()).as("%s %s", cls, c.path("decal"))
                            .isEqualTo(want.path("reason").asString());
                    assertThat(got.problems().get(0).ratio()).isEqualTo(want.path("ratio").asDouble());
                }
                checked++;
            }
        }
        assertThat(checked).isEqualTo(210);
        assertThat(blocked).isPositive().isLessThan(checked);
    }

    @Test
    @DisplayName("크기를 모르는 스티커는 맞지 않음(unknown), 스티커가 없으면 모든 차종, 모르는 차종은 OPEN 으로 본다")
    void 경계() {
        ObjectNode data = json.createObjectNode();
        data.putArray("decals").addObject().put("side", "left").putObject("ref").put("kind", "upload").put("fileId", "x");
        assertThat(fit.fit(data, "KEI", d -> null).problems().get(0).reason()).isEqualTo("unknown");
        ObjectNode empty = json.createObjectNode();
        empty.putArray("decals");
        assertThat(fit.compatible(empty, d -> null)).isEqualTo(List.of("OPEN", "KEI", "SEDAN", "SUV", "SPORTS"));
        assertThat(fit.fit(empty, "TRUCK", d -> null).bodyClass()).isEqualTo("OPEN");
        assertThat(CustomizationChassisGuard.message(new ChassisFit.Fit("KEI", false,
                List.of(new ChassisFit.Problem(1, "left", 0.2, "window"), new ChassisFit.Problem(2, "left", 0.1, "wheel")))))
                .isEqualTo("경차에는 스티커 2번이 창문에 가려져요 외 1개.");
    }
}
