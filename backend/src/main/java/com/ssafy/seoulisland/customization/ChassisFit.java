package com.ssafy.seoulisland.customization;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 꾸미기 스티커가 차종(OPEN · KEI · SEDAN · SUV · SPORTS) · 실제 차 모델에 맞는가 — 로드맵 7단계.
 *
 * <p>규칙과 영역은 {@code shared/vehicle-customization/templates/chassis-sides.v2.json} 하나다
 * (프런트 {@code frontend/src/vehicle/decalFit.js} 가 같은 파일 · 같은 식). 스티커 사각형을 16×16 칸 중심점으로 나눠
 * 캔버스로 정변환하고, 점이 차체 패널 안 · 아치/아치 테두리/창/범퍼/등 밖이면 보인다. 보이는 비율이 0.5 미만이면
 * 그 차에는 맞지 않는다. 서버는 렌더링하지 않고 이 판정만 한다.
 *
 * <p>섬의 차는 실제 차 모델 차체로 그려진다. 그래서 판정 영역은 성능 모델의 {@code appearance.realModel} 이 정한 모델,
 * 없으면 그 차종 기본 모델({@code classDefault})의 영역(차체 GLB 에서 뽑은 {@code runs} 모양)이다.
 * 차종 박스 영역({@code classes}, v1 과 같음)은 모델 영역이 없을 때만 쓴다.
 */
@Component
public class ChassisFit {

    public static final List<String> CLASSES = List.of("OPEN", "KEI", "SEDAN", "SUV", "SPORTS");
    static final String RESOURCE = CustomizationContract.ROOT + "templates/chassis-sides.v2.json";

    /** 맞지 않는 스티커 하나: 배열 index · 면 · 보이는 비율 · 가장 많이 가린 것(outside|wheel|window|bumper|light|unknown) */
    public record Problem(int index, String side, double ratio, String reason) {
    }

    /** realModel: 판정에 쓴 실제 차 모델 열쇠 (박스 영역이면 null) */
    public record Fit(String bodyClass, String realModel, boolean ok, List<Problem> problems) {
    }

    // rows/ry0: 'runs' 모양 — rows[i] 는 픽셀 행 ry0 + i 의 [x0, x1) 구간을 이어 쓴 목록
    private record Shape(String kind, double x0, double y0, double x1, double y1, double cx, double cy, double r,
            double r0, double r1, int ry0, int[][] rows) {

        boolean inside(double x, double y) {
            switch (kind) {
                case "runs": {
                    int i = (int) Math.floor(y) - ry0;
                    if (i < 0 || i >= rows.length) {
                        return false;
                    }
                    int[] row = rows[i];
                    int px = (int) Math.floor(x);
                    for (int k = 0; k + 1 < row.length; k += 2) {
                        if (px >= row[k] && px < row[k + 1]) {
                            return true;
                        }
                    }
                    return false;
                }
                case "rect":
                    return x >= x0 && x < x1 && y >= y0 && y < y1;
                case "circle": {
                    double dx = x - cx, dy = y - cy;
                    return dx * dx + dy * dy < r * r;
                }
                case "ring": {
                    double dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
                    return d2 >= r0 * r0 && d2 < r1 * r1;
                }
                case "roundedRect": {
                    if (!(x >= x0 && x < x1 && y >= y0 && y < y1)) {
                        return false;
                    }
                    double qx = Math.max(Math.max(x0 + r - x, 0), x - (x1 - r));
                    double qy = Math.max(Math.max(y0 + r - y, 0), y - (y1 - r));
                    return qx * qx + qy * qy < r * r;
                }
                default:
                    throw new IllegalStateException("모르는 모양 " + kind);
            }
        }

        static Shape of(JsonNode n) {
            String kind = n.path("shape").asString();
            int[][] rows = new int[0][];
            if ("runs".equals(kind)) {
                JsonNode list = n.path("rows");
                rows = new int[list.size()][];
                for (int i = 0; i < rows.length; i++) {
                    JsonNode row = list.get(i);
                    rows[i] = new int[row.size()];
                    for (int k = 0; k < row.size(); k++) {
                        rows[i][k] = row.get(k).asInt();
                    }
                }
            }
            return new Shape(kind, n.path("x0").asDouble(), n.path("y0").asDouble(), n.path("x1").asDouble(),
                    n.path("y1").asDouble(), n.path("cx").asDouble(), n.path("cy").asDouble(),
                    n.path("radius").asDouble(), n.path("r0").asDouble(), n.path("r1").asDouble(), n.path("y0").asInt(), rows);
        }
    }

