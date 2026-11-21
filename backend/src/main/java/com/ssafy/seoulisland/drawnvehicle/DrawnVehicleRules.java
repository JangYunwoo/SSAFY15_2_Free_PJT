package com.ssafy.seoulisland.drawnvehicle;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * 그린 탈것 저장 검증 (클라이언트 값을 믿지 않는다). 프론트 {@code vehicle/drawing3d/look.js validateLook} ·
 * {@code meshDoc.js} 와 같은 한도. 숫자를 바꾸면 두 쪽을 같이 바꾼다.
 *
 * <p>mesh: 브라우저가 만든 몸통의 정의(윤곽 다각형 · 비율 · 영역 색 · 영역 번호 지도 RLE · 몸통 마스크 RLE).
 * 서버는 이 값으로 그림을 그리지 않지만, 크기 · 개수 · 범위를 막아 저장소와 다른 사용자 화면을 지킨다.
 */
public final class DrawnVehicleRules {
    private DrawnVehicleRules() {}

    public static final int GENERATOR_VERSION = 1;
    /** 2판(docs/designs/drawn-vehicle-front-view.md): 앞/옆 · 부풀린 몸 또는 차체 + 그림 색. v1 은 그대로 받는다 */
    public static final int GENERATOR_VERSION_2 = 2;
    public static final Set<String> VIEWS = Set.of("side", "front", "both");
    public static final Set<String> KINDS = Set.of("inflate", "chassis");
    public static final Set<String> PUFFS = Set.of("flat", "normal", "round");
    /** 그린 자동차 차체: 카트 · 슈퍼카(산 사람만) · 동글 세단(차고 자동차 그림 기본 · frontend vehicle/drawing3d/dongleCar.js) */
    public static final Set<String> CHASSIS_CLASSES = Set.of("OPEN", "SPORTS", "DONGLE");
    /** 부풀린 몸 두께 배율 (꾸미기 모양 탭 − / +). 없으면 1 */
    public static final double MIN_THICKNESS = 0.3, MAX_THICKNESS = 1.5;
    /** 바퀴 맞춤 게이지 (꾸미기 모양 탭 · frontend vehicle/drawing3d/wheelFit.js). 없으면 자동 맞춤 기본값 */
    public static final double MIN_WHEEL_SINK = 0, MAX_WHEEL_SINK = 1, MIN_WHEEL_SPREAD = 0.6, MAX_WHEEL_SPREAD = 1.3;
    public static final int MAX_MESH_BYTES = 256 * 1024;
    public static final int MAX_LOOK_BYTES = 16 * 1024;
    public static final int MAX_PARTS = 4;
    public static final int MAX_POINTS = 240;
    public static final int MAX_TEXTURE_SIDE = 256;
    /** 영역(모은 색) 수 한도. 6 → 12 (사진 색을 덜 뭉갠다 · 예전 6색 문서는 그대로 통과) · frontend paintTexture.js MAX_REGIONS 와 같은 값 */
    public static final int MAX_REGIONS = 12;
    public static final int MAX_STICKERS = 12;
    /** 그린 탈것 저장 비용 (냥) — 저장할 때 한 번 · 지워도 돌려주지 않는다 */
    public static final long SAVE_COST = 200;
    public static final Set<String> PATTERNS = Set.of("stripes", "diagonal", "dots", "checker", "zigzag");
    public static final Set<String> FINISHES = Set.of("matte", "glossy", "metallic");
    private static final Pattern HEX = Pattern.compile("^#[0-9a-f]{6}$");
    private static final Pattern REASON = Pattern.compile("^[a-z-]{1,20}$");
    private static final Set<String> MESH_KEYS = Set.of("version", "aspect", "parts", "paint", "source", "reason");
    private static final Set<String> MESH_KEYS_V2 = Set.of("version", "aspect", "parts", "paint", "source", "reason", "view", "kind", "puff", "chassisClass", "side", "thickness", "wheels", "noWheels", "wheelFit");
    private static final Set<String> WHEEL_FIT_KEYS = Set.of("sink", "track", "base");
    private static final Set<String> SIDE_KEYS = Set.of("aspect", "parts", "paint");
    private static final Set<String> PAINT_KEYS = Set.of("width", "height", "regions", "edge", "labels", "mask");
    private static final Set<String> LOOK_KEYS = Set.of("version", "regions", "edge", "pattern", "stickers", "finish");
    private static final Set<String> STICKER_KEYS = Set.of("stockId", "u", "v", "size", "rotation", "color", "flip");

    /** mesh 검사 결과: 오류 목록과 영역 수(꾸미기 검사에 씀) */
    public record MeshCheck(List<String> errors, int regionCount) {
        public boolean ok() { return errors.isEmpty(); }
    }

