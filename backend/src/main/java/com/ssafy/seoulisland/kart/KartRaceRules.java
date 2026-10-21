package com.ssafy.seoulisland.kart;

import java.math.BigDecimal;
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

import com.ssafy.seoulisland.kart.KartRaceDtos.Difficulty;
import com.ssafy.seoulisland.kart.KartRaceDtos.FieldError;
import com.ssafy.seoulisland.kart.KartRaceDtos.InputMode;
import com.ssafy.seoulisland.kart.KartRaceDtos.KartRaceRequest;

import tools.jackson.databind.JsonNode;

/**
 * 카트 레이스 결과의 형식·범위·모순 검증, 보상 계산, 정본 요청 해시.
 *
 * <p>서버 물리나 부정행위 탐지는 하지 않는다. 숫자가 말이 되는 범위인지와 완주/DNF 조건이
 * 서로 모순되지 않는지만 본다. 같은 규칙을 V29 검사 제약도 막는다.
 */
public final class KartRaceRules {

    public static final int LAPS = 3;
    public static final int CHECKPOINTS_PER_LAP = 8;
    public static final int CHECKPOINTS = LAPS * CHECKPOINTS_PER_LAP;
    public static final int MAX_RANK = 4;
    public static final BigDecimal MAX_TIME = new BigDecimal("300");
    public static final int MAX_COUNT = 1000;
    /** 순위 보상 (1~4위). */
    static final long[] RANK_COINS = {120, 80, 50, 30};
    /** 이 시간보다 빠르면 1초당(올림) 1코인 보너스. */
    static final BigDecimal BONUS_UNDER = new BigDecimal("150");
    /** 시간은 ms 단위로 맞춘다. 91.2 와 91.200 은 같은 값이다. */
    static final int TIME_SCALE = 3;

    private static final Set<String> FIELDS = Set.of("raceId", "vehicleId", "difficulty", "inputMode", "finishRank",
            "finishTime", "bestLapTime", "completedLaps", "checkpointCount", "driftCount", "boostCount",
            "offroadTime", "dnf");
    private static final Pattern UUID_TEXT = Pattern.compile(
            "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    private static final Pattern VEHICLE_ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
    /** 소수 정규화 전에 터무니없이 큰 값을 먼저 거른다. */
    private static final BigDecimal PARSE_LIMIT = new BigDecimal("1000000");

    private KartRaceRules() {
    }

    // --- 파싱 + 검증 -----------------------------------------------------------

    /** 원문 JSON 을 검증·정규화한다. 하나라도 틀리면 모든 필드 오류를 담아 400 INVALID_RACE_RESULT. */
    public static KartRaceRequest parse(JsonNode body) {
        List<FieldError> errors = new ArrayList<>();
        if (body == null || !body.isObject()) {
            errors.add(new FieldError("body", "JSON 객체여야 합니다."));
            throw KartRaceException.invalid(errors);
        }
        for (Map.Entry<String, JsonNode> e : body.properties()) {
            if (!FIELDS.contains(e.getKey())) errors.add(new FieldError(e.getKey(), "알 수 없는 필드입니다."));
        }
        Reader r = new Reader(body, errors);
        UUID raceId = r.uuid("raceId");
        String vehicleId = r.vehicleId("vehicleId");
        Difficulty difficulty = r.enumValue("difficulty", Difficulty.class);
        InputMode inputMode = r.enumValue("inputMode", InputMode.class);
        Integer finishRank = r.integer("finishRank", false);
        BigDecimal finishTime = r.decimal("finishTime", false);
        BigDecimal bestLapTime = r.decimal("bestLapTime", false);
        Integer completedLaps = r.integer("completedLaps", true);
        Integer checkpointCount = r.integer("checkpointCount", true);
        Integer driftCount = r.integer("driftCount", true);
        Integer boostCount = r.integer("boostCount", true);
        BigDecimal offroadTime = r.decimal("offroadTime", true);
        Boolean dnf = r.bool("dnf");
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);

        KartRaceRequest req = new KartRaceRequest(raceId, vehicleId, difficulty, inputMode, finishRank, finishTime,
                bestLapTime, completedLaps, checkpointCount, driftCount, boostCount, offroadTime, dnf);
        List<FieldError> semantic = validate(req);
        if (!semantic.isEmpty()) throw KartRaceException.invalid(semantic);
        return req;
    }