    private record Regions(List<Shape> panels, List<Shape> arches, List<Shape> trims, List<Shape> windows,
            List<Shape> bumpers, List<Shape> lights) {

        String classify(double x, double y) {
            if (any(windows, x, y)) { // 창은 차체 패널 밖 조각이라 먼저 본다
                return "window";
            }
            if (!any(panels, x, y)) {
                return "outside";
            }
            if (any(arches, x, y) || any(trims, x, y)) {
                return "wheel";
            }
            if (any(bumpers, x, y)) {
                return "bumper";
            }
            if (any(lights, x, y)) {
                return "light";
            }
            return "visible";
        }

        private static boolean any(List<Shape> shapes, double x, double y) {
            for (Shape s : shapes) {
                if (s.inside(x, y)) {
                    return true;
                }
            }
            return false;
        }
    }

    private final Map<String, Regions> classes;
    private final Map<String, Regions> models;
    private final Map<String, String> modelClass;
    private final Map<String, String> classDefault;
    private final int width;
    private final int height;
    private final int samples;
    private final double minVisible;

    public ChassisFit(JsonMapper json) {
        JsonNode doc = CustomizationContract.read(json, RESOURCE);
        this.width = doc.path("canvas").path("width").asInt();
        this.height = doc.path("canvas").path("height").asInt();
        this.samples = doc.path("fit").path("samples").asInt();
        this.minVisible = doc.path("fit").path("minVisible").asDouble();
        Map<String, Regions> map = new LinkedHashMap<>();
        for (String cls : CLASSES) {
            JsonNode r = doc.path("classes").path(cls).path("regions");
            if (r.isMissingNode()) {
                throw new IllegalStateException("chassis-sides 에 " + cls + " 가 없습니다");
            }
            map.put(cls, regions(r));
        }
        this.classes = Collections.unmodifiableMap(map);
        Map<String, Regions> byModel = new LinkedHashMap<>();
        Map<String, String> classOf = new LinkedHashMap<>();
        doc.path("models").properties().forEach(e -> {
            byModel.put(e.getKey(), regions(e.getValue().path("regions")));
            classOf.put(e.getKey(), e.getValue().path("bodyClass").asString());
        });
        this.models = Collections.unmodifiableMap(byModel);
        this.modelClass = Collections.unmodifiableMap(classOf);
        Map<String, String> defaults = new LinkedHashMap<>();
        doc.path("classDefault").properties().forEach(e -> defaults.put(e.getKey(), e.getValue().asString()));
        this.classDefault = Collections.unmodifiableMap(defaults);
    }

    private static Regions regions(JsonNode r) {
        return new Regions(shapes(r.path("bodyPanels")), shapes(r.path("wheelArches")), shapes(r.path("archTrims")),
                shapes(r.path("windows")), shapes(r.path("bumpers")), shapes(r.path("lights")));
    }

    private static List<Shape> shapes(JsonNode list) {
        List<Shape> out = new ArrayList<>();
        list.forEach(n -> out.add(Shape.of(n)));
        return List.copyOf(out);
    }

    /** 알 수 없는 차종은 OPEN (성능 모델이 없거나 모르는 값) */
    public static String normalize(String bodyClass) {
        return bodyClass != null && CLASSES.contains(bodyClass) ? bodyClass : "OPEN";
    }

    /** 계약 파일에 영역이 있는 실제 차 모델 열쇠인가 (cache PNG 의 realModel 검사) */
    public boolean knownModel(String realModel) {
        return realModel != null && models.containsKey(realModel);
    }

    /** 이 차의 판정 모델: 아는 realModel 이면 그것, 아니면 차종 기본 모델, 그것도 없으면 null (박스 영역) */
    public String modelKey(String bodyClass, String realModel) {
        if (knownModel(realModel)) {
            return realModel;
        }
        String key = classDefault.get(normalize(bodyClass));
        return knownModel(key) ? key : null;
    }

    /** 실제 차 모델의 차종 (모르면 null) */
    public String modelClass(String realModel) {
        return modelClass.get(realModel);
    }

