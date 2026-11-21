package com.ssafy.seoulisland.drawnvehicle;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** 그린 탈것 mesh · look 서버 검사 (DB 없음) */
class DrawnVehicleRulesTest {
    static final JsonMapper JSON = JsonMapper.builder().build();
    static final Set<String> STOCK = Set.of("star-01", "heart-01");

    static ObjectNode mesh() {
        return (ObjectNode) JSON.readTree("""
            {"version":1,"aspect":2.0,"source":"silhouette","reason":null,
             "parts":[{"polygon":[[0,1],[0,0],[1,0],[1,1]]}],
             "paint":{"width":4,"height":2,"edge":0,
                      "regions":[{"id":0,"color":"#ff0000","soft":"#ee6666"},{"id":1,"color":"#0000ff","soft":"#6666ee"}],
                      "labels":[0,4,1,4],"mask":[0,8]}}
            """);
    }

    static ObjectNode look() {
        return (ObjectNode) JSON.readTree("""
            {"version":1,"regions":{"0":"#ff0000","1":"#00ff00"},"edge":null,"pattern":{"kind":"dots","color":"#ffffff","region":1,"scale":1},
             "stickers":[{"stockId":"star-01","u":0.5,"v":0.4,"size":0.3,"rotation":-90,"color":null,"flip":false}],"finish":"glossy"}
            """);
    }

    static DrawnVehicleRules.MeshCheck check(JsonNode m) { return DrawnVehicleRules.checkMesh(m, JSON.writeValueAsString(m).length()); }

    @Test
    void 올바른_메시와_꾸미기는_통과한다() {
        var m = check(mesh());
        assertThat(m.errors()).isEmpty();
        assertThat(m.regionCount()).isEqualTo(2);
        assertThat(DrawnVehicleRules.checkLook(look(), 2, 300, STOCK::contains)).isEmpty();
    }

    @Test
    void 메시_범위_개수_RLE_를_막는다() {
        ObjectNode m = mesh();
        ((ArrayNode) m.get("parts").get(0).get("polygon")).add(JSON.readTree("[1.5,0]"));
        assertThat(check(m).errors()).contains("mesh.parts.0.point");

        m = mesh();
        ((ObjectNode) m.get("paint")).set("labels", JSON.readTree("[0,4,1,3]"));   // 합이 칸 수와 다름
        assertThat(check(m).errors()).contains("mesh.paint.labels");
        m = mesh();
        ((ObjectNode) m.get("paint")).set("labels", JSON.readTree("[0,4,2,4]"));   // 없는 영역
        assertThat(check(m).errors()).contains("mesh.paint.labels");
        m = mesh();
        ((ObjectNode) m.get("paint")).put("width", 4096);
        assertThat(check(m).errors()).contains("mesh.paint.size");
        m = mesh();
        m.put("version", 9); m.put("source", "ai"); m.put("evil", "<script>");
        assertThat(check(m).errors()).contains("mesh.version", "mesh.source", "mesh.unknown:evil");
        ArrayNode many = JSON.createArrayNode();
        for (int i = 0; i < 5; i++) many.add(mesh().get("parts").get(0));
        m = mesh(); m.set("parts", many);
        assertThat(check(m).errors()).contains("mesh.parts");
        assertThat(DrawnVehicleRules.checkMesh(mesh(), DrawnVehicleRules.MAX_MESH_BYTES + 1).errors()).contains("mesh.size");
    }

