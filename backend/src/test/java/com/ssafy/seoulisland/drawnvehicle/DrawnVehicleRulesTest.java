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
}