    public static MeshCheck checkMesh(JsonNode m, int rawBytes) {
        List<String> e = new ArrayList<>();
        if (rawBytes > MAX_MESH_BYTES) e.add("mesh.size");
        if (m == null || !m.isObject()) return new MeshCheck(List.of("mesh"), 0);
        int version = m.path("version").isInt() ? m.path("version").asInt() : -1;
        if (version != GENERATOR_VERSION && version != GENERATOR_VERSION_2) e.add("mesh.version");
        unknown(m, version == GENERATOR_VERSION_2 ? MESH_KEYS_V2 : MESH_KEYS, "mesh", e);
        if (version == GENERATOR_VERSION_2) checkV2(m, e);
        double aspect = m.path("aspect").isNumber() ? m.path("aspect").asDouble() : Double.NaN;
        if (!(aspect > 0.05 && aspect <= 20)) e.add("mesh.aspect");
        String source = m.path("source").isString() ? m.path("source").asString() : "";
        if (!source.equals("silhouette") && !source.equals("fallback")) e.add("mesh.source");
        JsonNode reason = m.get("reason");
        if (reason != null && !reason.isNull() && !(reason.isString() && REASON.matcher(reason.asString()).matches())) e.add("mesh.reason");

        int regionCount = checkPartsPaint(m, "mesh", e);
        // 앞 + 옆 두 장(view both): 옆 그림 윤곽 · 칠 재료도 같은 한도
        JsonNode side = m.get("side");
        if (version == GENERATOR_VERSION_2 && "both".equals(m.path("view").asString(""))) {
            if (side == null || !side.isObject()) e.add("mesh.side");
            else {
                unknown(side, SIDE_KEYS, "mesh.side", e);
                double sa = side.path("aspect").isNumber() ? side.path("aspect").asDouble() : Double.NaN;
                if (!(sa > 0.05 && sa <= 20)) e.add("mesh.side.aspect");
                checkPartsPaint(side, "mesh.side", e);
            }
        } else if (side != null) e.add("mesh.side");
        return new MeshCheck(e, regionCount);
    }

    // 윤곽 다각형 · 칠 재료(영역 색 · 영역 지도 · 마스크) 한 벌 검사. 영역 수를 돌려준다
    private static int checkPartsPaint(JsonNode m, String at, List<String> e) {
        JsonNode parts = m.path("parts");
        if (!parts.isArray() || parts.isEmpty() || parts.size() > MAX_PARTS) e.add(at + ".parts");
        else for (int i = 0; i < parts.size(); i++) {
            JsonNode poly = parts.get(i).path("polygon");
            if (!parts.get(i).isObject() || parts.get(i).size() != 1 || !poly.isArray() || poly.size() < 3 || poly.size() > MAX_POINTS) {
                e.add(at + ".parts." + i);
                continue;
            }
            for (JsonNode p : poly) {
                if (!p.isArray() || p.size() != 2 || !unit(p.get(0)) || !unit(p.get(1))) { e.add(at + ".parts." + i + ".point"); break; }
            }
        }

        JsonNode paint = m.path("paint");
        int regionCount = 0;
        if (!paint.isObject()) { e.add(at + ".paint"); return 0; }
        unknown(paint, PAINT_KEYS, at + ".paint", e);
        int w = intIn(paint.path("width"), 2, MAX_TEXTURE_SIDE), h = intIn(paint.path("height"), 2, MAX_TEXTURE_SIDE);
        if (w < 0 || h < 0) e.add(at + ".paint.size");
        JsonNode regions = paint.path("regions");
        if (!regions.isArray() || regions.isEmpty() || regions.size() > MAX_REGIONS) e.add(at + ".paint.regions");
        else {
            regionCount = regions.size();
            for (int i = 0; i < regions.size(); i++) {
                JsonNode r = regions.get(i);
                if (!r.isObject() || r.path("id").asInt(-1) != i || !hex(r.get("color")) || !hex(r.get("soft")) || r.size() != 3) e.add(at + ".paint.regions." + i);
            }
        }
        if (intIn(paint.path("edge"), 0, Math.max(0, regionCount - 1)) < 0) e.add(at + ".paint.edge");
        long cells = w > 0 && h > 0 ? (long) w * h : -1;
        if (cells > 0) {
            if (!runsOk(paint.path("labels"), cells, regionCount, true)) e.add(at + ".paint.labels");
            if (!runsOk(paint.path("mask"), cells, 2, false)) e.add(at + ".paint.mask");
        }
        return regionCount;
    }