    @Test
    void 꾸미기_허용목록_범위_모르는_키를_막는다() {
        ObjectNode l = look();
        ((ObjectNode) l.get("stickers").get(0)).put("stockId", "https://evil.example/x.png");
        assertThat(DrawnVehicleRules.checkLook(l, 2, 300, STOCK::contains)).contains("look.stickers.0.stockId");
        l = look();
        ((ObjectNode) l.get("regions")).put("2", "#ffffff");
        assertThat(DrawnVehicleRules.checkLook(l, 2, 300, STOCK::contains)).contains("look.regions.2");
        l = look();
        l.put("finish", "chrome"); ((ObjectNode) l.get("pattern")).put("scale", 9); l.put("edge", "red");
        assertThat(DrawnVehicleRules.checkLook(l, 2, 300, STOCK::contains)).contains("look.finish", "look.pattern.scale", "look.edge");
        l = look();
        ((ObjectNode) l.get("stickers").get(0)).put("onclick", "x");
        assertThat(DrawnVehicleRules.checkLook(l, 2, 300, STOCK::contains)).contains("look.stickers.0.unknown:onclick");
        ArrayNode many = JSON.createArrayNode();
        for (int i = 0; i < 13; i++) many.add(look().get("stickers").get(0));
        l = look(); l.set("stickers", many);
        assertThat(DrawnVehicleRules.checkLook(l, 2, 300, STOCK::contains)).contains("look.stickers");
    }

    static ObjectNode meshV2(String kind) {
        ObjectNode m = mesh();
        m.put("version", 2); m.put("view", "front"); m.put("kind", kind);
        if (kind.equals("inflate")) { m.put("puff", "normal"); m.putNull("chassisClass"); }
        else { m.putNull("puff"); m.put("chassisClass", "OPEN"); }
        return m;
    }

    @Test
    void 이판_메시는_쪽_종류_통통함_차체를_검사한다() {
        assertThat(check(meshV2("inflate")).errors()).isEmpty();
        assertThat(check(meshV2("chassis")).errors()).isEmpty();
        ObjectNode bad = meshV2("inflate");
        bad.put("view", "top"); bad.put("puff", "huge"); bad.put("chassisClass", "OPEN");
        assertThat(check(bad).errors()).contains("mesh.view", "mesh.puff", "mesh.chassisClass");
        ObjectNode car = meshV2("chassis");
        car.put("chassisClass", "SUV"); car.put("puff", "round");
        assertThat(check(car).errors()).contains("mesh.chassisClass", "mesh.puff");
        ObjectNode kind = meshV2("inflate");
        kind.put("kind", "blob");
        assertThat(check(kind).errors()).contains("mesh.kind");
    }

    @Test
    void 부풀린_몸은_두께와_바퀴를_허용하고_없으면_예전_저장본이다() {
        ObjectNode m = meshV2("inflate");
        m.put("thickness", 1.3); m.put("wheels", true);
        assertThat(check(m).errors()).isEmpty();
        m.put("wheels", false); m.put("thickness", 0.3);
        assertThat(check(m).errors()).isEmpty();
        assertThat(check(meshV2("inflate")).errors()).isEmpty();   // 둘 다 없음 = 두께 1 · 바퀴 없음
        ObjectNode bad = meshV2("inflate");
        bad.put("thickness", 2.5); bad.put("wheels", "yes");
        assertThat(check(bad).errors()).contains("mesh.thickness", "mesh.wheels");
        ObjectNode car = meshV2("chassis");
        car.put("thickness", 1.0); car.put("wheels", true);
        assertThat(check(car).errors()).contains("mesh.thickness", "mesh.wheels");
        ObjectNode v1 = mesh();
        v1.put("wheels", true);
        assertThat(check(v1).errors()).contains("mesh.unknown:wheels");
    }

    @Test
    void 옆모습_몸의_바퀴_빼기는_부풀린_몸만_불리언으로_받는다() {
        ObjectNode m = meshV2("inflate");
        m.put("noWheels", true);
        assertThat(check(m).errors()).isEmpty();
        m.put("noWheels", "yes");
        assertThat(check(m).errors()).contains("mesh.noWheels");
        ObjectNode car = meshV2("chassis");
        car.put("noWheels", true);
        assertThat(check(car).errors()).contains("mesh.noWheels");
    }

