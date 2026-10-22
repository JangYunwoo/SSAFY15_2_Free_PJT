package com.ssafy.seoulisland.roadrace;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceException;
import com.ssafy.seoulisland.roadrace.RoadRaceDtos.RoadRaceRequest;

import tools.jackson.databind.JsonNode;

/**
 * 도로 레이스 결과 검증 · 보상 · 정본 해시. 클라이언트 값은 믿지 않고 코스 규칙과 모순되는지 본다.
 *
 * <ul>
 * <li>완주: 체크포인트 수 = 코스 체크포인트 수, 완주 시간 = 마지막 체크포인트 시각, 제한 시간 이하</li>
 * <li>미완주: 체크포인트 수 &lt; 코스 체크포인트 수, 완주 시간 없음</li>
 * <li>체크포인트 시각은 순서대로 늘어나야 하고, 각 구간은 구간 길이 / 최고 속도보다 짧을 수 없다 (순간이동·좌표 조작 거절)</li>
 * <li>복귀 벌점(복귀 횟수 × 벌점)은 기록 시간 안에 들어 있어야 한다</li>
 * </ul>
 * 오류 형식은 카트 레이스와 같은 400 {@code INVALID_RACE_RESULT} + fieldErrors.
 */
public final class RoadRaceRules {

    static final int TIME_SCALE = 3;
    static final int MAX_RETURNS = 50;
    static final BigDecimal MAX_TIME = new BigDecimal("600");
    private static final Set<String> FIELDS = Set.of("raceId", "courseId", "vehicleModelCode", "finished",
            "finishTime", "splits", "returns", "offCourseTime");
    private static final Pattern UUID_TEXT = Pattern.compile(
            "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    private static final Pattern MODEL = Pattern.compile("^[a-z0-9-]{1,40}$");

    private RoadRaceRules() {
    }

    public static RoadRaceRequest parse(JsonNode body) {
        List<FieldError> errors = new ArrayList<>();
        if (body == null || !body.isObject()) throw KartRaceException.invalid(List.of(new FieldError("body", "JSON 객체여야 합니다.")));
        for (Map.Entry<String, JsonNode> e : body.properties())
            if (!FIELDS.contains(e.getKey())) errors.add(new FieldError(e.getKey(), "알 수 없는 필드입니다."));
        UUID raceId = null;
        JsonNode n = body.get("raceId");
        if (n == null || !n.isString() || !UUID_TEXT.matcher(n.stringValue()).matches()) errors.add(new FieldError("raceId", "UUID 문자열이어야 합니다."));
        else raceId = UUID.fromString(n.stringValue().toLowerCase(Locale.ROOT));
        String courseId = null;
        n = body.get("courseId");
        if (n == null || !n.isString() || RoadRaceCourses.get(n.stringValue()) == null)
            errors.add(new FieldError("courseId", String.join("|", RoadRaceCourses.all().keySet()) + " 중 하나여야 합니다."));
        else courseId = n.stringValue();
        String model = null;
        n = body.get("vehicleModelCode");
        if (n != null && !n.isNull()) {
            if (!n.isString() || !MODEL.matcher(n.stringValue()).matches()) errors.add(new FieldError("vehicleModelCode", "모델 코드 형식이 아닙니다."));
            else model = n.stringValue();
        }
        Boolean finished = null;
        n = body.get("finished");
        if (n == null || !n.isBoolean()) errors.add(new FieldError("finished", "true 또는 false 여야 합니다."));
        else finished = n.booleanValue();
        BigDecimal finishTime = decimal(body, "finishTime", false, errors);
        BigDecimal offCourse = decimal(body, "offCourseTime", true, errors);
        Integer returns = null;
        n = body.get("returns");
        if (n == null || !n.isIntegralNumber() || !n.canConvertToInt()) errors.add(new FieldError("returns", "정수여야 합니다."));
        else returns = n.intValue();
        List<BigDecimal> splits = new ArrayList<>();
        n = body.get("splits");
        if (n == null || !n.isArray() || n.size() > 64) errors.add(new FieldError("splits", "숫자 배열이어야 합니다."));
        else for (JsonNode s : n) {
            if (!s.isNumber() || ((s.isFloat() || s.isDouble()) && !Double.isFinite(s.doubleValue()))) { errors.add(new FieldError("splits", "숫자 배열이어야 합니다.")); break; }
            splits.add(s.decimalValue().setScale(TIME_SCALE, RoundingMode.HALF_UP));
        }
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);
        RoadRaceRequest req = new RoadRaceRequest(raceId, courseId, model, finished, finishTime, List.copyOf(splits), returns, offCourse);
        List<FieldError> semantic = validate(req);
        if (!semantic.isEmpty()) throw KartRaceException.invalid(semantic);
        return req;
    }