    /** 형식이 맞는 요청의 범위·모순 검사. 오류가 없으면 빈 목록. */
    public static List<FieldError> validate(KartRaceRequest q) {
        List<FieldError> errors = new ArrayList<>();
        if (q.driftCount() < 0 || q.driftCount() > MAX_COUNT)
            errors.add(new FieldError("driftCount", "0~" + MAX_COUNT + " 사이여야 합니다."));
        if (q.boostCount() < 0 || q.boostCount() > MAX_COUNT)
            errors.add(new FieldError("boostCount", "0~" + MAX_COUNT + " 사이여야 합니다."));
        if (q.offroadTime().signum() < 0 || q.offroadTime().compareTo(MAX_TIME) > 0)
            errors.add(new FieldError("offroadTime", "0~300초 사이여야 합니다."));
        if (q.checkpointCount() < 0 || q.checkpointCount() > CHECKPOINTS)
            errors.add(new FieldError("checkpointCount", "0~" + CHECKPOINTS + " 사이여야 합니다."));

        if (!q.dnf()) {
            if (q.finishRank() == null) errors.add(new FieldError("finishRank", "완주하면 순위가 필요합니다."));
            else if (q.finishRank() < 1 || q.finishRank() > MAX_RANK)
                errors.add(new FieldError("finishRank", "1~" + MAX_RANK + " 사이여야 합니다."));
            if (q.completedLaps() != LAPS)
                errors.add(new FieldError("completedLaps", "완주하면 " + LAPS + "바퀴여야 합니다."));
            if (q.checkpointCount() != CHECKPOINTS)
                errors.add(new FieldError("checkpointCount", "완주하면 체크포인트 " + CHECKPOINTS + "개여야 합니다."));
            if (q.finishTime() == null) errors.add(new FieldError("finishTime", "완주하면 완주 시간이 필요합니다."));
            else if (q.finishTime().signum() <= 0 || q.finishTime().compareTo(MAX_TIME) > 0)
                errors.add(new FieldError("finishTime", "0초 초과 300초 이하여야 합니다."));
            if (q.bestLapTime() == null) errors.add(new FieldError("bestLapTime", "완주하면 최고 랩 시간이 필요합니다."));
            else if (q.bestLapTime().signum() <= 0)
                errors.add(new FieldError("bestLapTime", "0초보다 커야 합니다."));
            else if (q.finishTime() != null && q.bestLapTime().compareTo(q.finishTime()) > 0)
                errors.add(new FieldError("bestLapTime", "완주 시간보다 길 수 없습니다."));
            else if (q.bestLapTime().compareTo(MAX_TIME) > 0)
                errors.add(new FieldError("bestLapTime", "300초 이하여야 합니다."));
        } else {
            if (q.finishRank() != null) errors.add(new FieldError("finishRank", "DNF 면 순위가 없어야 합니다."));
            if (q.finishTime() != null) errors.add(new FieldError("finishTime", "DNF 면 완주 시간이 없어야 합니다."));
            int laps = q.completedLaps();
            if (laps < 0 || laps > LAPS - 1) {
                errors.add(new FieldError("completedLaps", "DNF 면 0~" + (LAPS - 1) + "바퀴여야 합니다."));
            } else {
                int min = laps * CHECKPOINTS_PER_LAP, max = min + CHECKPOINTS_PER_LAP;
                if (q.checkpointCount() < min || q.checkpointCount() > max)
                    errors.add(new FieldError("checkpointCount", laps + "바퀴면 " + min + "~" + max + "개여야 합니다."));
                if (laps >= 1) {
                    if (q.bestLapTime() == null)
                        errors.add(new FieldError("bestLapTime", "1바퀴 이상 돌았으면 최고 랩 시간이 필요합니다."));
                    else if (q.bestLapTime().signum() <= 0 || q.bestLapTime().compareTo(MAX_TIME) > 0)
                        errors.add(new FieldError("bestLapTime", "0초 초과 300초 이하여야 합니다."));
                } else if (q.bestLapTime() != null) {
                    errors.add(new FieldError("bestLapTime", "한 바퀴도 돌지 않았으면 최고 랩 시간이 없어야 합니다."));
                }
            }
        }
        return errors;
    }

    // --- 보상 ----------------------------------------------------------------

    /** {@code dnf ? 0 : [120,80,50,30][rank-1] + ceil(max(0, 150 - finishTime))}. 서버만 계산한다. */
    public static long reward(boolean dnf, Integer finishRank, BigDecimal finishTime) {
        if (dnf) return 0;
        long base = RANK_COINS[finishRank - 1];
        BigDecimal left = BONUS_UNDER.subtract(finishTime);
        long bonus = left.signum() > 0 ? left.setScale(0, RoundingMode.CEILING).longValueExact() : 0;
        return base + bonus;
    }