    @Test
    void 바퀴_맞춤_게이지는_부풀린_몸만_범위_안_세_값으로_받는다() {
        ObjectNode m = meshV2("inflate");
        ObjectNode fit = m.putObject("wheelFit");
        fit.put("sink", 0.4); fit.put("track", 1.0); fit.put("base", 1.0);
        assertThat(check(m).errors()).isEmpty();
        fit.put("sink", 0); fit.put("track", 0.6); fit.put("base", 1.3);   // 끝값
        assertThat(check(m).errors()).isEmpty();
        for (String[] bad : new String[][] { {"sink", "1.01"}, {"sink", "-0.1"}, {"track", "0.59"}, {"track", "1.31"}, {"base", "0.5"}, {"base", "1.4"} }) {
            ObjectNode b = meshV2("inflate");
            ObjectNode f = b.putObject("wheelFit");
            f.put("sink", 0.4); f.put("track", 1.0); f.put("base", 1.0);
            f.put(bad[0], Double.parseDouble(bad[1]));
            assertThat(check(b).errors()).as(bad[0] + "=" + bad[1]).contains("mesh.wheelFit");
        }
        ObjectNode missing = meshV2("inflate");
        missing.putObject("wheelFit").put("sink", 0.4);
        assertThat(check(missing).errors()).contains("mesh.wheelFit");
        ObjectNode extra = meshV2("inflate");
        ObjectNode ef = extra.putObject("wheelFit");
        ef.put("sink", 0.4); ef.put("track", 1.0); ef.put("base", 1.0); ef.put("tilt", 1.0);
        assertThat(check(extra).errors()).contains("mesh.wheelFit");
        ObjectNode text = meshV2("inflate");
        text.put("wheelFit", "auto");
        assertThat(check(text).errors()).contains("mesh.wheelFit");
        ObjectNode car = meshV2("chassis");
        ObjectNode cf = car.putObject("wheelFit");
        cf.put("sink", 0.4); cf.put("track", 1.0); cf.put("base", 1.0);
        assertThat(check(car).errors()).contains("mesh.wheelFit");
        ObjectNode v1 = mesh();
        v1.putObject("wheelFit");
        assertThat(check(v1).errors()).contains("mesh.unknown:wheelFit");
        java.util.List<String> e = new java.util.ArrayList<>();
        ObjectNode shape = JSON.createObjectNode();
        ObjectNode sf = shape.putObject("wheelFit");
        sf.put("sink", 0.7); sf.put("track", 0.8); sf.put("base", 1.2);
        ObjectNode changed = DrawnVehicleRules.withShape(meshV2("inflate"), shape, e);
        assertThat(e).isEmpty();
        assertThat(changed.get("wheelFit").get("base").asDouble()).isEqualTo(1.2);
    }

    @Test
    void 고치기에서는_부풀린_몸의_두께와_바퀴만_바꾼다() {
        java.util.List<String> e = new java.util.ArrayList<>();
        ObjectNode shape = JSON.createObjectNode();
        shape.put("thickness", 0.7); shape.put("wheels", true);
        ObjectNode saved = meshV2("inflate");
        ObjectNode m = DrawnVehicleRules.withShape(saved, shape, e);
        assertThat(e).isEmpty();
        assertThat(m.get("thickness").asDouble()).isEqualTo(0.7);
        assertThat(m.get("wheels").asBoolean()).isTrue();
        assertThat(m.get("parts")).isEqualTo(saved.get("parts"));
        assertThat(saved.has("wheels")).isFalse();   // 저장본은 그대로
        e.clear();
        shape.put("parts", 1); shape.put("thickness", 9);
        DrawnVehicleRules.withShape(saved, shape, e);
        assertThat(e).contains("shape.unknown:parts", "mesh.thickness");
        e.clear();
        DrawnVehicleRules.withShape(meshV2("chassis"), JSON.createObjectNode(), e);
        assertThat(e).contains("shape.kind");
        e.clear();
        DrawnVehicleRules.withShape(mesh(), JSON.createObjectNode(), e);
        assertThat(e).contains("shape.kind");
    }

    @Test
    void 일판_메시에는_이판_키가_없어야_하고_모르는_버전은_거절한다() {
        ObjectNode m = mesh();
        m.put("view", "front");
        assertThat(check(m).errors()).contains("mesh.unknown:view");
        ObjectNode v3 = meshV2("inflate");
        v3.put("version", 3);
        assertThat(check(v3).errors()).contains("mesh.version");
    }