    private static BigDecimal decimal(JsonNode body, String field, boolean required, List<FieldError> errors) {
        JsonNode n = body.get(field);
        if (n == null || n.isNull()) {
            if (required) errors.add(new FieldError(field, "필수 값입니다."));
            return null;
        }
        if (!n.isNumber() || ((n.isFloat() || n.isDouble()) && !Double.isFinite(n.doubleValue()))) {
            errors.add(new FieldError(field, "숫자여야 합니다."));
            return null;
        }
        BigDecimal v = n.decimalValue();
        if (v.abs().compareTo(new BigDecimal("100000")) > 0) { errors.add(new FieldError(field, "범위를 벗어났습니다.")); return null; }
        return v.setScale(TIME_SCALE, RoundingMode.HALF_UP);
    }

    /** 구간 최소 시간 = 구간 길이 / 최고 속도 (내림). */
    static BigDecimal segmentMin(BigDecimal meters) {
        return meters.divide(RoadRaceCourses.rules().maxWorldSpeed(), new MathContext(12)).setScale(TIME_SCALE, RoundingMode.FLOOR);
    }

    public static List<FieldError> validate(RoadRaceRequest q) {
        List<FieldError> errors = new ArrayList<>();
        RoadRaceCourses.Course c = RoadRaceCourses.get(q.courseId());
        int n = q.splits().size();
        if (q.returns() < 0 || q.returns() > MAX_RETURNS) errors.add(new FieldError("returns", "0~" + MAX_RETURNS + " 사이여야 합니다."));
        if (q.offCourseTime().signum() < 0 || q.offCourseTime().compareTo(MAX_TIME) > 0) errors.add(new FieldError("offCourseTime", "0~600초 사이여야 합니다."));
        if (q.finished()) {
            if (n != c.checkpoints()) errors.add(new FieldError("splits", "완주하면 체크포인트 " + c.checkpoints() + "개 시각이 있어야 합니다."));
            if (q.finishTime() == null) errors.add(new FieldError("finishTime", "완주하면 기록 시간이 필요합니다."));
            else {
                if (n > 0 && q.finishTime().compareTo(q.splits().get(n - 1)) != 0) errors.add(new FieldError("finishTime", "마지막 체크포인트 시각과 같아야 합니다."));
                if (q.finishTime().compareTo(BigDecimal.valueOf(c.timeLimit())) > 0) errors.add(new FieldError("finishTime", "제한 시간 " + c.timeLimit() + "초를 넘었습니다."));
                BigDecimal penalty = RoadRaceCourses.rules().returnPenalty().multiply(BigDecimal.valueOf(q.returns()));
                if (q.finishTime().compareTo(penalty) < 0) errors.add(new FieldError("returns", "복귀 벌점이 기록 시간보다 깁니다."));
            }
        } else {
            if (n >= c.checkpoints()) errors.add(new FieldError("splits", "미완주면 체크포인트가 " + c.checkpoints() + "개보다 적어야 합니다."));
            if (q.finishTime() != null) errors.add(new FieldError("finishTime", "미완주면 기록 시간이 없어야 합니다."));
        }
        // 체크포인트 시각: 늘어나는 순서 · 구간마다 최고 속도로도 그보다 빨리 갈 수 없음
        BigDecimal prev = BigDecimal.ZERO;
        for (int i = 0; i < n && i < c.segments().size(); i++) {
            BigDecimal s = q.splits().get(i);
            if (s.compareTo(prev) <= 0) { errors.add(new FieldError("splits", (i + 1) + "번째 체크포인트 시각이 앞 시각보다 커야 합니다.")); break; }
            if (s.subtract(prev).compareTo(segmentMin(c.segments().get(i))) < 0) {
                errors.add(new FieldError("splits", (i + 1) + "번째 구간을 최고 속도보다 빨리 지났습니다."));
                break;
            }
            if (s.compareTo(MAX_TIME) > 0) { errors.add(new FieldError("splits", "600초를 넘을 수 없습니다.")); break; }
            prev = s;
        }
        return errors;
    }

    /** 완주 = 코스 기본 보상 + (제한 시간의 75% 보다 빠른 초, 올림 · 기본의 절반까지). 미완주 0. 프런트 roadRaceReward 와 같은 식. */
    public static long reward(RoadRaceCourses.Course c, boolean finished, BigDecimal finishTime) {
        if (!finished) return 0;
        BigDecimal left = BigDecimal.valueOf(c.timeLimit()).multiply(new BigDecimal("0.75")).subtract(finishTime);
        long bonus = left.signum() > 0 ? left.setScale(0, RoundingMode.CEILING).longValueExact() : 0;
        return c.reward() + Math.min(c.reward() / 2, bonus);
    }

    public static String canonical(RoadRaceRequest q) {
        StringBuilder sb = new StringBuilder("road-race-v1|").append(q.raceId()).append('|').append(q.courseId()).append('|')
                .append(q.vehicleModelCode() == null ? "~" : q.vehicleModelCode()).append('|').append(q.finished()).append('|')
                .append(q.finishTime() == null ? "~" : q.finishTime().toPlainString()).append('|').append(q.returns()).append('|')
                .append(q.offCourseTime().toPlainString()).append('|');
        for (BigDecimal s : q.splits()) sb.append(s.toPlainString()).append(',');
        return sb.toString();
    }

    public static String requestHash(RoadRaceRequest q) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical(q).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