    // v2: 어느 쪽 그림인지 · 몸 종류. 부풀린 몸은 통통함 · 두께 · 바퀴, 차체는 차체 종류만
    private static void checkV2(JsonNode m, List<String> e) {
        if (!oneOf(m.get("view"), VIEWS)) e.add("mesh.view");
        String kind = m.path("kind").isString() ? m.path("kind").asString() : "";
        if (!KINDS.contains(kind)) { e.add("mesh.kind"); return; }
        JsonNode puff = m.get("puff"), cls = m.get("chassisClass");
        boolean inflate = kind.equals("inflate");
        if (inflate ? !oneOf(puff, PUFFS) : !(puff == null || puff.isNull())) e.add("mesh.puff");
        if (inflate ? !(cls == null || cls.isNull()) : !oneOf(cls, CHASSIS_CLASSES)) e.add("mesh.chassisClass");
        // 두께 배율 · 바퀴 보이기: 부풀린 몸만, 없으면 1 · false (예전 저장본)
        JsonNode thick = m.get("thickness"), wheels = m.get("wheels");
        boolean noThick = thick == null || thick.isNull(), noWheels = wheels == null || wheels.isNull();
        if (inflate ? !(noThick || (thick.isNumber() && thick.asDouble() >= MIN_THICKNESS && thick.asDouble() <= MAX_THICKNESS)) : !noThick) e.add("mesh.thickness");
        if (inflate ? !(noWheels || wheels.isBoolean()) : !noWheels) e.add("mesh.wheels");
        // 옆모습 몸 바퀴 빼기 (1102): 부풀린 몸만, 없으면 false
        JsonNode bare = m.get("noWheels");
        boolean noBare = bare == null || bare.isNull();
        if (inflate ? !(noBare || bare.isBoolean()) : !noBare) e.add("mesh.noWheels");
        // 바퀴 맞춤 게이지: 부풀린 몸만, 없으면 기본값. 있으면 세 칸 모두 범위 안 숫자
        JsonNode fit = m.get("wheelFit");
        boolean noFit = fit == null || fit.isNull();
        if (inflate ? !(noFit || wheelFitOk(fit)) : !noFit) e.add("mesh.wheelFit");
    }

    private static boolean wheelFitOk(JsonNode fit) {
        if (!fit.isObject() || fit.size() != WHEEL_FIT_KEYS.size()) return false;
        for (String k : WHEEL_FIT_KEYS) {
            JsonNode v = fit.get(k);
            if (v == null || !v.isNumber()) return false;
            double d = v.asDouble();
            boolean sink = k.equals("sink");
            if (!(d >= (sink ? MIN_WHEEL_SINK : MIN_WHEEL_SPREAD) && d <= (sink ? MAX_WHEEL_SINK : MAX_WHEEL_SPREAD))) return false;
        }
        return true;
    }

    private static final Set<String> SHAPE_KEYS = Set.of("thickness", "wheels", "noWheels", "wheelFit");

    /**
     * 꾸미기 모양 탭(두께 · 바퀴)만 바꾼 mesh. 저장된 부풀린 몸(v2 inflate)에만 되고, 윤곽 · 칠 재료는 그대로.
     * 바꾼 mesh 를 checkMesh 로 다시 검사해 오류를 errors 에 담는다 (오류가 있으면 돌려준 값은 쓰지 않는다)
     */
    public static ObjectNode withShape(JsonNode mesh, JsonNode shape, List<String> errors) {
        if (shape == null || !shape.isObject()) { errors.add("shape"); return null; }
        unknown(shape, SHAPE_KEYS, "shape", errors);
        if (mesh == null || !mesh.isObject() || mesh.path("version").asInt() != GENERATOR_VERSION_2 || !"inflate".equals(mesh.path("kind").asString(""))) {
            errors.add("shape.kind");
            return null;
        }
        ObjectNode m = (ObjectNode) mesh.deepCopy();
        for (String k : SHAPE_KEYS) if (shape.has(k)) m.set(k, shape.get(k));
        errors.addAll(checkMesh(m, 0).errors());
        return m;
    }

    /** 슈퍼카 차체(그린 자동차 · chassisClass SPORTS)는 상점에서 SPORTS 모델을 산 사람만 */
    public static boolean needsSupercar(JsonNode m) {
        return m != null && m.path("version").asInt() == GENERATOR_VERSION_2 && "chassis".equals(m.path("kind").asString(""))
                && "SPORTS".equals(m.path("chassisClass").asString(""));
    }

    private static boolean oneOf(JsonNode n, Set<String> allowed) {
        return n != null && n.isString() && allowed.contains(n.asString());
    }