    /** data 의 스티커가 차종 bodyClass 기본 모델에 맞는가 */
    public Fit fit(JsonNode data, String bodyClass, Function<JsonNode, int[]> sizeOf) {
        return fit(data, bodyClass, null, sizeOf);
    }

    /**
     * data(Customization v1)의 스티커가 차종 bodyClass · 실제 차 모델 realModel(없으면 차종 기본)에 맞는가.
     *
     * @param sizeOf 스티커 노드 → {width, height}. 모르면 null (그 스티커는 reason "unknown" 으로 맞지 않음)
     */
    public Fit fit(JsonNode data, String bodyClass, String realModel, Function<JsonNode, int[]> sizeOf) {
        String cls = normalize(bodyClass), key = modelKey(cls, realModel);
        return check(data, cls, key, key == null ? classes.get(cls) : models.get(key), sizeOf);
    }

    /** 차종 박스 영역으로 (v1 · 모델을 못 받은 화면과 같은 답) */
    Fit fitBox(JsonNode data, String bodyClass, Function<JsonNode, int[]> sizeOf) {
        String cls = normalize(bodyClass);
        return check(data, cls, null, classes.get(cls), sizeOf);
    }

    private Fit check(JsonNode data, String cls, String key, Regions regions, Function<JsonNode, int[]> sizeOf) {
        List<Problem> problems = new ArrayList<>();
        int index = 0;
        for (JsonNode decal : data.path("decals")) {
            int[] size = sizeOf.apply(decal);
            String side = decal.path("side").asString();
            if (size == null || size[0] <= 0 || size[1] <= 0) {
                problems.add(new Problem(index++, side, 0, "unknown"));
                continue;
            }
            Map<String, Integer> counts = new LinkedHashMap<>();
            int visible = 0;
            for (int j = 0; j < samples; j++) {
                for (int i = 0; i < samples; i++) {
                    double[] p = forward(decal, size[0], size[1], (i + 0.5) / samples * size[0],
                            (j + 0.5) / samples * size[1]);
                    String k = regions.classify(p[0], p[1]);
                    if ("visible".equals(k)) {
                        visible++;
                    } else {
                        counts.merge(k, 1, Integer::sum);
                    }
                }
            }
            double ratio = visible / (double) (samples * samples);
            if (ratio < minVisible) {
                String reason = counts.entrySet().stream()
                        .sorted((a, b) -> b.getValue() != a.getValue().intValue() ? b.getValue() - a.getValue()
                                : a.getKey().compareTo(b.getKey()))
                        .map(Map.Entry::getKey).findFirst().orElse("outside");
                problems.add(new Problem(index, side, ratio, reason));
            }
            index++;
        }
        return new Fit(cls, key, problems.isEmpty(), List.copyOf(problems));
    }

    /** 이 꾸미기가 맞는 차종 (CLASSES 순서 · 차종마다 기본 모델로 판정) */
    public List<String> compatible(JsonNode data, Function<JsonNode, int[]> sizeOf) {
        List<String> out = new ArrayList<>();
        for (String cls : CLASSES) {
            if (fit(data, cls, sizeOf).ok()) {
                out.add(cls);
            }
        }
        return List.copyOf(out);
    }

    // decalTransform.js forward 와 같은 식 (중심 anchor · flipX · scale · rotation, 삼각함수 1e-9 반올림)
    private double[] forward(JsonNode decal, int iw, int ih, double ix, double iy) {
        double rotation = decal.path("rotation").asDouble();
        double c, s;
        if (rotation % 90 == 0) {
            int q = (int) ((Math.round(rotation / 90) % 4 + 4) % 4);
            c = new double[] {1, 0, -1, 0}[q];
            s = new double[] {0, 1, 0, -1}[q];
        } else {
            double t = rotation * Math.PI / 180;
            c = q9(Math.cos(t));
            s = q9(Math.sin(t));
        }
        double k = iw / (decal.path("scale").asDouble() * width);
        double sx = ix - iw / 2.0, sy = iy - ih / 2.0;
        if (decal.path("flipX").asBoolean(false)) {
            sx = -sx;
        }
        double lx = sx / k, ly = sy / k;
        return new double[] {decal.path("x").asDouble() * width + c * lx - s * ly,
                decal.path("y").asDouble() * height + s * lx + c * ly};
    }

    private static double q9(double v) {
        return Math.round(v * 1e9) / 1e9;
    }
}