    // --- 정본 해시 -------------------------------------------------------------

    /** 고정된 필드 순서 · 고정 소수 자리로 만든 정본 문자열. 같은 결과는 표기가 달라도 같은 문자열이다. */
    public static String canonical(KartRaceRequest q) {
        return String.join("|", "kart-race-v1",
                q.raceId().toString(),
                nz(q.vehicleId()),
                q.difficulty().name(),
                q.inputMode().name(),
                Boolean.toString(q.dnf()),
                q.finishRank() == null ? "~" : q.finishRank().toString(),
                plain(q.finishTime()),
                plain(q.bestLapTime()),
                Integer.toString(q.completedLaps()),
                Integer.toString(q.checkpointCount()),
                Integer.toString(q.driftCount()),
                Integer.toString(q.boostCount()),
                plain(q.offroadTime()));
    }

    /** 정본 문자열의 소문자 16진 SHA-256. */
    public static String requestHash(KartRaceRequest q) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(canonical(q).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String nz(String s) {
        return s == null ? "~" : s;
    }

    private static String plain(BigDecimal d) {
        return d == null ? "~" : d.setScale(TIME_SCALE, RoundingMode.UNNECESSARY).toPlainString();
    }

    static BigDecimal normalizeTime(BigDecimal d) {
        return d.setScale(TIME_SCALE, RoundingMode.HALF_UP);
    }

    /** 필드 하나씩 형식을 읽는다. 틀리면 errors 에 쌓고 null 을 돌려준다. */
    private static final class Reader {
        private final JsonNode body;
        private final List<FieldError> errors;

        Reader(JsonNode body, List<FieldError> errors) {
            this.body = body;
            this.errors = errors;
        }

        private JsonNode node(String field) {
            JsonNode n = body.get(field);
            return n == null || n.isNull() ? null : n;
        }

        private <T> T fail(String field, String reason) {
            errors.add(new FieldError(field, reason));
            return null;
        }

        UUID uuid(String field) {
            JsonNode n = node(field);
            if (n == null) return fail(field, "필수 값입니다.");
            if (!n.isString() || !UUID_TEXT.matcher(n.stringValue()).matches()) return fail(field, "UUID 문자열이어야 합니다.");
            return UUID.fromString(n.stringValue().toLowerCase(Locale.ROOT));
        }

        String vehicleId(String field) {
            JsonNode n = node(field);
            if (n == null) return null;
            if (!n.isString() || !VEHICLE_ID.matcher(n.stringValue()).matches())
                return fail(field, "영문·숫자·_·- 1~64자 문자열 또는 null 이어야 합니다.");
            String v = n.stringValue();
            return UUID_TEXT.matcher(v).matches() ? v.toLowerCase(Locale.ROOT) : v;
        }

        <E extends Enum<E>> E enumValue(String field, Class<E> type) {
            JsonNode n = node(field);
            if (n == null) return fail(field, "필수 값입니다.");
            if (n.isString()) {
                for (E e : type.getEnumConstants()) if (e.name().equals(n.stringValue())) return e;
            }
            List<String> names = new ArrayList<>();
            for (E e : type.getEnumConstants()) names.add(e.name());
            return fail(field, String.join("|", names) + " 중 하나여야 합니다.");
        }

        Integer integer(String field, boolean required) {
            JsonNode n = node(field);
            if (n == null) return required ? fail(field, "필수 값입니다.") : null;
            if (!n.isIntegralNumber()) return fail(field, "정수여야 합니다.");
            if (!n.canConvertToInt()) return fail(field, "범위를 벗어났습니다.");
            return n.intValue();
        }

        BigDecimal decimal(String field, boolean required) {
            JsonNode n = node(field);
            if (n == null) return required ? fail(field, "필수 값입니다.") : null;
            if (!n.isNumber()) return fail(field, "숫자여야 합니다.");
            if (n.isFloat() || n.isDouble()) {
                double d = n.doubleValue();
                if (!Double.isFinite(d)) return fail(field, "유한한 숫자여야 합니다.");
            }
            BigDecimal v = n.decimalValue();
            if (v.abs().compareTo(PARSE_LIMIT) > 0) return fail(field, "범위를 벗어났습니다.");
            return normalizeTime(v);
        }

        Boolean bool(String field) {
            JsonNode n = node(field);
            if (n == null) return fail(field, "필수 값입니다.");
            if (!n.isBoolean()) return fail(field, "true 또는 false 여야 합니다.");
            return n.booleanValue();
        }
    }
}