    /**
     * look v1 검사 (look.js validateLook 과 같은 규칙 + 모르는 키 거절).
     * isStock = 차 꾸미기 stock decal 허용 목록 (shared/vehicle-customization/stock-decals.v1.json)
     */
    public static List<String> checkLook(JsonNode l, int regionCount, int rawBytes, Predicate<String> isStock) {
        List<String> e = new ArrayList<>();
        if (rawBytes > MAX_LOOK_BYTES) e.add("look.size");
        if (l == null || !l.isObject()) return List.of("look");
        unknown(l, LOOK_KEYS, "look", e);
        if (!l.path("version").isInt() || l.path("version").asInt() != 1) e.add("look.version");
        JsonNode regions = l.path("regions");
        if (!regions.isObject()) e.add("look.regions");
        else for (Map.Entry<String, JsonNode> r : regions.properties()) {
            if (!r.getKey().matches("\\d{1,2}") || Integer.parseInt(r.getKey()) >= regionCount) e.add("look.regions." + r.getKey());
            else if (!hex(r.getValue())) e.add("look.regions." + r.getKey() + ".color");
        }
        if (!nullOrHex(l.get("edge"))) e.add("look.edge");
        JsonNode p = l.get("pattern");
        if (p != null && !p.isNull()) {
            if (!p.isObject() || !p.path("kind").isString() || !PATTERNS.contains(p.path("kind").asString())) e.add("look.pattern.kind");
            else {
                if (!hex(p.get("color"))) e.add("look.pattern.color");
                if (intIn(p.path("region"), -1, regionCount - 1) < -1 || !p.path("region").isInt()) e.add("look.pattern.region");
                if (!numIn(p.path("scale"), 0.5, 2)) e.add("look.pattern.scale");
            }
        }
        JsonNode stickers = l.path("stickers");
        if (!stickers.isArray() || stickers.size() > MAX_STICKERS) e.add("look.stickers");
        else for (int i = 0; i < stickers.size(); i++) {
            JsonNode s = stickers.get(i);
            String at = "look.stickers." + i;
            if (!s.isObject()) { e.add(at); continue; }
            unknown(s, STICKER_KEYS, at, e);
            if (!s.path("stockId").isString() || !isStock.test(s.path("stockId").asString())) e.add(at + ".stockId");
            if (!numIn(s.path("u"), 0, 1) || !numIn(s.path("v"), 0, 1)) e.add(at + ".position");
            if (!numIn(s.path("size"), 0.05, 0.6)) e.add(at + ".size");
            if (!numIn(s.path("rotation"), -180, 180)) e.add(at + ".rotation");
            if (!nullOrHex(s.get("color"))) e.add(at + ".color");
            if (!s.path("flip").isBoolean()) e.add(at + ".flip");
        }
        if (!l.path("finish").isString() || !FINISHES.contains(l.path("finish").asString())) e.add("look.finish");
        return e;
    }

    /**
     * RLE: labels = [값, 개수, 값, 개수, …] (값 < limit) · mask = [0 개수, 1 개수, 0 개수, …] (번갈아, 첫 값 0).
     * 개수 합 = 칸 수.
     */
    static boolean runsOk(JsonNode runs, long cells, int limit, boolean valued) {
        if (!runs.isArray() || runs.isEmpty() || runs.size() > 2 * cells) return false;
        if (valued && runs.size() % 2 != 0) return false;
        long sum = 0;
        for (int i = 0; i < runs.size(); i++) {
            JsonNode n = runs.get(i);
            if (!n.isInt()) return false;
            int v = n.asInt();
            if (valued && i % 2 == 0) { if (v < 0 || v >= limit) return false; continue; }
            if (v < 0 || (valued && v == 0)) return false;
            sum += v;
        }
        return sum == cells;
    }

    private static void unknown(JsonNode obj, Set<String> allowed, String at, List<String> e) {
        for (String k : obj.propertyNames()) if (!allowed.contains(k)) e.add(at + ".unknown:" + k);
    }
    private static boolean unit(JsonNode n) { return n != null && n.isNumber() && n.asDouble() >= 0 && n.asDouble() <= 1; }
    private static boolean numIn(JsonNode n, double lo, double hi) {
        return n != null && n.isNumber() && Double.isFinite(n.asDouble()) && n.asDouble() >= lo && n.asDouble() <= hi;
    }
    private static int intIn(JsonNode n, int lo, int hi) {
        return n != null && n.isInt() && n.asInt() >= lo && n.asInt() <= hi ? n.asInt() : Integer.MIN_VALUE;
    }
    private static boolean hex(JsonNode n) { return n != null && n.isString() && HEX.matcher(n.asString()).matches(); }
    private static boolean nullOrHex(JsonNode n) { return n == null || n.isNull() || hex(n); }
}