    @Test
    void 동글_세단_차체는_누구나_저장할_수_있다() {
        ObjectNode car = meshV2("chassis");
        car.put("chassisClass", "DONGLE");
        assertThat(check(car).errors()).isEmpty();
        assertThat(DrawnVehicleRules.needsSupercar(car)).isFalse();
        ObjectNode lower = meshV2("chassis");
        lower.put("chassisClass", "dongle");
        assertThat(check(lower).errors()).contains("mesh.chassisClass");
    }

    @Test
    void 슈퍼카_차체만_보유_확인이_필요하다() {
        ObjectNode car = meshV2("chassis");
        assertThat(DrawnVehicleRules.needsSupercar(car)).isFalse();
        car.put("chassisClass", "SPORTS");
        assertThat(DrawnVehicleRules.needsSupercar(car)).isTrue();
        assertThat(DrawnVehicleRules.needsSupercar(meshV2("inflate"))).isFalse();
        assertThat(DrawnVehicleRules.needsSupercar(mesh())).isFalse();
    }

    @Test
    void 앞_옆_두장은_옆그림도_같은_한도로_검사한다() {
        ObjectNode both = meshV2("inflate");
        both.put("view", "both");
        assertThat(check(both).errors()).contains("mesh.side");
        ObjectNode side = JSON.createObjectNode();
        side.put("aspect", 1.8);
        side.set("parts", mesh().get("parts").deepCopy());
        side.set("paint", mesh().get("paint").deepCopy());
        both.set("side", side);
        assertThat(check(both).errors()).isEmpty();
        ((ObjectNode) side.get("paint")).put("width", 4096);
        side.put("evil", 1);
        assertThat(check(both).errors()).contains("mesh.side.paint.size", "mesh.side.unknown:evil");
        ObjectNode front = meshV2("inflate");
        front.set("side", side);
        assertThat(check(front).errors()).contains("mesh.side");
    }
    // 영역 n 개짜리 mesh (n × 2 칸 · 영역마다 두 칸) 와 모든 영역 색을 바꾼 look
    static ObjectNode meshWithRegions(int n) {
        ObjectNode m = mesh();
        ObjectNode paint = (ObjectNode) m.get("paint");
        ArrayNode regions = JSON.createArrayNode(), labels = JSON.createArrayNode();
        for (int i = 0; i < n; i++) {
            ObjectNode r = regions.addObject();
            r.put("id", i); r.put("color", String.format("#%02x0000", i * 20)); r.put("soft", "#eeeeee");
            labels.add(i); labels.add(2);
        }
        paint.put("width", n); paint.put("height", 2);
        paint.set("regions", regions); paint.set("labels", labels);
        paint.set("mask", JSON.readTree("[0," + (2 * n) + "]"));
        return m;
    }

    @Test
    void 영역은_12개까지_받고_13개는_거절한다() {
        assertThat(DrawnVehicleRules.MAX_REGIONS).isEqualTo(12);
        var twelve = check(meshWithRegions(12));
        assertThat(twelve.errors()).isEmpty();
        assertThat(twelve.regionCount()).isEqualTo(12);
        ObjectNode l = look();
        ObjectNode colors = JSON.createObjectNode();
        for (int i = 0; i < 12; i++) colors.put(String.valueOf(i), "#123456");
        l.set("regions", colors);
        ((ObjectNode) l.get("pattern")).put("region", 11);
        assertThat(DrawnVehicleRules.checkLook(l, 12, JSON.writeValueAsString(l).length(), STOCK::contains)).isEmpty();
        colors.put("12", "#123456");
        assertThat(DrawnVehicleRules.checkLook(l, 12, 300, STOCK::contains)).contains("look.regions.12");

        assertThat(check(meshWithRegions(13)).errors()).contains("mesh.paint.regions");
        // 예전 6색 문서는 그대로 통과
        assertThat(check(meshWithRegions(6)).errors()).isEmpty();
    }
}
