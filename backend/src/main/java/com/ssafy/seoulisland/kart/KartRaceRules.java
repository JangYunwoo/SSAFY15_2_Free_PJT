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
import com.ssafy.seoulisland.kart.KartRaceDtos.Mode;

import tools.jackson.databind.JsonNode;

/**
 * 카트 레이스 결과의 형식·범위·모순 검증, 보상 계산, 정본 요청 해시.
 *
 * <p>서버 물리나 부정행위 탐지는 하지 않는다. 숫자가 말이 되는 범위인지와 완주/DNF 조건이
 * 서로 모순되지 않는지만 본다. 같은 규칙을 V38 검사 제약도 막는다.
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
            "offroadTime", "dnf", "trackId", "mode");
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
        // 15단계: 트랙·모드. 빠져 있으면 예전 요청 = 초보 코스 그랑프리
        String trackId = r.trackId("trackId");
        Mode mode = body.get("mode") == null || body.get("mode").isNull() ? Mode.GRAND_PRIX : r.enumValue("mode", Mode.class);
        if (!errors.isEmpty()) throw KartRaceException.invalid(errors);

        KartRaceRequest req = new KartRaceRequest(raceId, vehicleId, difficulty, inputMode, finishRank, finishTime,
                bestLapTime, completedLaps, checkpointCount, driftCount, boostCount, offroadTime, dnf, trackId, mode);
        List<FieldError> semantic = validate(req);
        if (!semantic.isEmpty()) throw KartRaceException.invalid(semantic);
        return req;
    }

    /** 형식이 맞는 요청의 범위·모순 검사. 오류가 없으면 빈 목록. 바퀴·체크포인트 수와 최소 랩 시간은 트랙 규칙. */
    public static List<FieldError> validate(KartRaceRequest q) {
        List<FieldError> errors = new ArrayList<>();
        KartTracks.Track track = KartTracks.get(q.trackId());
        if (track == null) {
            errors.add(new FieldError("trackId", "없는 트랙입니다."));
            return errors;
        }
        final int lapsTotal = track.laps(), perLap = track.checkpoints(), total = track.totalCheckpoints();
        final BigDecimal minLap = track.minLapSeconds();
        if (q.driftCount() < 0 || q.driftCount() > MAX_COUNT)
            errors.add(new FieldError("driftCount", "0~" + MAX_COUNT + " 사이여야 합니다."));
        if (q.boostCount() < 0 || q.boostCount() > MAX_COUNT)
            errors.add(new FieldError("boostCount", "0~" + MAX_COUNT + " 사이여야 합니다."));
        if (q.offroadTime().signum() < 0 || q.offroadTime().compareTo(MAX_TIME) > 0)
            errors.add(new FieldError("offroadTime", "0~300초 사이여야 합니다."));
        if (q.checkpointCount() < 0 || q.checkpointCount() > total)
            errors.add(new FieldError("checkpointCount", "0~" + total + " 사이여야 합니다."));

        if (!q.dnf()) {
            int maxRank = q.mode() == Mode.TIME_ATTACK ? 1 : MAX_RANK; // 타임어택은 혼자 달림
            if (q.finishRank() == null) errors.add(new FieldError("finishRank", "완주하면 순위가 필요합니다."));
            else if (q.finishRank() < 1 || q.finishRank() > maxRank)
                errors.add(new FieldError("finishRank", "1~" + maxRank + " 사이여야 합니다."));
            if (q.completedLaps() != lapsTotal)
                errors.add(new FieldError("completedLaps", "완주하면 " + lapsTotal + "바퀴여야 합니다."));
            if (q.checkpointCount() != total)
                errors.add(new FieldError("checkpointCount", "완주하면 체크포인트 " + total + "개여야 합니다."));
            if (q.finishTime() == null) errors.add(new FieldError("finishTime", "완주하면 완주 시간이 필요합니다."));
            else if (q.finishTime().signum() <= 0 || q.finishTime().compareTo(MAX_TIME) > 0)
                errors.add(new FieldError("finishTime", "0초 초과 300초 이하여야 합니다."));
            else if (q.finishTime().compareTo(minLap.multiply(BigDecimal.valueOf(lapsTotal))) < 0)
                errors.add(new FieldError("finishTime", "이 트랙을 이 시간 안에 달릴 수 없습니다."));
            if (q.bestLapTime() == null) errors.add(new FieldError("bestLapTime", "완주하면 최고 랩 시간이 필요합니다."));
            else if (q.bestLapTime().signum() <= 0)
                errors.add(new FieldError("bestLapTime", "0초보다 커야 합니다."));
            else if (q.finishTime() != null && q.bestLapTime().compareTo(q.finishTime()) > 0)
                errors.add(new FieldError("bestLapTime", "완주 시간보다 길 수 없습니다."));
            else if (q.bestLapTime().compareTo(MAX_TIME) > 0)
                errors.add(new FieldError("bestLapTime", "300초 이하여야 합니다."));
            else if (q.bestLapTime().compareTo(minLap) < 0)
                errors.add(new FieldError("bestLapTime", "이 트랙의 최소 랩 시간(" + minLap.toPlainString() + "초)보다 짧습니다."));
        } else {
            if (q.finishRank() != null) errors.add(new FieldError("finishRank", "DNF 면 순위가 없어야 합니다."));
            if (q.finishTime() != null) errors.add(new FieldError("finishTime", "DNF 면 완주 시간이 없어야 합니다."));
            int laps = q.completedLaps();
            if (laps < 0 || laps > lapsTotal - 1) {
                errors.add(new FieldError("completedLaps", "DNF 면 0~" + (lapsTotal - 1) + "바퀴여야 합니다."));
            } else {
                int min = laps * perLap, max = min + perLap;
                if (q.checkpointCount() < min || q.checkpointCount() > max)
                    errors.add(new FieldError("checkpointCount", laps + "바퀴면 " + min + "~" + max + "개여야 합니다."));
                if (laps >= 1) {
                    if (q.bestLapTime() == null)
                        errors.add(new FieldError("bestLapTime", "1바퀴 이상 돌았으면 최고 랩 시간이 필요합니다."));
                    else if (q.bestLapTime().signum() <= 0 || q.bestLapTime().compareTo(MAX_TIME) > 0)
                        errors.add(new FieldError("bestLapTime", "0초 초과 300초 이하여야 합니다."));
                    else if (q.bestLapTime().compareTo(minLap) < 0)
                        errors.add(new FieldError("bestLapTime", "이 트랙의 최소 랩 시간(" + minLap.toPlainString() + "초)보다 짧습니다."));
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
        return RANK_COINS[finishRank - 1] + timeBonus(finishTime);
    }

    /** 모드별 보상 (예전 규칙, 순위 코인 포함): 그랑프리만. 타임어택은 혼자 달려 늘 1위라 기록만 남기고 코인은 0 (반복 파밍 방지). */
    public static long reward(Mode mode, boolean dnf, Integer finishRank, BigDecimal finishTime) {
        return mode == Mode.GRAND_PRIX ? reward(dnf, finishRank, finishTime) : 0;
    }

    /** 시간 보너스: {@code ceil(max(0, 150 - 시간))}. */
    public static long timeBonus(BigDecimal time) {
        BigDecimal left = BONUS_UNDER.subtract(time);
        return left.signum() > 0 ? left.setScale(0, RoundingMode.CEILING).longValueExact() : 0;
    }

    /**
     * 혼자 그랑프리 보상 (13번 7장 · 정할 것 #10). AI 상대 순위는 서버가 확인할 수 없어 {@code rankCoins=false}(기본)면
     * 순위 코인 없이 <b>시간 보너스만</b>. 시간은 화면이 보낸 값과 서버 하한({@code serverFloor}: 서버가 잰 경과 − 카운트다운 − 여유)
     * 중 큰 값 — 화면이 시간을 줄여 보내도 보너스는 서버 시계로 묶인다. 타임어택 · DNF 는 0.
     */
    public static long soloReward(Mode mode, boolean dnf, Integer finishRank, BigDecimal finishTime, BigDecimal serverFloor, boolean rankCoins) {
        if (mode != Mode.GRAND_PRIX || dnf) return 0;
        BigDecimal t = serverFloor != null && serverFloor.compareTo(finishTime) > 0 ? serverFloor : finishTime;
        return (rankCoins ? RANK_COINS[finishRank - 1] : 0) + timeBonus(t);
    }

    // --- 정본 해시 -------------------------------------------------------------

    /**
     * 고정된 필드 순서 · 고정 소수 자리로 만든 정본 문자열. 같은 결과는 표기가 달라도 같은 문자열이다.
     * 초보 코스 그랑프리는 예전(v1) 문자열 그대로라 배포 전후 재전송도 같은 해시다. 그 밖은 v2 = v1 + 트랙 + 모드.
     */
    public static String canonical(KartRaceRequest q) {
        String v1 = String.join("|",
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
        if (q.legacy()) return "kart-race-v1|" + v1;
        return "kart-race-v2|" + v1 + "|" + q.trackId() + "|" + q.mode().name();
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

        String trackId(String field) {
            JsonNode n = node(field);
            if (n == null) return KartTracks.DEFAULT_TRACK;
            if (!n.isString() || KartTracks.get(n.stringValue()) == null)
                return fail(field, String.join("|", KartTracks.all().keySet()) + " 중 하나여야 합니다.");
            return n.stringValue();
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
