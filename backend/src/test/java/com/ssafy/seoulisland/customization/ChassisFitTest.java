package com.ssafy.seoulisland.customization;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 차종 · 실제 차 모델 스티커 맞음 판정이 프런트(decalFit.js)와 같은 답인가 — shared fixtures/chassis-fit-cases.v1.json (차종 박스)
 * · v2.json (실제 차 모델별, 로드맵 7단계 · 실제 차 래핑). 사례는 프런트가 만든다 (node frontend/scripts/build-chassis-sides.mjs).
 * 서버는 같은 영역 파일 · 같은 식으로 다시 계산한다.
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
    @DisplayName("프런트가 만든 박스 사례 210개(42 스티커 × 5 차종)에서 맞음 · 가린 이유 · 보이는 비율이 모두 같다")
    void 프런트와_같은_답() {
        JsonNode cases = CustomizationContract.read(json, CustomizationContract.ROOT + "fixtures/chassis-fit-cases.v1.json")
                .path("cases");
        int checked = 0, blocked = 0;
        for (JsonNode c : cases) {
            ObjectNode data = json.createObjectNode();
            data.putArray("decals").add(c.path("decal"));
            for (String cls : ChassisFit.CLASSES) {
                JsonNode want = c.path("expect").path(cls);
                ChassisFit.Fit got = fit.fitBox(data, cls, this::stockSize);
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
    @DisplayName("실제 차 모델마다(차종 기본 · 슈퍼카) 프런트가 만든 사례와 맞음 · 가린 이유 · 보이는 비율이 모두 같다")
    void 실제_차_모델도_프런트와_같은_답() {
        JsonNode cases = CustomizationContract.read(json, CustomizationContract.ROOT + "fixtures/chassis-fit-cases.v2.json")
                .path("cases");
        int checked = 0, blocked = 0;
        for (JsonNode c : cases) {
            ObjectNode data = json.createObjectNode();
            data.putArray("decals").add(c.path("decal"));
            for (var e : c.path("expect").properties()) {
                String model = e.getKey();
                JsonNode want = e.getValue();
                ChassisFit.Fit got = fit.fit(data, fit.modelClass(model), model, this::stockSize);
                assertThat(got.realModel()).isEqualTo(model);
                assertThat(got.ok()).as("%s %s", model, c.path("decal")).isEqualTo(want.path("ok").asBoolean());
                if (!got.ok()) {
                    blocked++;
                    assertThat(got.problems().get(0).reason()).as("%s %s", model, c.path("decal"))
                            .isEqualTo(want.path("reason").asString());
                    assertThat(got.problems().get(0).ratio()).isEqualTo(want.path("ratio").asDouble());
                }
                checked++;
            }
        }
        // 실제 차 모델 = 상점 슈퍼카 + 레이싱 리그 보상 F1 + 매장 라인업 차 (사례마다 모든 모델)
        int models = cases.get(0).path("expect").size();
        assertThat(models).isGreaterThanOrEqualTo(2);
        assertThat(checked).isEqualTo(cases.size() * models);
        assertThat(blocked).isPositive().isLessThan(checked);
    }

    @Test
    @DisplayName("모델이 없거나 모르는 열쇠면 차종 기본 모델(슈퍼카)로, 기본 카트(OPEN)는 박스 영역으로 판정한다")
    void 판정_모델() {
        assertThat(fit.modelKey("SPORTS", null)).isEqualTo("italia");
        assertThat(fit.modelKey("SPORTS", "italia")).isEqualTo("italia");
        assertThat(fit.modelKey("KEI", "silver-gt")).as("retired key").isEqualTo("italia");
        assertThat(fit.modelKey("TRUCK", null)).as("OPEN = starter kart: box regions").isNull();
        assertThat(fit.modelKey("OPEN", null)).isNull();
        assertThat(fit.modelClass("italia")).isEqualTo("SPORTS");
        assertThat(fit.knownModel("italia")).isTrue();
        assertThat(fit.knownModel("silver-gt")).isFalse();
        assertThat(fit.knownModel(null)).isFalse();
        ObjectNode empty = json.createObjectNode();
        empty.putArray("decals");
        assertThat(fit.fit(empty, "SPORTS", "italia", d -> null).realModel()).isEqualTo("italia");
        assertThat(fit.fitBox(empty, "SPORTS", d -> null).realModel()).isNull();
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
        assertThat(CustomizationChassisGuard.message(new ChassisFit.Fit("KEI", "city-hatch", false,
                List.of(new ChassisFit.Problem(1, "left", 0.2, "window"), new ChassisFit.Problem(2, "left", 0.1, "wheel")))))
                .isEqualTo("경차에는 스티커 2번이 창문에 가려져요 외 1개.");
    }
}
